//! Esplora observations are provisional. Only the CKB read model records payments.
use super::{ensure, json, Result, Value};
use crate::{
    chain::{array, request, txt, Network},
    model::hex0,
};
use anyhow::Context;
use bitcoin::{
    consensus::{deserialize, serialize},
    Transaction,
};
use molecule::prelude::Entity;
use race_judge::{PoolMap, StrippedTransaction};
use std::collections::BTreeMap;

// Keep a complete observation on one provider. A partial result from another
// fork must never supply the coinbase for a different endpoint's tip.
pub(crate) fn with_provider<T>(
    cfg: &Network,
    mut attempt: impl FnMut(&str) -> Result<T>,
) -> Result<T> {
    let mut last = None;
    for endpoint in std::iter::once(&cfg.bitcoin_api).chain(&cfg.bitcoin_fallbacks) {
        match attempt(endpoint) {
            Ok(data) => return Ok(data),
            Err(e) => last = Some(e),
        }
    }
    Err(last.context("no configured Bitcoin API")?)
}
fn get(endpoint: &str, path: &str) -> Result<String> {
    Ok(String::from_utf8(request(
        &format!("{}/{}", endpoint.trim_end_matches('/'), path),
        None,
    )?)?
    .trim()
    .to_owned())
}
fn hash(s: &str) -> Result<()> {
    ensure!(
        s.len() == 64 && hex::decode(s).is_ok(),
        "invalid Bitcoin identifier"
    );
    Ok(())
}
pub fn block(height: u32, hash_hex: &str, txid: &str, raw: &[u8]) -> Result<Value> {
    hash(hash_hex)?;
    hash(txid)?;
    let mut tx: Transaction = deserialize(raw)?;
    for input in &mut tx.input {
        input.witness.clear();
    }
    let bytes = serialize(&tx);
    let tx = StrippedTransaction::parse(&bytes)
        .map_err(|_| anyhow::anyhow!("invalid Bitcoin transaction"))?;
    let mut digest = tx.txid();
    digest.reverse();
    ensure!(
        tx.is_coinbase() && hex::encode(digest) == txid,
        "wrong coinbase or txid"
    );
    let mut total = 0u64;
    let mut outputs = vec![];
    for o in tx.outputs() {
        total = total
            .checked_add(o.value_sats)
            .context("coinbase overflow")?;
        outputs.push(json!({"sats":o.value_sats.to_string(),"script":hex0(o.script_pubkey)}));
    }
    Ok(
        json!({"height":height,"hash":hash_hex,"tx":txid,"outputs":outputs,"total":total.to_string(),"raw":hex0(bytes),"provisional":true}),
    )
}
// Testnet3 can advance by dozens of blocks between two polls. Fetching
// a raw block by hash keeps the header and coinbase together even while
// an explorer's transaction index is catching up.
fn raw_observation(height: u32, id: &str, raw: &[u8]) -> Result<Value> {
    let full: bitcoin::Block = deserialize(raw)?;
    ensure!(full.block_hash().to_string() == id, "wrong Bitcoin block");
    ensure!(full.check_merkle_root(), "wrong Bitcoin transaction root");
    let coinbase = full.txdata.first().context("missing coinbase")?;
    let mut out = block(
        height,
        id,
        &coinbase.compute_txid().to_string(),
        &serialize(coinbase),
    )?;
    out["parent"] = json!(full.header.prev_blockhash.to_string());
    Ok(out)
}

fn by_hash(endpoint: &str, height: u32, id: &str, prefer_block: bool) -> Result<Value> {
    hash(id)?;
    if prefer_block {
        let url = format!("{}/block/{id}/raw", endpoint.trim_end_matches('/'));
        if let Ok(raw) = request(&url, None) {
            return raw_observation(height, id, &raw);
        }
    }
    let txid = get(endpoint, &format!("block/{id}/txid/0"))?;
    hash(&txid)?;
    let raw = hex::decode(get(endpoint, &format!("tx/{txid}/hex"))?)?;
    block(height, id, &txid, &raw)
}

// A replica can answer with a tip hundreds of blocks behind another.
// Compare fresh readings, never promote the previous poll to a new one.
// The chosen height still needs a canonical hash check around the read.
fn sample_tip(previous: Option<u32>, mut read: impl FnMut() -> Result<u32>) -> Result<u32> {
    let mut best = read()?;
    for _ in 0..2 {
        if previous.is_none_or(|h| best >= h) {
            break;
        }
        best = best.max(read()?);
    }
    Ok(best)
}
pub fn refresh_tip(cfg: &Network, previous: Option<u32>) -> Result<Value> {
    with_provider(cfg, |endpoint| observe_at(cfg, endpoint, None, previous))
}

pub fn observe(cfg: &Network, height: Option<u32>) -> Result<Value> {
    with_provider(cfg, |endpoint| observe_at(cfg, endpoint, height, None))
}
fn observe_at(
    cfg: &Network,
    endpoint: &str,
    height: Option<u32>,
    previous: Option<u32>,
) -> Result<Value> {
    ensure!(
        get(endpoint, "block-height/0")? == cfg.bitcoin_genesis,
        "wrong Bitcoin genesis"
    );
    let height = match height {
        Some(h) => h,
        None => sample_tip(
            previous,
            || Ok(get(endpoint, "blocks/tip/height")?.parse()?),
        )?,
    };
    let path = format!("block-height/{height}");
    let id = get(endpoint, &path)?;
    let out = by_hash(endpoint, height, &id, cfg.network == "Testnet3")?;
    ensure!(get(endpoint, &path)? == id, "Bitcoin chain changed");
    Ok(out)
}
pub fn judge(round: &Value, observed: &Value) -> Result<Value> {
    let h = u32::try_from(round["height"].as_u64().context("target")?)?;
    ensure!(observed["height"] == h, "target height changed");
    let map = hex::decode(
        txt(&round["mappingBytes"])?
            .strip_prefix("0x")
            .context("map hex")?,
    )?;
    let raw = hex::decode(
        txt(&observed["raw"])?
            .strip_prefix("0x")
            .context("tx hex")?,
    )?;
    let count = u8::try_from(round["terms"]["poolCount"].as_u64().context("pool count")?)?;
    let pools = PoolMap::parse(&map, count).map_err(|_| anyhow::anyhow!("invalid mapping"))?;
    let hit = pools
        .at_height(h, h, &raw)
        .map_err(|_| anyhow::anyhow!("invalid target coinbase"))?;
    let groups = race_judge::packed::PoolMap::from_slice(&map)?;
    let mut options = BTreeMap::new();
    for (n, group) in groups.into_iter().enumerate() {
        for s in group.scripts().into_iter() {
            options.insert(hex0(s.raw_data()), n);
        }
    }
    let mut out = observed.clone();
    let mut paid = vec![0u64; count as usize];
    for (i, o) in array(&observed["outputs"])?.iter().enumerate() {
        if let Some(n) = options.get(txt(&o["script"])?) {
            paid[*n] = paid[*n]
                .checked_add(txt(&o["sats"])?.parse()?)
                .context("amount overflow")?;
            out["outputs"][i]["group"] = json!(n);
        } else {
            out["outputs"][i]["group"] = Value::Null;
        }
    }
    out["groupSats"] = json!(paid.iter().map(u64::to_string).collect::<Vec<_>>());
    out["hit"] = json!(hit);
    out["proofStatus"] = json!("unverified");
    Ok(out)
}

pub const WINDOW: usize = 144;

// Newest first. The window is optional display data. A freshly read parent is
// the only way into a cached suffix, including after a same-height replacement.
fn history(
    head: &Value,
    cache: &[Value],
    parent: impl FnMut(&Value) -> Result<Value>,
) -> Result<Vec<Value>> {
    // Publish the first 12 immediately, then extend only the oldest edge.
    // An interrupted batch leaves the previously published prefix intact.
    if cache
        .first()
        .is_some_and(|b| b["hash"] == head["hash"] && b["height"] == head["height"])
    {
        if cache.len() >= WINDOW || cache.last().is_some_and(|b| b["height"] == 0) {
            return Ok(cache.to_vec());
        }
        let mut result = cache.to_vec();
        let tail = result.pop().context("missing history")?;
        let more = segment(&tail, &[], (WINDOW - result.len()).min(13), parent)?;
        result.extend(more);
        return Ok(result);
    }
    // The cached suffix can be farther away than the 12-block lobby
    // preview. Follow hash links to the old head, bounded by the window.
    let limit = if cache.is_empty() { 12 } else { WINDOW };
    segment(head, cache, limit, parent)
}
fn segment(
    head: &Value,
    cache: &[Value],
    limit: usize,
    mut parent: impl FnMut(&Value) -> Result<Value>,
) -> Result<Vec<Value>> {
    let mut result = Vec::with_capacity(WINDOW);
    let mut current = head.clone();
    loop {
        let h = current["height"].as_u64().context("history height")?;
        if let Some(i) = cache
            .iter()
            .position(|b| b["hash"] == current["hash"] && b["height"] == h)
        {
            result.extend(cache[i..].iter().take(WINDOW - result.len()).cloned());
            break;
        }
        let mut row = json!({"height":h,"hash":current["hash"],"outputs":current["outputs"],"total":current["total"]});
        if result.len() + 1 == limit || h == 0 {
            result.push(row);
            break;
        }
        let previous = parent(&current)?;
        ensure!(previous["height"] == h - 1, "history gap");
        row["parent"] = previous["hash"].clone();
        result.push(row);
        current = previous;
    }
    Ok(result)
}

pub fn recent(cfg: &Network, head: &Value, cache: &[Value]) -> Result<Vec<Value>> {
    with_provider(cfg, |endpoint| {
        ensure!(
            get(endpoint, "block-height/0")? == cfg.bitcoin_genesis,
            "wrong Bitcoin genesis"
        );
        history(head, cache, |current| {
            let id = txt(&current["hash"])?;
            hash(id)?;
            let parent = if let Some(p) = current["parent"].as_str() {
                p.to_owned()
            } else {
                let header: bitcoin::block::Header =
                    deserialize(&hex::decode(get(endpoint, &format!("block/{id}/header"))?)?)?;
                ensure!(
                    header.block_hash().to_string() == id,
                    "history block mismatch"
                );
                header.prev_blockhash.to_string()
            };
            let height = u32::try_from(current["height"].as_u64().context("history height")?)?;
            if let Some(row) = cache
                .iter()
                .find(|b| b["hash"] == parent && b["height"] == height - 1)
            {
                return Ok(row.clone());
            }
            by_hash(endpoint, height - 1, &parent, cfg.network == "Testnet3")
        })
    })
}

#[cfg(test)]
mod trail_tests {
    use super::*;
    fn fixture(n: u32) -> Value {
        json!({"hash":format!("{n:064x}"), "height":n, "outputs":[],"total":"0", "raw":"not sent"})
    }
    #[test]
    fn a_lagging_replica_does_not_force_a_rewind_or_pin_an_old_tip() {
        let mut heights = [800, 998, 1011].into_iter();
        assert_eq!(
            sample_tip(Some(1000), || Ok(heights.next().unwrap())).unwrap(),
            1011
        );
        assert_eq!(sample_tip(Some(1000), || Ok(999)).unwrap(), 999);
        assert!(sample_tip(Some(1000), || anyhow::bail!("unavailable")).is_err());
    }
    #[test]
    fn raw_observation_requires_the_requested_block_and_transaction_root() {
        let mut full = bitcoin::blockdata::constants::genesis_block(bitcoin::Network::Testnet);
        let id = full.block_hash().to_string();
        let raw = serialize(&full);
        let row = raw_observation(0, &id, &raw).unwrap();
        assert_eq!(row["tx"], full.txdata[0].compute_txid().to_string());
        assert_eq!(row["parent"], full.header.prev_blockhash.to_string());
        assert!(raw_observation(0, &"0".repeat(64), &raw).is_err());
        full.txdata[0].output[0].value = bitcoin::Amount::from_sat(1);
        assert!(raw_observation(0, &id, &serialize(&full)).is_err());
    }

    #[test]
    fn tips_more_than_one_batch_apart_still_reconnect() {
        let step = |b: &Value| Ok(fixture(b["height"].as_u64().unwrap() as u32 - 1));
        let first = history(&fixture(200), &[], step).unwrap();
        let next = history(&fixture(240), &first, step).unwrap();
        assert_eq!(next.len(), 52);
        assert_eq!(next.last().unwrap()["height"], 189);
        assert!(next.windows(2).all(|p| p[0]["parent"] == p[1]["hash"]));
        let fork = history(&fixture(450), &next, step).unwrap();
        assert_eq!(fork.len(), WINDOW);
        assert_eq!(fork.last().unwrap()["height"], 307);
    }

    #[test]
    fn trend_batches_preserve_links_and_roll_the_full_window() {
        let mut chain = vec![];
        for n in 1..=12 {
            chain = history(&fixture(201), &chain, |b| {
                Ok(fixture(b["height"].as_u64().unwrap() as u32 - 1))
            })
            .unwrap();
            assert_eq!(chain.len(), n * 12);
            assert!(chain.windows(2).all(|p| p[0]["parent"] == p[1]["hash"]));
        }
        let next = history(&fixture(202), &chain, |_| Ok(fixture(201))).unwrap();
        assert_eq!(next.len(), 144);
        assert_eq!(next[143]["height"], 59);
    }
    #[test]
    fn r94_follows_parents_reuses_only_linked_history_and_bounds_the_window() {
        let first = history(&fixture(17), &[], |b| {
            Ok(fixture(b["height"].as_u64().unwrap() as u32 - 1))
        })
        .unwrap();
        assert_eq!(first.len(), 12);
        assert_eq!(first[11]["height"], 6);
        assert!(first.iter().all(|v| v.get("raw").is_none()));
        let mut calls = 0;
        let next = history(&fixture(18), &first, |_| {
            calls += 1;
            Ok(fixture(17))
        })
        .unwrap();
        assert_eq!(calls, 1);
        assert_eq!(next[11]["height"], 7);
        let mut fork = fixture(18);
        fork["hash"] = json!("f".repeat(64));
        let replaced = history(&fork, &next, |_| Ok(fixture(17))).unwrap();
        assert_eq!(replaced[0]["hash"], fork["hash"]);
        assert_eq!(replaced[0]["parent"], next[1]["hash"]);
        assert!(history(&fork, &next, |_| Ok(fixture(16))).is_err());
    }
}
