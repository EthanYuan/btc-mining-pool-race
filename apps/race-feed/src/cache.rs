use super::{ensure, json, Result, Value};
use crate::model::{digest, Bet, Change};
use anyhow::{bail, Context};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Anchor {
    pub height: u64,
    pub hash: String,
    pub time_ms: u64,
    pub median_ms: u64,
}
pub fn open(file: &str) -> Result<Connection> {
    let db = Connection::open(file)?;
    let v: i32 = db.query_row("PRAGMA user_version", [], |r| r.get(0))?;
    ensure!(matches!(v, 0 | 1), "unsupported cache version {v}");
    if v == 0 {
        let n: u64 = db.query_row(
            "SELECT count(*) FROM sqlite_master WHERE type='table'",
            [],
            |r| r.get(0),
        )?;
        ensure!(n == 0, "unrelated database");
    } else {
        db.prepare("SELECT fingerprint FROM identity")?;
    }
    db.execute_batch("PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; BEGIN IMMEDIATE;")?;
    db.execute_batch(include_str!("../schema.sql"))?;
    backfill(&db)?;
    db.execute_batch("COMMIT;")?;
    Ok(db)
}
pub fn bind(db: &Connection, fingerprint: &str) -> Result<()> {
    db.execute("INSERT OR IGNORE INTO identity VALUES (1,?)", [fingerprint])?;
    let saved: String = db.query_row("SELECT fingerprint FROM identity", [], |r| r.get(0))?;
    ensure!(
        saved == fingerprint,
        "different deployment or network, use a separate cache"
    );
    Ok(())
}
fn anchor(r: &rusqlite::Row<'_>) -> rusqlite::Result<Anchor> {
    Ok(Anchor {
        height: r.get(0)?,
        hash: r.get(1)?,
        time_ms: r.get(2)?,
        median_ms: r.get(3)?,
    })
}
pub fn latest(db: &Connection) -> Result<Option<Anchor>> {
    Ok(db
        .query_row(
            "SELECT * FROM checkpoints ORDER BY height DESC LIMIT 1",
            [],
            anchor,
        )
        .optional()?)
}
pub fn checkpoint(db: &Connection, a: &Anchor) -> Result<()> {
    // The RPC scan walks an entire pool before starting the next. Assign unplanned
    // event numbers only after all pools have contributed to this checkpoint.
    let mut openings = db.prepare_cached(
        "SELECT p.pool,p.period,p.height,COALESCE(json_extract(v.body,'$.openingRef'),v.point)
         FROM periods p JOIN versions v ON v.id=(
             SELECT id FROM versions WHERE pool=p.pool AND period=p.period
             ORDER BY height,id LIMIT 1)
         WHERE p.height>COALESCE((SELECT MAX(height) FROM checkpoints),-1) AND p.height<=?
         ORDER BY p.height,p.pool,length(p.period),p.period",
    )?;
    let mut rows = openings.query([a.height])?;
    while let Some(row) = rows.next()? {
        register(
            db,
            &row.get::<_, String>(0)?,
            &row.get::<_, String>(1)?,
            row.get(2)?,
            &row.get::<_, String>(3)?,
        )?;
    }

    db.execute(
        "INSERT INTO checkpoints VALUES (?,?,?,?)",
        params![a.height, a.hash, a.time_ms, a.median_ms],
    )?;
    Ok(())
}
pub fn rewind(db: &Connection, keep: Option<u64>) -> Result<()> {
    let h = keep.map(i64::try_from).transpose()?.unwrap_or(-1);
    db.execute("UPDATE schedule SET status='retracted' WHERE event IN (SELECT event FROM opening_log WHERE height>? AND retracted=0)",[h])?;
    db.execute(
        "UPDATE opening_log SET retracted=1 WHERE height>? AND retracted=0",
        [h],
    )?;
    for t in ["changes", "bets", "versions", "periods", "checkpoints"] {
        db.execute(&format!("DELETE FROM {t} WHERE height>?"), [h])?;
    }
    Ok(())
}
pub fn place(db: &Connection, b: &Bet) -> Result<()> {
    db.prepare_cached("INSERT INTO bets(point,pool,period,height,time_ms,lock_hash,payout,choice,stake,refund_after) VALUES (?,?,?,?,?,?,?,?,?,?)")?
        .execute(params![b.point,b.pool,b.period,b.height,b.time_ms,b.lock_hash,b.payout,b.choice,b.stake.to_string(),b.refund_after])?;
    Ok(())
}
pub fn change(db: &Connection, point: &str, c: &Change<'_>) -> Result<()> {
    let n=db.prepare_cached("INSERT INTO changes(bet_id,height,tx,state,output,paid) SELECT id,?,?,?,?,? FROM bets WHERE point=?")?
        .execute(params![c.height,c.tx,c.state,c.output,c.paid.map(|s|s.to_string()),point])?;
    ensure!(n == 1, "missing bet input");
    Ok(())
}
#[derive(Clone, Copy)]
pub enum Scope<'a> {
    Player(&'a str),
    Period(&'a str, &'a str),
    Rounds,
}
impl Scope<'_> {
    fn token(self) -> String {
        match self {
            Self::Player(p) => digest(format!("player/{p}")),
            Self::Period(p, n) => digest(format!("period/{p}/{n}")),
            Self::Rounds => digest("rounds"),
        }
    }
}
pub fn cursor(at: &Anchor, scope: Scope<'_>, height: u64, id: i64) -> String {
    format!(
        "{}.{}.{}.{}.{}",
        at.height,
        at.hash,
        scope.token(),
        height,
        id
    )
}
fn page(
    db: &Connection,
    scope: Scope<'_>,
    cur: Option<&str>,
    limit: usize,
) -> Result<(Anchor, u64, i64)> {
    ensure!((1..=100).contains(&limit), "limit must be 1..100");
    let Some(c) = cur else {
        let at = latest(db)?.context("not synchronized")?;
        return Ok((at, i64::MAX as u64, i64::MAX));
    };
    let parts = c.split('.').collect::<Vec<_>>();
    let [h, hash, token, from, id] = parts.as_slice() else {
        bail!("bad cursor")
    };
    ensure!(*token == scope.token(), "cursor scope changed");
    let a = db
        .query_row(
            "SELECT * FROM checkpoints WHERE height=? AND hash=?",
            params![h.parse::<i64>()?, hash],
            anchor,
        )
        .optional()?
        .context("cursor expired")?;
    Ok((a, from.parse()?, id.parse()?))
}
pub fn round_at(db: &Connection, pool: &str, period: &str, h: u64) -> Result<Option<Value>> {
    let raw:Option<String>=db.prepare_cached("SELECT body FROM versions WHERE pool=? AND period=? AND height<=? ORDER BY height DESC,id DESC LIMIT 1")?
        .query_row(params![pool,period,h],|r|r.get(0)).optional()?;
    Ok(raw.map(|s| serde_json::from_str(&s)).transpose()?)
}
pub fn bets(db: &Connection, scope: Scope<'_>, cur: Option<&str>, limit: usize) -> Result<Value> {
    let (at, height, id) = page(db, scope, cur, limit)?;
    let (predicate, a, b) = match scope {
        Scope::Player(p) => ("b.lock_hash=?1 AND ?2 IS NULL", p, None),
        Scope::Period(p, n) => ("b.pool=?1 AND b.period=?2", p, Some(n)),
        Scope::Rounds => bail!("bets require a scope"),
    };
    let sql=format!("SELECT b.id,b.height,b.point,b.pool,b.period,b.time_ms,b.lock_hash,b.payout,b.choice,b.stake,b.refund_after,c.state,c.tx,c.output,c.paid,c.height
        FROM bets b LEFT JOIN changes c ON c.id=(SELECT id FROM changes WHERE bet_id=b.id AND height<=?3 ORDER BY height DESC,id DESC LIMIT 1)
        WHERE {predicate} AND (b.height,b.id)<(?4,?5)
        ORDER BY b.height DESC,b.id DESC LIMIT ?6");
    let mut q = db.prepare_cached(&sql)?;
    let mut rows = q.query(params![
        a,
        b,
        at.height,
        height.min(at.height),
        id,
        limit + 1
    ])?;
    let mut items = Vec::new();
    let mut last = None;
    let mut more = false;
    let mut round_cache = std::collections::HashMap::new();
    while let Some(r) = rows.next()? {
        if items.len() == limit {
            more = true;
            break;
        }
        let h: u64 = r.get(1)?;
        last = Some((h, r.get::<_, i64>(0)?));
        let pool = r.get::<_, String>(3)?;
        let period = r.get::<_, String>(4)?;
        let time = r.get::<_, u64>(5)?;
        let stake = r.get::<_, String>(9)?;
        let choice = r.get::<_, u8>(8)?;
        let refund = r.get::<_, u64>(10)?;
        let mut state = r
            .get::<_, Option<String>>(11)?
            .unwrap_or_else(|| "locked".into());
        let mut reason = None;
        if state == "locked" {
            let k = (pool.clone(), period.clone());
            let round = match round_cache.entry(k) {
                std::collections::hash_map::Entry::Occupied(e) => e.into_mut(),
                std::collections::hash_map::Entry::Vacant(e) => {
                    e.insert(round_at(db, &pool, &period, at.height)?)
                }
            };
            if let Some(round) = round {
                let cfg = &round["terms"];
                reason = if h
                    <= round["openingHeight"]
                        .as_u64()
                        .context("missing opening height")?
                {
                    Some("early")
                } else if time
                    > cfg["betDeadline"]
                        .as_u64()
                        .context("missing cutoff")?
                        .saturating_mul(1000)
                {
                    Some("late")
                } else if choice as u64 >= cfg["poolCount"].as_u64().context("missing options")?
                    || stake.parse::<u64>()?
                        < cfg["minStake"]
                            .as_str()
                            .context("missing minimum")?
                            .parse()?
                    || refund < cfg["sealDeadline"].as_u64().context("missing expiry")?
                {
                    Some("terms")
                } else if round["phase"] != "open" {
                    Some("uncollected")
                } else {
                    None
                };
                state = if reason.is_some() {
                    "excluded"
                } else {
                    "queued"
                }
                .into();
            }
            if refund <= at.median_ms / 1000 {
                state = "returnable".into();
            }
        }
        items.push(json!({"outpoint":r.get::<_,String>(2)?,"pool":pool,"period":period,"born":h,"timeMs":time,
            "lockHash":r.get::<_,String>(6)?,"payoutLock":r.get::<_,String>(7)?,"choice":choice,"stake":stake,
            "refundAfter":refund,"state":state,"reason":reason,"transaction":r.get::<_,Option<String>>(12)?,
            "outputIndex":r.get::<_,Option<u32>>(13)?,"paid":r.get::<_,Option<String>>(14)?,"changedAtHeight":r.get::<_,Option<u64>>(15)?}));
    }
    let next = last
        .filter(|_| more)
        .map(|(h, id)| cursor(&at, scope, h, id));
    Ok(json!({"at":at,"items":items,"nextCursor":next}))
}

pub fn current(db: &Connection, pool: &str) -> Result<Option<Value>> {
    let raw: Option<String> = db
        .prepare_cached(
            "SELECT body FROM versions WHERE pool=? ORDER BY height DESC,id DESC LIMIT 1",
        )?
        .query_row([pool], |r| r.get(0))
        .optional()?;
    Ok(raw.map(|s| serde_json::from_str(&s)).transpose()?)
}
pub fn version(db: &Connection, round: &Value, height: u64, opening: bool) -> Result<()> {
    let pool = round["pool"].as_str().context("pool")?;
    let period = round["period"].as_str().context("period")?;
    if opening {
        db.execute(
            "INSERT INTO periods(pool,period,height) VALUES(?,?,?)",
            params![pool, period, height],
        )?;
    }
    // Intermediate states in the same unpublished batch cannot be cursor targets.
    db.execute("DELETE FROM versions WHERE pool=? AND period=? AND height>COALESCE((SELECT MAX(height) FROM checkpoints),-1)",params![pool,period])?;
    db.execute(
        "INSERT INTO versions(pool,period,height,point,body) VALUES(?,?,?,?,?)",
        params![
            pool,
            period,
            height,
            round["roundRef"].as_str().context("point")?,
            serde_json::to_string(round)?
        ],
    )?;
    Ok(())
}
pub fn find(db: &Connection, point: &str) -> Result<(Bet, Option<String>)> {
    let mut q = db.prepare_cached(
        "SELECT pool,period,height,time_ms,lock_hash,payout,choice,stake,refund_after,
        (SELECT state FROM changes WHERE bet_id=bets.id ORDER BY height DESC,id DESC LIMIT 1)
        FROM bets WHERE point=?",
    )?;
    let mut rows = q.query([point])?;
    let r = rows.next()?.context("missing Bet history")?;
    Ok((
        Bet {
            point: point.into(),
            pool: r.get(0)?,
            period: r.get(1)?,
            height: r.get(2)?,
            time_ms: r.get(3)?,
            lock_hash: r.get(4)?,
            payout: r.get(5)?,
            choice: r.get(6)?,
            stake: r.get::<_, String>(7)?.parse()?,
            refund_after: r.get(8)?,
        },
        r.get(9)?,
    ))
}
pub fn rounds(
    db: &Connection,
    cur: Option<&str>,
    limit: usize,
    confirmations: u64,
) -> Result<Value> {
    let scope = Scope::Rounds;
    let (at, height, id) = page(db, scope, cur, limit)?;
    let mut q=db.prepare_cached("SELECT pool,period,height,id FROM periods WHERE (height,id)<(?,?) ORDER BY height DESC,id DESC LIMIT ?")?;
    let mut rows = q.query(params![height.min(at.height), id, limit + 1])?;
    let mut items = vec![];
    let mut next = None;
    let mut more = false;
    while let Some(r) = rows.next()? {
        if items.len() == limit {
            more = true;
            break;
        }
        let pool: String = r.get(0)?;
        let period: String = r.get(1)?;
        let h: u64 = r.get(2)?;
        let mut item = round_at(db, &pool, &period, at.height)?.context("missing period")?;
        item["event"] = json!(event(db, &pool, &period)?);
        summarize(&mut item, &at, confirmations)?;
        items.push(item);
        next = Some(cursor(&at, scope, h, r.get(3)?));
    }
    if !more {
        next = None;
    }
    Ok(json!({"at":at,"items":items,"nextCursor":next}))
}

fn summarize(item: &mut Value, at: &Anchor, confirmations: u64) -> Result<()> {
    let h = item["openingHeight"].as_u64().context("missing opening")?;
    let depth = at.height.checked_sub(h).context("future opening")? + 1;
    item["openingConfirmations"] = json!(depth);
    item["openingConfirmed"] = json!(depth >= confirmations);
    item.as_object_mut().context("round")?.remove("roster");
    Ok(())
}
pub fn lobby(db: &Connection, pools: &[String], confirmations: u64) -> Result<Value> {
    let at = latest(db)?.context("not synchronized")?;
    let mut active = vec![];
    for pool in pools {
        if let Some(mut v) = current(db, pool)? {
            if matches!(
                v["phase"].as_str(),
                Some("open" | "sealed" | "refundPending")
            ) {
                v["event"] = json!(event(db, pool, v["period"].as_str().context("period")?)?);
                summarize(&mut v, &at, confirmations)?;
                active.push(v);
            }
        }
    }
    Ok(Value::Array(active))
}
// Callers hold the same write transaction as the canonical index update.
pub fn backfill(db: &Connection) -> Result<()> {
    db.execute_batch(
        "INSERT OR IGNORE INTO schedule(pool,period,status)
            SELECT pool,period,'observed' FROM periods ORDER BY height,pool,length(period),period;
         INSERT OR IGNORE INTO opening_log(event,height,opening)
            SELECT s.event,p.height,COALESCE(json_extract(v.body,'$.openingRef'),v.point)
            FROM periods p JOIN schedule s USING(pool,period)
            JOIN versions v ON v.id=(SELECT id FROM versions WHERE pool=p.pool AND period=p.period ORDER BY height,id LIMIT 1)
            WHERE NOT EXISTS(SELECT 1 FROM opening_log WHERE event=s.event AND retracted=0);"
    )?;
    Ok(())
}
pub fn event(db: &Connection, pool: &str, period: &str) -> Result<u64> {
    Ok(db
        .prepare_cached("SELECT event FROM schedule WHERE pool=? AND period=?")?
        .query_row(params![pool, period], |r| r.get(0))?)
}
pub fn plan(db: &Connection, pool: &str, period: &str, opens: u64, height: u32) -> Result<u64> {
    ensure!(
        opens > 0 && opens <= 8_640_000_000_000 && height > 0,
        "invalid announcement"
    );
    // One atomic statement covers concurrent reservations and exact retries.
    db.query_row(
        "INSERT INTO schedule(pool,period,opens,target,status) VALUES (?,?,?,?,'planned')
        ON CONFLICT(pool,period) DO UPDATE SET opens=excluded.opens
        WHERE opens=excluded.opens AND target=excluded.target RETURNING event",
        params![pool, period, opens, height],
        |r| r.get(0),
    )
    .context("period already registered with different terms")
}
pub fn cancel(db: &Connection, pool: &str, period: &str) -> Result<()> {
    ensure!(db.execute("UPDATE schedule SET status='cancelled' WHERE pool=? AND period=? AND status IN ('planned','cancelled')",params![pool,period])?==1,"no pending announcement");
    Ok(())
}
pub fn plans(db: &Connection) -> Result<Value> {
    let mut q=db.prepare_cached("SELECT event,pool,period,opens,target FROM schedule WHERE status='planned' ORDER BY opens,event")?;
    let mut rows = q.query([])?;
    let mut plans = vec![];
    while let Some(r) = rows.next()? {
        plans.push(json!({"event":r.get::<_,u64>(0)?,"pool":r.get::<_,String>(1)?,"period":r.get::<_,String>(2)?,"opens":r.get::<_,u64>(3)?,"height":r.get::<_,u32>(4)?}));
    }
    Ok(Value::Array(plans))
}
fn register(db: &Connection, pool: &str, period: &str, height: u64, opening: &str) -> Result<()> {
    db.execute(
        "INSERT INTO schedule(pool,period,status) VALUES(?,?,'observed')
       ON CONFLICT(pool,period) DO UPDATE SET status='observed'",
        params![pool, period],
    )?;
    db.execute(
        "INSERT INTO opening_log(event,height,opening) VALUES(?,?,?)
       ON CONFLICT(event,opening) DO UPDATE SET height=excluded.height,retracted=0",
        params![event(db, pool, period)?, height, opening],
    )?;
    Ok(())
}
