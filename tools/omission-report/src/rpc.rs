//! Read-only CKB RPC. Query spent AND live outputs. Refuse a moving or lagging view.
use crate::{wire::*, Result};
use serde_json::{json, Value};
use std::{
    collections::BTreeSet,
    io::Write,
    process::{Command, Stdio},
};

trait Read {
    fn batch(&self, calls: &[(&str, Value)]) -> Result<Vec<Value>>;
    fn one(&self, m: &str, p: Value) -> Result<Value> {
        self.batch(&[(m, p)])?
            .pop()
            .ok_or_else(|| "empty reply".into())
    }
}
struct Rpc<'a>(&'a str);
impl Read for Rpc<'_> {
    fn batch(&self, calls: &[(&str, Value)]) -> Result<Vec<Value>> {
        let q = calls
            .iter()
            .enumerate()
            .map(|(i, (m, p))| json!({"jsonrpc":"2.0","id":i,"method":m,"params":p}))
            .collect::<Vec<_>>();
        let mut cmd = Command::new("curl");
        let mut child = cmd
            .args([
                "-q",
                "--silent",
                "--http1.1",
                "--retry",
                "2",
                "--retry-all-errors",
                "--globoff",
                "--show-error",
                "--fail",
                "--proto",
                "=http,https",
                "--connect-timeout",
                "10",
                "--max-time",
                "60",
                "-H",
                "Content-Type: application/json",
                "--data-binary",
                "@-",
                "--url",
                self.0,
            ])
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()?;
        child
            .stdin
            .take()
            .ok_or("curl stdin")?
            .write_all(&serde_json::to_vec(&q)?)?;
        let o = child.wait_with_output()?;
        if !o.status.success() {
            return Err("CKB RPC request failed".into());
        }
        let mut a = serde_json::from_slice::<Vec<Value>>(&o.stdout)?;
        a.sort_by_key(|v| v["id"].as_u64());
        if a.len() != calls.len() {
            return Err("partial RPC batch".into());
        }
        for (i, v) in a.iter().enumerate() {
            if v["id"].as_u64() != Some(i as u64) || v["result"].is_null() || !v["error"].is_null()
            {
                return Err(format!("invalid or missing {} response", calls[i].0).into());
            }
        }
        Ok(a.into_iter().map(|mut v| v["result"].take()).collect())
    }
}
fn height(n: u64) -> String {
    format!("0x{n:x}")
}
fn header(r: &impl Read, n: u64) -> Result<Value> {
    let h = r.one("get_header_by_number", json!([height(n)]))?;
    if num(&h["number"])? != n {
        return Err("header height mismatch".into());
    }
    Ok(h)
}
fn check(r: &impl Read, n: u64, anchor: &str) -> Result<()> {
    let tip = r.one("get_indexer_tip", json!([]))?;
    let i = num(&tip["block_number"])?;
    if i < n
        || id(&header(r, i)?["hash"])? != id(&tip["block_hash"])?
        || id(&header(r, n)?["hash"])? != anchor
    {
        return Err("indexer lag or reorganization, retry after synchronization".into());
    }
    Ok(())
}
fn events(r: &impl Read, ty: &Value, n: u64) -> Result<Vec<Value>> {
    let key = json!({"script":ty,"script_type":"type","script_search_mode":"exact","group_by_transaction":true,
   "filter":{"block_range":["0x0",height(n.checked_add(1).ok_or("tip overflow")?)]}});
    let mut args = json!([key, "asc", "0x40"]);
    let mut cursors = BTreeSet::new();
    let mut out = vec![];
    loop {
        let result = r.one("get_transactions", args.clone())?;
        let page = array(&result["objects"])?;
        for batch in page.chunks(16) {
            let mut queries = vec![];
            for rec in batch {
                queries.push(("get_transaction", json!([id(&rec["tx_hash"])?])));
                queries.push((
                    "get_header_by_number",
                    json!([height(num(&rec["block_number"])?)]),
                ));
            }
            let replies = r.batch(&queries)?;
            for (row, pair) in batch.iter().zip(replies.as_chunks::<2>().0.iter()) {
                let (tx, h) = (&pair[0], &pair[1]);
                let st = &tx["tx_status"];
                let t = &tx["transaction"];
                let number = num(&row["block_number"])?;
                let index = num(&row["tx_index"])?;
                if number > n
                    || num(&h["number"])? != number
                    || st["status"] != "committed"
                    || id(&st["block_hash"])? != id(&h["hash"])?
                    || id(&t["hash"])? != id(&row["tx_hash"])?
                    || (!st["tx_index"].is_null() && num(&st["tx_index"])? != index)
                {
                    return Err("transaction, indexer and header disagree".into());
                }
                // Save only public transaction fields needed to reproduce the score.
                out.push(json!({"height":number,"index":index,"time_ms":num(&h["timestamp"])?,"block_hash":h["hash"],
     "tx":{"hash":t["hash"],"inputs":t["inputs"],"outputs":t["outputs"],"outputs_data":t["outputs_data"]}}));
            }
        }
        if page.len() < 64 {
            break;
        }
        let cursor = text(&result["last_cursor"])?;
        if !cursors.insert(cursor.to_owned()) {
            return Err("repeated indexer cursor".into());
        }
        args = json!([key, "asc", "0x40", cursor]);
    }
    Ok(out)
}
fn read(r: &impl Read, config: &Value) -> Result<Value> {
    let genesis = id(&header(r, 0)?["hash"])?;
    if genesis != id(&config["genesis"])? {
        return Err("wrong CKB network".into());
    }
    let latest = r.one("get_tip_header", json!([]))?;
    let confirmations = config["confirmations"].as_u64().unwrap_or(24);
    if confirmations < 1 {
        return Err("positive confirmation count required".into());
    }
    let n = num(&latest["number"])?
        .checked_sub(confirmations - 1)
        .ok_or("insufficient confirmations")?;
    let anchor = id(&header(r, n)?["hash"])?;
    check(r, n, &anchor)?;
    let mut times = vec![];
    for i in (n.saturating_sub(36)..=n).collect::<Vec<_>>().chunks(16) {
        let q = i
            .iter()
            .map(|num| ("get_header_by_number", json!([height(*num)])))
            .collect::<Vec<_>>();
        for (v, want) in r.batch(&q)?.iter().zip(i) {
            if num(&v["number"])? != *want {
                return Err("bad median window".into());
            }
            times.push(num(&v["timestamp"])?);
        }
    }
    times.sort_unstable();
    let mut pools = vec![];
    for ty in array(&config["pools"])? {
        script(ty)?;
        id(&ty["args"])?;
        pools.push(json!({"type_script":ty,"events":events(r,ty,n)?}));
    }
    if pools.is_empty() {
        return Err("no pool type scripts supplied".into());
    }
    check(r, n, &anchor)?;
    Ok(
        json!({"sample":false,"height":n,"block_hash":anchor,"genesis":genesis,"confirmations":confirmations,"median_ms":times[times.len()/2],"pools":pools}),
    )
}
pub fn snapshot(config: &Value) -> Result<Value> {
    read(&Rpc(text(&config["rpc"])?), config)
}

#[cfg(test)]
mod tests {
    use super::*;
    struct Mock {
        height: u64,
        hash: String,
    }
    impl Read for Mock {
        fn batch(&self, calls: &[(&str, Value)]) -> Result<Vec<Value>> {
            Ok(calls
                .iter()
                .map(|(m, args)| match *m {
                    "get_indexer_tip" => {
                        json!({"block_number":height(self.height),"block_hash":self.hash})
                    }
                    "get_header_by_number" => json!({"number":args[0],"hash":self.hash}),
                    _ => panic!("unexpected RPC"),
                })
                .collect())
        }
    }
    #[test]
    fn r135_lag_and_reorg_stop_publication() {
        let a = hex0(&[1; 32]);
        let b = hex0(&[2; 32]);
        let r = Mock {
            height: 50,
            hash: a.clone(),
        };
        assert!(check(&r, 51, &a).is_err());
        assert!(check(&r, 49, &b).is_err());
        check(&r, 50, &a).unwrap();
    }
}

#[cfg(test)]
mod paging {
    use super::*;
    struct History(Vec<Value>);
    impl Read for History {
        fn batch(&self, calls: &[(&str, Value)]) -> Result<Vec<Value>> {
            let mut out = vec![];
            for (method, args) in calls {
                out.push(match *method{
      "get_transactions"=>{
        assert_eq!(args[0]["script_search_mode"],"exact");
        assert_eq!(args[0]["filter"]["block_range"],json!(["0x0","0x1f5"]));
        let skip=if args.get(3).is_some(){assert_eq!(args[3],"0x01");64}else{0};
        let rows=self.0.iter().skip(skip).take(64).map(|e|json!({"block_number":height(e["height"].as_u64().unwrap()),"tx_index":height(e["index"].as_u64().unwrap()),"tx_hash":e["tx"]["hash"]})).collect::<Vec<_>>();
        json!({"last_cursor":"0x01","objects":rows})
      }
      "get_transaction"=>{
       let e=self.0.iter().find(|e|e["tx"]["hash"]==args[0]).unwrap();
       json!({"transaction":e["tx"],"tx_status":{"status":"committed","block_hash":e["block_hash"]}})
      }
      "get_header_by_number"=>{
       let e=self.0.iter().find(|e|e["height"]==num(&args[0]).unwrap()).unwrap();
       json!({"number":args[0],"timestamp":height(e["time_ms"].as_u64().unwrap()),"hash":e["block_hash"]})
      }
      _=>panic!("unexpected RPC")
     });
            }
            Ok(out)
        }
    }
    #[test]
    fn spent_history_survives_indexer_pagination() {
        let s = crate::sample::snapshot();
        let mut list = array(&s["events"]).unwrap().clone();
        for i in 2..=50u8 {
            let mut e = list.last().unwrap().clone();
            e["index"] = json!(i);
            e["tx"]["hash"] = json!(hex0(&[i; 32]));
            list.push(e);
        }
        let r = History(list);
        let actual = events(&r, &s["type_script"], 500).unwrap();
        assert_eq!(r.0, actual);
        assert!(actual.len() > 64);
    }
}
