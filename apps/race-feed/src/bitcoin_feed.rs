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

fn get(cfg: &Network, path: &str) -> Result<String> {
    Ok(String::from_utf8(request(
        &format!("{}/{}", cfg.bitcoin_api.trim_end_matches('/'), path),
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
pub fn observe(cfg: &Network, height: Option<u32>) -> Result<Value> {
    ensure!(
        get(cfg, "block-height/0")? == cfg.bitcoin_genesis,
        "wrong Bitcoin genesis"
    );
    let height = match height {
        Some(h) => h,
        None => get(cfg, "blocks/tip/height")?.parse()?,
    };
    let path = format!("block-height/{height}");
    let id = get(cfg, &path)?;
    hash(&id)?;
    let txid = get(cfg, &format!("block/{id}/txid/0"))?;
    hash(&txid)?;
    let raw = hex::decode(get(cfg, &format!("tx/{txid}/hex"))?)?;
    let out = block(height, &id, &txid, &raw)?;
    ensure!(get(cfg, &path)? == id, "Bitcoin chain changed");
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

// Newest first. The window is optional display data. A freshly read parent is
// the only way into a cached suffix, including after a same-height replacement.
fn history(
    head: &Value,
    cache: &[Value],
    mut parent: impl FnMut(&Value) -> Result<Value>,
) -> Result<Vec<Value>> {
    let mut result = Vec::with_capacity(12);
    let mut current = head.clone();
    loop {
        let h = current["height"].as_u64().context("history height")?;
        if let Some(i) = cache
            .iter()
            .position(|b| b["hash"] == current["hash"] && b["height"] == h)
        {
            result.extend(cache[i..].iter().take(12 - result.len()).cloned());
            break;
        }
        let mut row = json!({"height":h,"hash":current["hash"],"outputs":current["outputs"],"total":current["total"]});
        if result.len() == 11 || h == 0 {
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
    history(head, cache, |current| {
        let id = txt(&current["hash"])?;
        hash(id)?;
        let header: bitcoin::block::Header =
            deserialize(&hex::decode(get(cfg, &format!("block/{id}/header"))?)?)?;
        ensure!(
            header.block_hash().to_string() == id,
            "history block mismatch"
        );
        let parent = header.prev_blockhash.to_string();
        let height = u32::try_from(current["height"].as_u64().context("history height")?)?;
        if let Some(row) = cache
            .iter()
            .find(|b| b["hash"] == parent && b["height"] == height - 1)
        {
            return Ok(row.clone());
        }
        let txid = get(cfg, &format!("block/{parent}/txid/0"))?;
        hash(&txid)?;
        let raw = hex::decode(get(cfg, &format!("tx/{txid}/hex"))?)?;
        block(height - 1, &parent, &txid, &raw)
    })
}

#[cfg(test)]
mod trail_tests {
    use super::*;
    fn fixture(n: u32) -> Value {
        json!({"hash":format!("{n:064x}"), "height":n, "outputs":[],"total":"0", "raw":"not sent"})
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
