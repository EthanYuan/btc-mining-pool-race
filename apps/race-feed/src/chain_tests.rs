use super::*;
use crate::{
    cache::{self, Scope},
    chain::{self, Deployment, Network, Rpc},
    model::{digest, hex0},
};
use anyhow::{anyhow, bail};
use std::cell::RefCell;
const ABS: u64 = 0x4000_0000_0000_0000;
fn h(n: u64) -> String {
    format!("0x{n:064x}")
}
fn le(n: u64) -> Vec<u8> {
    n.to_le_bytes().to_vec()
}
fn table(f: &[Vec<u8>]) -> Vec<u8> {
    let mut off = 4 + 4 * f.len();
    let mut data = ((off + f.iter().map(Vec::len).sum::<usize>()) as u32)
        .to_le_bytes()
        .to_vec();
    for item in f {
        data.extend((off as u32).to_le_bytes());
        off += item.len();
    }
    data.extend(f.concat());
    data
}
fn blob(b: &[u8]) -> Vec<u8> {
    [(b.len() as u32).to_le_bytes().as_slice(), b].concat()
}
fn lock() -> Value {
    json!({"code_hash":h(8),"hash_type":"type","args":hex0([3;20])})
}
fn script() -> Value {
    json!({"code_hash":h(1),"hash_type":"data2","args":h(9)})
}
fn network() -> Network {
    Network {
        ckb_rpc: "http://ckb".into(),
        ckb_genesis: h(1000),
        bitcoin_api: "http://btc".into(),
        bitcoin_genesis: "01".repeat(32),
        network: "test".into(),
        confirmations: 24,
        deployment: Some(Deployment {
            code_hash: h(1),
            hash_type: "data2".into(),
            spv_type_hash: h(11),
            pools: vec![h(9)],
            from_block: 41,
        }),
    }
}
fn map() -> Vec<u8> {
    table(&[0x51, 0x52].map(|b| table(&[blob(b"pool"), table(&[]), table(&[blob(&[b])])])))
}
fn full_lock() -> Vec<u8> {
    table(&[hex::decode(&h(8)[2..]).unwrap(), vec![1], blob(&[3; 20])])
}
fn round(phase: u8, full: bool) -> Vec<u8> {
    let cfg = table(&[
        vec![4],
        hex::decode(&h(11)[2..]).unwrap(),
        840000u32.to_le_bytes().to_vec(),
        vec![6],
        vec![5],
        ckb_hash::blake2b_256(map()).to_vec(),
        vec![2],
        le(30_000_000_000),
        vec![2, 0],
        le(1000),
        le(ABS | 2200),
        le(ABS | 10000),
        le(0xc000_0000_0000_0000 | 7200),
        le(1000),
        vec![200, 0],
        full_lock(),
    ]);
    let entries = if full {
        table(&[table(&[
            [vec![0], le(30_000_000_001), le(42)].concat(),
            full_lock(),
        ])])
    } else {
        table(&[])
    };
    [
        vec![1],
        table(&[
            vec![phase],
            le(1),
            le(if full { 41 } else { 0 }),
            le(0),
            cfg,
            entries,
            vec![],
        ]),
    ]
    .concat()
}
fn stake() -> Vec<u8> {
    [
        vec![2],
        table(&[[le(1), vec![0], le(ABS | 2200)].concat(), full_lock()]),
    ]
    .concat()
}
fn tx(id: u64, inputs: &[u64], data: Vec<u8>) -> Value {
    let ty = script();
    let mut proxy = ty.clone();
    proxy["args"] = json!(digest(crate::decode::script(&ty).unwrap()));
    let witness = table(&[vec![], vec![], blob(&[vec![0; 4], map()].concat())]);
    json!({"hash":h(id),"inputs":inputs.iter().map(|&i|json!({"previous_output":{"tx_hash":h(i),"index":"0x0"}})).collect::<Vec<_>>(),
        "outputs":[{"capacity":"0x6fc23ac01","lock":proxy,"type":ty}],"outputs_data":[hex0(data)],"witnesses":[hex0(witness)]})
}
#[derive(Default)]
struct Chain {
    tip: u64,
    index_lag: bool,
    fork: u64,
    events: Vec<(u64, Value)>,
    scans: RefCell<Vec<Value>>,
    bad: bool,
}
impl Chain {
    fn block(&self, n: u64) -> String {
        h(1000
            + n
            + if self.fork > 0 && n >= self.fork {
                5000
            } else {
                0
            })
    }
    fn header(&self, n: u64) -> Value {
        json!({"number":format!("0x{n:x}"),"hash":self.block(n),"timestamp":format!("0x{:x}",n*1000),"parent_hash":self.block(n.saturating_sub(1))})
    }
    fn answer(&self, m: &str, a: &Value) -> Result<Value> {
        Ok(match m {
            "get_tip_header" => self.header(self.tip),
            "get_header_by_number" => self.header(chain::num(&a[0])?),
            "get_indexer_tip" => {
                let n = self.tip - u64::from(self.index_lag);
                json!({"block_number":format!("0x{n:x}"),"block_hash":self.block(n)})
            }
            "get_transactions" => {
                assert_eq!(a[0]["script_search_mode"], "exact");
                assert_eq!(a[0]["script"], script());
                let range = &a[0]["filter"]["block_range"];
                self.scans.borrow_mut().push(range.clone());
                let from = chain::num(&range[0])?;
                let to = chain::num(&range[1])?;
                let off = if a.as_array().unwrap().len() == 4 {
                    chain::num(&a[3])? as usize
                } else {
                    0
                };
                let take = chain::num(&a[2])? as usize;
                let items=self.events.iter().filter(|(n,_)|*n>=from && *n<to).skip(off).take(take).map(|(n,t)|{
                let mut cells=vec![];
                for (i,_) in t["inputs"].as_array().unwrap().iter().enumerate(){cells.push(json!(["input",format!("0x{i:x}")]))}
                for (i,o) in t["outputs"].as_array().unwrap().iter().enumerate(){if o["type"]==script(){cells.push(json!(["output",format!("0x{i:x}")]))}}
                json!({"tx_hash":t["hash"],"tx_index":"0x1","block_number":format!("0x{n:x}"),"cells":cells})
            }).collect::<Vec<_>>();
                json!({"objects":items,"last_cursor":format!("0x{:x}",off+take)})
            }
            "get_transaction" => {
                let (n, t) = self
                    .events
                    .iter()
                    .find(|(_, t)| t["hash"] == a[0])
                    .ok_or_else(|| anyhow!("not found"))?;
                json!({"transaction":t,"tx_status":{"status":"committed","block_hash":if self.bad {h(9999)}else{self.block(*n)},"tx_index":"0x1"}})
            }
            _ => bail!("unexpected request {m}"),
        })
    }
}
impl Rpc for Chain {
    fn batch(&self, calls: &[(&str, Value)]) -> Result<Vec<Value>> {
        calls.iter().map(|(m, a)| self.answer(m, a)).collect()
    }
}
fn example() -> Chain {
    Chain {
        tip: 42,
        events: vec![
            (41, tx(50, &[], round(0, false))),
            (42, tx(51, &[], stake())),
        ],
        ..Default::default()
    }
}
#[test]
fn r64_r65_r94_restart_incremental_collection_and_fork() -> Result<()> {
    let cfg = network();
    let mut c = example();
    let path = std::env::temp_dir().join(format!(
        "race-feed-restart-{}-{}.db",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)?
            .as_nanos()
    ));
    let mut db = cache::open(path.to_str().unwrap())?;
    chain::sync(&mut db, &c, &cfg)?;
    let owner = digest(full_lock());
    let personal = |db: &rusqlite::Connection| cache::bets(db, Scope::Player(&owner), None, 20);
    assert_eq!(personal(&db)?["items"][0]["state"], "queued");
    drop(db);
    let mut db = cache::open(path.to_str().unwrap())?;
    chain::sync(&mut db, &c, &cfg)?;
    assert_eq!(c.scans.borrow().len(), 1);
    c.tip = 68;
    c.events.push((67, tx(52, &[50, 51], round(0, true))));
    c.index_lag = true;
    assert!(chain::sync(&mut db, &c, &cfg).is_err());
    c.index_lag = false;
    c.bad = true;
    assert!(chain::sync(&mut db, &c, &cfg).is_err());
    assert_eq!(cache::latest(&db)?.unwrap().height, 42);
    c.bad = false;
    chain::sync(&mut db, &c, &cfg)?;
    assert_eq!(c.scans.borrow().last().unwrap(), &json!(["0x2b", "0x45"]));
    let r = cache::rounds(&db, None, 20, 24)?;
    assert_eq!(r["items"][0]["openingConfirmations"], 28);
    assert_eq!(r["items"][0]["fresh"], "30000000001");
    assert_eq!(r["items"][0]["groups"][0]["members"][0]["script"], "0x51");
    assert_eq!(personal(&db)?["items"][0]["state"], "included");
    c.tip = 69;
    c.events.push((69, tx(53, &[52], round(1, true))));
    chain::sync(&mut db, &c, &cfg)?;
    assert_eq!(
        cache::rounds(&db, None, 20, 24)?["items"][0]["phase"],
        "sealed"
    );
    c.fork = 67;
    c.events.truncate(2);
    chain::sync(&mut db, &c, &cfg)?;
    assert_eq!(c.scans.borrow().last().unwrap(), &json!(["0x2b", "0x46"]));
    assert_eq!(personal(&db)?["items"][0]["state"], "queued");
    assert_eq!(
        cache::rounds(&db, None, 20, 24)?["items"][0]["phase"],
        "open"
    );
    drop(db);
    std::fs::remove_file(path)?;
    Ok(())
}
#[test]
fn r75_r135_incomplete_or_foreign_history_cannot_replace_cache() -> Result<()> {
    let mut db = cache::open(":memory:")?;
    let mut c = example();
    let mut cfg = network();
    c.events[0].1["witnesses"][0] = json!("0x");
    assert!(chain::sync(&mut db, &c, &cfg).is_err());
    assert!(cache::latest(&db)?.is_none());
    c = example();
    chain::sync(&mut db, &c, &cfg)?;
    cfg.deployment.as_mut().unwrap().pools[0] = h(22);
    assert!(chain::sync(&mut db, &c, &cfg).is_err());
    cfg = network();
    cfg.ckb_genesis = h(123);
    assert!(chain::sync(&mut db, &c, &cfg).is_err());
    Ok(())
}
#[test]
fn r91_replay_finds_spent_bets_and_original_payments() -> Result<()> {
    let mut db = cache::open(":memory:")?;
    let mut c = example();
    c.tip = 2500;
    let mut refund = tx(88, &[51], vec![]);
    refund["outputs"][0] = json!({"type":null,"lock":lock(),"capacity":"0x6fc23ac01"});
    c.events.push((2400, refund));
    chain::sync(&mut db, &c, &network())?;
    let p = cache::bets(&db, Scope::Player(&digest(full_lock())), None, 20)?;
    assert_eq!(p["items"][0]["state"], "returned");
    assert_eq!(p["items"][0]["paid"], "30000000001");
    assert_eq!(p["items"][0]["transaction"], h(88));
    Ok(())
}
#[test]
fn r135_paged_indexer_does_not_drop_a_full_page() -> Result<()> {
    let mut db = cache::open(":memory:")?;
    let mut c = example();
    c.tip = 200;
    for n in 43..=168 {
        c.events.push((n, tx(100 + n, &[], stake())))
    }
    chain::sync(&mut db, &c, &network())?;
    let p = cache::bets(&db, Scope::Player(&digest(full_lock())), None, 100)?;
    assert_eq!(p["items"].as_array().unwrap().len(), 100);
    assert_eq!(
        cache::bets(
            &db,
            Scope::Player(&digest(full_lock())),
            p["nextCursor"].as_str(),
            100
        )?["items"]
            .as_array()
            .unwrap()
            .len(),
        27
    );
    Ok(())
}
#[test]
fn r128_coinbase_is_provisional_and_bound_to_height_and_txid() -> Result<()> {
    let raw =
        hex::decode(include_str!("../../../crates/race-judge/tests/fixtures/840000.hex").trim())?;
    let tx = race_judge::StrippedTransaction::parse(&raw).unwrap();
    let mut id = tx.txid();
    id.reverse();
    let block = crate::bitcoin_feed::block(840000, &h(100)[2..], &hex::encode(id), &raw)?;
    assert_eq!(block["provisional"], true);
    assert_eq!(block["height"], 840000);
    assert!(block["outputs"].as_array().unwrap().len() > 1);
    assert!(crate::bitcoin_feed::block(840000, &h(100)[2..], &"00".repeat(32), &raw).is_err());
    let mut v = json!({"height":840001,"mappingBytes":hex0(map()),"terms":{"poolCount":2}});
    assert!(crate::bitcoin_feed::judge(&v, &block).is_err());
    v["height"] = json!(840000);
    assert!(crate::bitcoin_feed::judge(&v, &block)?["hit"].is_null());
    Ok(())
}
#[test]
fn r135_omitted_history_and_unsupported_output_stop_the_batch() -> Result<()> {
    let mut db = cache::open(":memory:")?;
    let mut c = example();
    let cfg = network();
    chain::sync(&mut db, &c, &cfg)?;
    c.tip = 44;
    let mut t = tx(53, &[51], vec![]);
    t["outputs"][0] = json!({"type":null,"lock":lock(),"capacity":"0x6fc23ac00"});
    c.events.push((44, t));
    assert!(chain::sync(&mut db, &c, &cfg).is_err());
    assert_eq!(cache::latest(&db)?.unwrap().height, 42);
    c.events[2].1["inputs"][0]["previous_output"]["tx_hash"] = json!(h(999));
    assert!(chain::sync(&mut db, &c, &cfg).is_err());
    Ok(())
}
