use super::*;
use crate::cache::{self, Anchor, Scope};
use crate::model::{Bet, Change};

fn hash(n: u64) -> String {
    format!("0x{n:064x}")
}
fn tip(h: u64) -> Anchor {
    Anchor {
        height: h,
        hash: hash(h),
        time_ms: h * 1000,
        median_ms: h.saturating_sub(18) * 1000,
    }
}
fn bet(n: u64, owner: u64) -> Bet {
    Bet {
        pool: hash(111),
        period: (n / 2000 + 1).to_string(),
        point: format!("{}:0", hash(n)),
        height: n / 10 + 10,
        time_ms: (n / 10 + 10) * 1000,
        lock_hash: hash(owner),
        payout: format!("0x{}", "11".repeat(73)),
        choice: (n % 8) as u8,
        stake: 30_000_000_001,
        refund_after: 4000,
    }
}
#[test]
fn r135_personal_history_is_scoped_and_paged() -> Result<()> {
    let db = cache::open(":memory:")?;
    for i in 1..=7 {
        cache::place(&db, &bet(i, i % 2))?;
    }
    cache::checkpoint(&db, &tip(11))?;
    let who = hash(1);
    let page = cache::bets(&db, Scope::Player(&who), None, 2)?;
    let c = page["nextCursor"].as_str().unwrap();
    assert_eq!(page["items"][0]["outpoint"], bet(7, 1).point);
    assert_eq!(page["items"][1]["stake"], "30000000001");
    assert!(cache::bets(&db, Scope::Player(&hash(0)), Some(c), 2).is_err());
    cache::place(&db, &bet(20, 1))?;
    cache::change(
        &db,
        &bet(3, 1).point,
        &Change::new(12, &hash(100), "included"),
    )?;
    cache::checkpoint(&db, &tip(12))?;
    let old = cache::bets(&db, Scope::Player(&who), Some(c), 2)?;
    assert_eq!(old["items"][0]["outpoint"], bet(3, 1).point);
    assert_eq!(old["items"][0]["state"], "locked");
    assert!(old["nextCursor"].is_null());
    assert_eq!(
        cache::bets(&db, Scope::Player(&who), None, 5)?["items"][3]["state"],
        "included"
    );
    assert!(cache::bets(&db, Scope::Player(&who), None, 101).is_err());
    assert!(cache::place(&db, &bet(7, 1)).is_err());
    Ok(())
}
#[test]
fn r65_rewind_rejects_orphan_cursors_and_unspends_bets() -> Result<()> {
    let db = cache::open(":memory:")?;
    let owner = hash(1);
    let page = |cur: Option<&str>| cache::bets(&db, Scope::Player(&owner), cur, 1);
    cache::place(&db, &bet(1, 1))?;
    cache::checkpoint(&db, &tip(10))?;
    cache::place(&db, &bet(11, 1))?;
    cache::change(
        &db,
        &bet(1, 1).point,
        &Change::new(11, &hash(999), "included"),
    )?;
    cache::checkpoint(&db, &tip(11))?;
    let p = page(None)?;
    cache::rewind(&db, Some(10))?;
    cache::checkpoint(
        &db,
        &Anchor {
            hash: hash(200),
            ..tip(11)
        },
    )?;
    assert!(page(p["nextCursor"].as_str()).is_err());
    assert_eq!(page(None)?["items"][0]["state"], "locked");
    assert!(page(None)?["nextCursor"].is_null());
    Ok(())
}

#[test]
fn r91_refunds_follow_confirmed_outputs_and_median_time() -> Result<()> {
    let db = cache::open(":memory:")?;
    cache::place(&db, &bet(1, 1))?;
    let page = || cache::bets(&db, Scope::Period(&hash(111), "1"), None, 20);
    cache::checkpoint(&db, &tip(4017))?;
    assert_eq!(page()?["items"][0]["state"], "locked");
    cache::checkpoint(&db, &tip(4018))?;
    assert_eq!(page()?["items"][0]["state"], "returnable");
    let tx = hash(222);
    let mut action = Change::new(4019, &tx, "returned");
    action.output = Some(0);
    action.paid = Some(30_000_000_002);
    cache::change(&db, &bet(1, 1).point, &action)?;
    cache::checkpoint(&db, &tip(4019))?;
    assert_eq!(page()?["items"][0]["paid"], "30000000002");
    assert_eq!(page()?["items"][0]["state"], "returned");
    Ok(())
}

#[test]
#[ignore = "explicit local sizing run, uses a new disk file"]
fn profile_player_history() -> Result<()> {
    use std::time::Instant;
    let file = std::env::var("RACE_BENCH_DB")?;
    ensure!(
        !std::path::Path::new(&file).exists(),
        "use a new benchmark file"
    );
    let mut db = cache::open(&file)?;
    let player = hash(1);
    let mut start = 0;
    let mut elapsed = 0.;
    for end in [2000, 200_000, 1_000_000] {
        let timer = Instant::now();
        for lo in (start..end).step_by(2000) {
            let tx = db.transaction()?;
            for i in lo..lo + 2000 {
                let b = bet(i, if i % 10 == 0 { 1 } else { 2 + i % 10000 });
                cache::place(&tx, &b)?;
                cache::change(
                    &tx,
                    &b.point,
                    &Change::new(b.height + 1, &hash(i + end + 1000), "included"),
                )?;
            }
            cache::checkpoint(&tx, &tip((lo + 2000) / 10 + 11))?;
            tx.commit()?;
        }
        elapsed += timer.elapsed().as_secs_f64();
        db.execute_batch("PRAGMA wal_checkpoint(TRUNCATE);")?;
        let size = std::fs::metadata(&file)?.len();
        let at = cache::latest(&db)?.unwrap();
        let deep = cache::cursor(&at, Scope::Player(&player), bet(220, 1).height, 221);
        for (name, cur) in [("first", None), ("deep", Some(deep.as_str()))] {
            let mut t = vec![];
            for _ in 0..201 {
                let a = Instant::now();
                let page = cache::bets(&db, Scope::Player(&player), cur, 20)?;
                let raw = serde_json::to_vec(&page)?;
                ensure!(page["items"].as_array().unwrap().len() == 20 && !raw.is_empty());
                t.push(a.elapsed().as_micros());
            }
            t.sort_unstable();
            println!("rows={end} user={} MiB={:.2} insert_s={elapsed:.3} page={name} p50_us={} p95_us={}",end/10,size as f64/1048576.,t[100],t[190]);
        }
        start = end;
    }
    Ok(())
}
