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
        bitcoin_fallbacks: vec![],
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
fn player_http_reads_only_published_data() -> Result<()> {
    let mut db = cache::open(":memory:")?;
    let mut cfg = network();
    let empty = crate::api::Health::default();
    let get = |url: &str, cfg: &Network, db: &rusqlite::Connection, s: &crate::api::Health| {
        crate::api::route(db, cfg, s, url)
    };
    assert_eq!(get("/v1/snapshot", &cfg, &db, &empty).0, 503);
    let c = example();
    let at = chain::sync(&mut db, &c, &cfg)?;
    let mut live = crate::api::Health::synced(at.clone());
    let (status, v) = get("/v1/snapshot", &cfg, &db, &live);
    assert_eq!(status, 200);
    assert_eq!(v["status"], "ready");
    assert_eq!(v["readOnly"], true);
    assert_eq!(v["rounds"]["items"][0]["count"], 0);
    assert!(v["account"].is_null());
    let url = format!("/v1/bets?lockHash={}&limit=20", digest(full_lock()));
    assert_eq!(
        get(&url, &cfg, &db, &live).1["items"][0]["outpoint"],
        format!("{}:0", h(51))
    );
    assert_eq!(get("/v1/bets", &cfg, &db, &live).0, 400);
    assert_eq!(get("/v1/bets?lockHash=0x123", &cfg, &db, &live).0, 400);
    assert_eq!(get("/v1/bets?pool=bad&period=1", &cfg, &db, &live).0, 400);
    assert_eq!(get("/v1/snapshot?limit=0", &cfg, &db, &live).0, 400);
    assert_eq!(get("/v1/snapshot?limit=1&limit=2", &cfg, &db, &live).0, 400);
    assert_eq!(get("/v1/rounds?cursor=bad", &cfg, &db, &live).0, 400);
    assert_eq!(get("/v1/demo", &cfg, &db, &live).0, 404);
    assert_eq!(get("/v1/snapshot?demo=1", &cfg, &db, &live).0, 400);
    live.btc_checked = crate::api::now();
    live.recent = (1..=144)
        .rev()
        .map(|height| json!({"height":height,"hash":h(height)}))
        .collect();
    live.btc = Some(live.recent[0].clone());
    assert_eq!(
        get("/v1/snapshot", &cfg, &db, &live).1["bitcoin"]["recent"]
            .as_array()
            .unwrap()
            .len(),
        12
    );
    assert_eq!(
        get("/v1/trends", &cfg, &db, &live).1["bitcoin"]["recent"]
            .as_array()
            .unwrap()
            .len(),
        144
    );
    live.btc = Some(json!({"hash":h(999)}));
    assert!(get("/v1/trends", &cfg, &db, &live).1["bitcoin"]["recent"].is_null());
    live.fail();
    let (code, v) = get(&url, &cfg, &db, &live);
    assert_eq!(code, 200);
    assert_eq!(v["status"], "stale");
    assert_eq!(v["items"].as_array().unwrap().len(), 1);
    cfg.deployment = None;
    let (code, v) = get("/v1/snapshot", &cfg, &db, &crate::api::Health::synced(at));
    assert_eq!(code, 200);
    assert_eq!(v["status"], "unconfigured");
    assert!(v["rounds"].is_null());
    assert_eq!(get(&url, &cfg, &db, &live).0, 503);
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
#[test]
fn r96_r129_timeout_and_target_refunds_record_only_confirmed_ckb_outputs() -> Result<()> {
    for timeout in [false, true] {
        let mut db = cache::open(":memory:")?;
        let mut c = example();
        let cfg = network();
        c.events.extend([
            (43, tx(52, &[50, 51], round(0, true))),
            (44, tx(53, &[52], round(1, true))),
        ]);
        let mut previous = 53;
        let proof = if timeout {
            c.events.push((45, tx(54, &[53], round(2, true))));
            previous = 54;
            vec![2, 0, 0, 0]
        } else {
            let coinbase = hex::decode(
                include_str!("../../../crates/race-judge/tests/fixtures/840000.hex").trim(),
            )?;
            let evidence = table(&[blob(&coinbase), blob(&[1])]);
            [
                vec![1, 0, 0, 0],
                table(&[map(), blob(&[1]), blob(&[1]), evidence]),
            ]
            .concat()
        };
        let mut paid = tx(80, &[previous], round(3, false));
        paid["witnesses"][0] = json!(hex0(table(&[vec![], blob(&proof), vec![]])));
        paid["outputs"].as_array_mut().unwrap().insert(
            0,
            json!({"type":null,"lock":lock(),"capacity":"0x6fc23ac02"}),
        );
        paid["outputs_data"]
            .as_array_mut()
            .unwrap()
            .insert(0, json!("0x"));
        c.events.push((46, paid));
        c.tip = 46;
        chain::sync(&mut db, &c, &cfg)?;
        let bets = cache::bets(&db, Scope::Player(&digest(full_lock())), None, 20)?;
        assert_eq!(bets["items"][0]["state"], "returned");
        assert_eq!(bets["items"][0]["paid"], "30000000002");
        let v = cache::round_at(&db, &h(9), "1", 46)?.unwrap();
        assert_eq!(v["outcome"], "refund");
        assert_eq!(v["phase"], "ready");
        assert_eq!(v["settlement"], h(80));
        assert_eq!(v["remainingCarry"], "0");
    }
    Ok(())
}
#[test]
fn r75_holes_reject_new_batch_without_losing_previous_checkpoint() -> Result<()> {
    let mut db = cache::open(":memory:")?;
    let mut c = example();
    let cfg = network();
    c.tip = 2100;
    c.events.push((2090, tx(500, &[50, 51], round(0, false))));
    assert!(chain::sync(&mut db, &c, &cfg).is_err());
    assert_eq!(cache::latest(&db)?.unwrap().height, 2088);
    c.events[2].1 = tx(500, &[50, 51], round(0, true));
    chain::sync(&mut db, &c, &cfg)?;
    assert_eq!(c.scans.borrow().last().unwrap(), &json!(["0x829", "0x835"]));
    assert_eq!(cache::latest(&db)?.unwrap().height, 2100);
    Ok(())
}
#[test]
fn r135_an_empty_deployment_has_no_synthetic_round_or_account() -> Result<()> {
    let mut db = cache::open(":memory:")?;
    let c = Chain {
        tip: 80,
        ..Default::default()
    };
    let cfg = network();
    let a = chain::sync(&mut db, &c, &cfg)?;
    let health = crate::api::Health::synced(a);
    let (code, s) = crate::api::route(&db, &cfg, &health, "/v1/snapshot");
    assert_eq!(code, 200);
    assert_eq!(s["status"], "ready");
    assert_eq!(s["rounds"]["items"], json!([]));
    assert!(s["account"].is_null());
    assert!(s["rounds"]["nextCursor"].is_null());
    assert!(s.get("ckbRpc").is_none() && s.get("bitcoinApi").is_none());
    Ok(())
}

#[test]
fn r94_snapshot_keeps_active_pools_separate_from_the_history_page() -> Result<()> {
    let mut db = cache::open(":memory:")?;
    let cfg = network();
    let mut c = example();
    c.tip = 70;
    c.events.push((60, tx(52, &[50, 51], round(0, true))));
    let at = chain::sync(&mut db, &c, &cfg)?;
    let s = crate::api::Health::synced(at);
    let (code, v) = crate::api::route(&db, &cfg, &s, "/v1/snapshot");
    assert_eq!(code, 200);
    assert_eq!(v["lobby"][0]["openingConfirmations"], 30);
    assert_eq!(v["lobby"][0]["openingConfirmed"], true);
    assert_eq!(v["lobby"][0]["count"], 1);
    assert_eq!(v["lobby"][0]["fresh"], "30000000001");
    let detail = format!("/v1/round?pool={}&period=1", h(9));
    let r = crate::api::route(&db, &cfg, &s, &detail).1;
    assert_eq!(r["round"]["roster"][0], format!("{}:0", h(51)));
    let url = format!("/v1/bets?lockHash={}", digest(full_lock()));
    let bets = crate::api::route(&db, &cfg, &s, &url).1;
    assert_eq!(bets["items"][0]["state"], "included");
    Ok(())
}

#[test]
fn offline_example_matches_the_same_read_api() -> Result<()> {
    let cfg = network();
    let mut c = example();
    let mut db = cache::open(":memory:")?;
    c.tip = 70;
    c.events.push((60, tx(52, &[50, 51], round(0, true))));
    c.events.push((62, tx(53, &[], stake())));
    let at = chain::sync(&mut db, &c, &cfg)?;
    let mut s = crate::api::Health::synced(at);
    let raw =
        hex::decode(include_str!("../../../crates/race-judge/tests/fixtures/840000.hex").trim())?;
    let mut txid = race_judge::StrippedTransaction::parse(&raw).unwrap().txid();
    txid.reverse();
    s.btc = Some(crate::bitcoin_feed::block(
        840000,
        "0000000000000000000320283a032748cef8227873ff4872689bf23f1cda83a5",
        &hex::encode(txid),
        &raw,
    )?);
    s.btc_checked = crate::api::now();
    let mut examples = json!({"synthetic":true,"requests":{}});
    for url in [
        "/v1/snapshot".to_owned(),
        format!("/v1/bets?lockHash={}", digest(full_lock())),
        format!("/v1/round?pool={}&period=1", h(9)),
        format!("/v1/target?pool={}&period=1", h(9)),
    ] {
        let (code, mut v) = crate::api::route(&db, &cfg, &s, &url);
        assert_eq!(code, 200);
        v["checkedAt"] = json!(70);
        if url == "/v1/snapshot" {
            v["now"] = json!(70);
            v["bitcoin"]["checkedAt"] = json!(70);
        }
        examples["requests"][url] = v;
    }
    let raw = serde_json::to_string_pretty(&examples)? + "\n";
    if let Ok(path) = std::env::var("RACE_EXAMPLE_OUT") {
        std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(path)
            .and_then(|mut f| std::io::Write::write_all(&mut f, raw.as_bytes()))?;
    } else {
        assert_eq!(raw, std::fs::read_to_string("example.json")?);
    }
    Ok(())
}

#[test]
fn standings_count_confirmed_periods_and_tickets_at_one_checkpoint() -> Result<()> {
    let db = cache::open(":memory:")?;
    let mut cfg = network();
    cfg.confirmations = 3;
    let mut bet = crate::model::Bet {
        point: format!("{}:0", h(10)),
        pool: h(1),
        period: "1".into(),
        height: 2,
        time_ms: 2000,
        lock_hash: h(7),
        payout: "0x51".into(),
        choice: 0,
        stake: 500,
        refund_after: 5000,
    };
    for (n, outcome) in [(1, "prize"), (2, "carry"), (3, "refund"), (4, "prize")] {
        let tx = h(n + 20);
        let height = n * 10;
        let r = json!({"pool":h(1),"period":n.to_string(),"roundRef":format!("{tx}:2"),
         "opens":1000+n*100,"outcome":outcome,"settledChoice":if n==2 {1}else{0},"settlement":tx,
         "groups":[{"id":h(5),"name":n.to_string(),"members":[{"script":"0x51"}]},
          {"id":h(6),"name":"second","members":[{"script":"0x52"}]}]});
        cache::version(&db, &r, height, true)?;
        for i in 0..2 {
            bet.period = n.to_string();
            bet.point = format!("{}:{i}", h(n + 60));
            cache::place(&db, &bet)?;
            let state = match outcome {
                "refund" => "returned",
                "carry" => "rolled",
                _ => "won",
            };
            let mut c = crate::model::Change::new(height, &tx, state);
            if state != "rolled" {
                c.output = Some(i);
                c.paid = Some(501);
            }
            cache::change(&db, &bet.point, &c)?;
        }
    }
    let a = cache::Anchor {
        height: 41,
        hash: h(91),
        time_ms: 87_550_000,
        median_ms: 0,
    };
    cache::checkpoint(&db, &a)?;
    let live = crate::api::Health::synced(a);
    let read = |url| crate::api::route(&db, &cfg, &live, url);
    let (code, all) = read("/v1/rankings");
    assert_eq!(code, 200);
    assert_eq!(all["periods"], 2);
    assert_eq!(all["groups"][0]["id"], h(5));
    assert_eq!(all["groups"][0]["scripts"], json!(["0x51"]));
    assert_eq!(all["groups"][0]["total"], 2);
    assert_eq!(all["groups"][1]["hits"], 1);
    assert_eq!(
        all["players"][0],
        json!({"id":h(7),"total":4,"hits":2,"rounds":2,"wins":1,"paid":"1002"})
    );
    assert_eq!(read("/v1/rankings?days=1").1["periods"], 1);
    assert_eq!(read("/v1/rankings?days=5").0, 400);
    Ok(())
}
