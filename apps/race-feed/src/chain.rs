//! Incremental reads of an exact Race type. Checkpoints and derived rows commit together.
use super::{ensure, json, Result, Value};
use crate::{
    cache::{self, Anchor},
    decode,
    model::digest,
};
use anyhow::{bail, Context};
use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use std::{
    collections::BTreeSet,
    io::Write,
    process::{Command, Stdio},
};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Deployment {
    pub code_hash: String,
    pub hash_type: String,
    pub spv_type_hash: String,
    pub pools: Vec<String>,
    pub from_block: u64,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Network {
    pub ckb_rpc: String,
    pub ckb_genesis: String,
    pub bitcoin_api: String,
    #[serde(default)]
    pub bitcoin_fallbacks: Vec<String>,
    pub bitcoin_genesis: String,
    pub network: String,
    pub confirmations: u64,
    pub deployment: Option<Deployment>,
}
impl Network {
    pub fn fingerprint(&self) -> Result<String> {
        check_id(&self.ckb_genesis)?;
        ensure!(
            self.confirmations > 0 && !self.network.is_empty(),
            "invalid network configuration"
        );
        ensure!(
            self.bitcoin_genesis.len() == 64 && hex::decode(&self.bitcoin_genesis).is_ok(),
            "invalid Bitcoin genesis"
        );
        let mut deployment = self.deployment.clone();
        if let Some(d) = &mut deployment {
            check_id(&d.code_hash)?;
            check_id(&d.spv_type_hash)?;
            ensure!(!d.pools.is_empty(), "deployment requires exact pool IDs");
            d.pools.sort();
            ensure!(d.pools.windows(2).all(|w| w[0] != w[1]), "duplicate pool");
            for p in &d.pools {
                check_id(p)?;
                decode::script(&d.script(p))?;
            }
        }
        Ok(digest(serde_json::to_vec(&(
            &self.network,
            &self.ckb_genesis,
            &self.bitcoin_genesis,
            deployment,
        ))?))
    }
}
impl Deployment {
    fn script(&self, pool: &str) -> Value {
        json!({"code_hash":self.code_hash,"hash_type":self.hash_type,"args":pool})
    }
}
pub fn check_id(s: &str) -> Result<&str> {
    ensure!(
        s.len() == 66
            && s.starts_with("0x")
            && s[2..]
                .bytes()
                .all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase()),
        "expected a lowercase 32-byte hex ID"
    );
    Ok(s)
}
pub fn txt(v: &Value) -> Result<&str> {
    v.as_str().context("missing string")
}
pub fn id(v: &Value) -> Result<&str> {
    check_id(txt(v)?)
}
pub fn num(v: &Value) -> Result<u64> {
    Ok(u64::from_str_radix(
        txt(v)?.strip_prefix("0x").context("expected hex")?,
        16,
    )?)
}
fn hex(n: u64) -> String {
    format!("0x{n:x}")
}
pub fn array(v: &Value) -> Result<&[Value]> {
    v.as_array().map(Vec::as_slice).context("expected array")
}

pub fn request(url: &str, post: Option<&[u8]>) -> Result<Vec<u8>> {
    let mut command = Command::new("curl");
    command
        .args([
            "-q",
            "--silent",
            "--fail",
            "--globoff",
            "--proto",
            "=http,https",
            "--retry",
            "1",
            "--retry-delay",
            "1",
            "--retry-max-time",
            "30",
            "--retry-connrefused",
            "--connect-timeout",
            "8",
            "--max-time",
            "25",
            "--max-filesize",
            "33554432",
            "--url",
            url,
        ])
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    if post.is_some() {
        command
            .args([
                "-H",
                "Content-Type: application/json",
                "--data-binary",
                "@-",
            ])
            .stdin(Stdio::piped());
    }
    // Esplora can report a newly linked block before a replica has indexed
    // its contents. Retry only this short-lived read miss, never RPC posts.
    if post.is_none() {
        command
            .args(["--write-out", "%{stderr}%{http_code}"])
            .stderr(Stdio::piped());
        for attempt in 0..=2 {
            let out = command.output().context("start curl")?;
            if out.status.success() {
                return Ok(out.stdout);
            }
            ensure!(
                retry_missing(out.status.code(), &out.stderr, attempt),
                "Esplora request failed ({}, HTTP {})",
                out.status,
                String::from_utf8_lossy(&out.stderr).trim()
            );
            std::thread::sleep(std::time::Duration::from_millis(125 << attempt));
        }
        anyhow::bail!("unavailable block")
    }
    let mut child = command.spawn().context("start curl")?;
    if let Some(data) = post {
        child.stdin.take().context("curl stdin")?.write_all(data)?;
    }
    let out = child.wait_with_output()?;
    ensure!(out.status.success(), "node request failed ({})", out.status);
    Ok(out.stdout)
}
fn retry_missing(code: Option<i32>, http: &[u8], attempt: usize) -> bool {
    code == Some(22) && http == b"404" && attempt < 2
}
#[test]
fn retry_only_transient_esplora_misses() {
    assert!(retry_missing(Some(22), b"404", 0));
    assert!(!retry_missing(Some(22), b"404", 2));
    assert!(!retry_missing(Some(22), b"429", 0));
    assert!(!retry_missing(Some(28), b"404", 0));
}
pub trait Rpc {
    fn batch(&self, calls: &[(&str, Value)]) -> Result<Vec<Value>>;
    fn one(&self, method: &str, params: Value) -> Result<Value> {
        self.batch(&[(method, params)])?
            .pop()
            .context("no RPC response")
    }
}
pub struct Node<'a>(pub &'a str);
impl Rpc for Node<'_> {
    fn batch(&self, calls: &[(&str, Value)]) -> Result<Vec<Value>> {
        let queries = calls
            .iter()
            .enumerate()
            .map(|(i, (m, p))| json!({"method":m,"params":p,"jsonrpc":"2.0","id":i}))
            .collect::<Vec<_>>();
        let mut responses: Vec<Value> =
            serde_json::from_slice(&request(self.0, Some(&serde_json::to_vec(&queries)?))?)?;
        ensure!(responses.len() == calls.len(), "RPC batch incomplete");
        responses.sort_by_key(|v| v["id"].as_u64());
        responses
            .into_iter()
            .enumerate()
            .map(|(i, mut r)| {
                ensure!(
                    r["id"].as_u64() == Some(i as u64)
                        && r["error"].is_null()
                        && !r["result"].is_null(),
                    "missing or inconsistent {} response",
                    calls[i].0
                );
                Ok(r["result"].take())
            })
            .collect()
    }
}
fn header(node: &impl Rpc, h: u64) -> Result<Value> {
    let r = node.one("get_header_by_number", json!([hex(h)]))?;
    ensure!(num(&r["number"])? == h, "wrong block height");
    id(&r["hash"])?;
    Ok(r)
}
fn check_indexer(node: &impl Rpc, h: u64) -> Result<()> {
    let t = node.one("get_indexer_tip", json!([]))?;
    let n = num(&t["block_number"])?;
    ensure!(
        n >= h && id(&t["block_hash"])? == id(&header(node, n)?["hash"])?,
        "indexer lag or fork"
    );
    Ok(())
}
fn anchor(node: &impl Rpc, h: u64) -> Result<Anchor> {
    let mut times = vec![];
    let mut prev = None;
    let mut last = 0;
    let requests = (h.saturating_sub(36)..=h)
        .map(|n| ("get_header_by_number", json!([hex(n)])))
        .collect::<Vec<_>>();
    for batch in requests.chunks(16) {
        let headers = node.batch(batch)?;
        ensure!(headers.len() == batch.len(), "incomplete median window");
        for (r, (_, p)) in headers.iter().zip(batch) {
            ensure!(r["number"] == p[0], "wrong median window");
            if let Some(ref parent) = prev {
                ensure!(
                    parent == id(&r["parent_hash"])?,
                    "disconnected header window"
                );
            }
            prev = Some(id(&r["hash"])?.to_owned());
            last = num(&r["timestamp"])?;
            times.push(last);
        }
    }
    times.sort_unstable();
    Ok(Anchor {
        height: h,
        hash: prev.context("empty median window")?,
        time_ms: last,
        median_ms: times[times.len() / 2],
    })
}
// Walk back only after the last saved checkpoint fails the canonical hash check.
fn common(db: &Connection, node: &impl Rpc, h: u64) -> Result<Option<u64>> {
    let mut query =
        db.prepare("SELECT height,hash FROM checkpoints WHERE height<=? ORDER BY height DESC")?;
    let mut rows = query.query([h])?;
    while let Some(row) = rows.next()? {
        let n = row.get::<_, u64>(0)?;
        if id(&header(node, n)?["hash"])? == row.get::<_, String>(1)? {
            return Ok(Some(n));
        }
    }
    Ok(None)
}

struct Scan<'a> {
    node: &'a dyn Rpc,
    db: &'a Connection,
    cfg: &'a Network,
    ty: Value,
    from: u64,
    to: u64,
}
impl Scan<'_> {
    fn run(&self) -> Result<()> {
        let key = json!({"script":self.ty,"script_type":"type","script_search_mode":"exact","group_by_transaction":true,
            "filter":{"block_range":[hex(self.from),hex(self.to.checked_add(1).context("tip overflow")?)]}});
        let mut args = json!([key, "asc", "0x40"]);
        let mut cursors = BTreeSet::new();
        let mut prev = None;
        loop {
            let data = self.node.one("get_transactions", args.clone())?;
            let rows = array(&data["objects"])?;
            ensure!(rows.len() <= 64, "oversized indexer page");
            for batch in rows.chunks(12) {
                let mut queries = vec![];
                for row in batch {
                    let h = num(&row["block_number"])?;
                    let i = num(&row["tx_index"])?;
                    ensure!(
                        (self.from..=self.to).contains(&h) && prev.is_none_or(|p| p < (h, i)),
                        "duplicate or unordered event"
                    );
                    prev = Some((h, i));
                    queries.push(("get_transaction", json!([id(&row["tx_hash"])?])));
                    queries.push(("get_header_by_number", json!([hex(h)])));
                }
                let responses = self.node.batch(&queries)?;
                ensure!(responses.len() == queries.len(), "partial history");
                for (row, pair) in batch.iter().zip(responses.as_chunks::<2>().0.iter()) {
                    let (tx, head, st) = (&pair[0]["transaction"], &pair[1], &pair[0]["tx_status"]);
                    ensure!(
                        st["status"] == "committed"
                            && id(&st["block_hash"])? == id(&head["hash"])?
                            && head["number"] == row["block_number"]
                            && tx["hash"] == row["tx_hash"]
                            && (st["tx_index"].is_null() || st["tx_index"] == row["tx_index"]),
                        "inconsistent transaction history"
                    );
                    decode::apply(self.db, self.cfg, &self.ty, row, head, tx)?;
                }
            }
            if rows.len() < 64 {
                break;
            }
            let cursor = txt(&data["last_cursor"])?;
            ensure!(
                !cursor.is_empty() && cursors.insert(cursor.to_owned()),
                "invalid or repeated cursor"
            );
            args = json!([key, "asc", "0x40", cursor]);
        }
        Ok(())
    }
}

pub fn sync(db: &mut Connection, node: &impl Rpc, cfg: &Network) -> Result<Anchor> {
    let identity = cfg.fingerprint()?;
    ensure!(
        id(&header(node, 0)?["hash"])? == cfg.ckb_genesis,
        "wrong CKB network"
    );
    cache::bind(db, &identity)?;
    let tip = node.one("get_tip_header", json!([]))?;
    let top = num(&tip["number"])?;
    let last = cache::latest(db)?;
    if last.as_ref().is_some_and(|a| a.height > top) {
        bail!("node behind checkpoint")
    }
    check_indexer(node, top)?;
    if let Some(a) = &last {
        if a.height == top && a.hash == id(&tip["hash"])? {
            return Ok(a.clone());
        }
    }
    let keep = common(db, node, top)?;
    let start = cfg.deployment.as_ref().map_or(top, |d| d.from_block);
    let mut rollback = last.as_ref().map(|a| a.height) != keep;
    let mut from = keep.map_or(start, |h| h + 1).max(start);
    loop {
        let to = if cfg.deployment.is_some() {
            top.min(from.saturating_add(2047))
        } else {
            top
        };
        let at = anchor(node, to)?;
        if to == top {
            ensure!(at.hash == id(&tip["hash"])?, "tip changed during read");
        }
        let tx = db.transaction()?;
        if rollback {
            rollback = false;
            cache::rewind(&tx, keep)?;
        }
        if let Some(d) = &cfg.deployment {
            if from <= to {
                for pool in &d.pools {
                    Scan {
                        node,
                        db: &tx,
                        cfg,
                        ty: d.script(pool),
                        from,
                        to,
                    }
                    .run()?;
                }
            }
        }
        check_indexer(node, to)?;
        ensure!(
            id(&header(node, to)?["hash"])? == at.hash,
            "checkpoint changed during sync"
        );
        if let Some(base) = cache::latest(&tx)? {
            ensure!(
                id(&header(node, base.height)?["hash"])? == base.hash,
                "previous checkpoint changed during sync"
            );
        }
        cache::checkpoint(&tx, &at)?;
        tx.commit()?;
        if to == top {
            return Ok(at);
        }
        from = to + 1;
    }
}
