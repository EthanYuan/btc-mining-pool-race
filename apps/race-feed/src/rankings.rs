//! Aggregate only settled periods at the reader's CKB checkpoint.
use crate::cache;
use anyhow::{ensure, Context, Result};
use rusqlite::Connection;
use serde_json::{json, Value};
use std::collections::{BTreeMap, BTreeSet};

#[derive(Default)]
struct Score {
    name: String,
    scripts: Vec<String>,
    hits: u64,
    total: u64,
    rounds: u64,
    wins: u64,
    paid: u128,
}

pub fn standings(db: &Connection, confirmations: u64, days: u64) -> Result<Value> {
    let at = cache::latest(db)?.context("no checkpoint")?;
    let cutoff = at.height.saturating_add(1).saturating_sub(confirmations);
    let since = if days == 0 {
        0
    } else {
        (at.time_ms / 1000).saturating_sub(days * 86400)
    };
    let mut groups = BTreeMap::<String, Score>::new();
    let mut players = BTreeMap::<String, Score>::new();
    // Read one version per period, even if a settled pool has since closed.
    let mut versions = db.prepare(
        "SELECT body FROM versions v JOIN periods p ON v.id=(
          SELECT id FROM versions WHERE pool=p.pool AND period=p.period AND height<=?1
          ORDER BY height DESC,id DESC LIMIT 1)
         ORDER BY p.height,p.id",
    )?;
    let mut tickets = db.prepare(
        "SELECT b.lock_hash,c.state,c.paid FROM bets b JOIN changes c ON c.bet_id=b.id
         WHERE b.pool=?1 AND b.period=?2 AND c.tx=?3 AND c.height<=?4
         AND c.state IN ('won','lost','rolled')",
    )?;
    let mut periods = 0;
    let mut rows = versions.query([cutoff])?;
    while let Some(row) = rows.next()? {
        let r: Value = serde_json::from_str(row.get_ref(0)?.as_str()?)?;
        if !matches!(r["outcome"].as_str(), Some("prize" | "carry"))
            || r["opens"].as_u64().context("opening time")? < since
        {
            continue;
        }
        let field = r["groups"].as_array().context("field")?;
        let winner = r["settledChoice"].as_u64().context("settled choice")? as usize;
        ensure!(winner < field.len(), "bad settled choice");
        periods += 1;
        for (i, g) in field.iter().enumerate() {
            let s = groups
                .entry(g["id"].as_str().context("group id")?.to_owned())
                .or_default();
            s.name = g["name"].as_str().context("group name")?.to_owned();
            s.scripts = g["members"]
                .as_array()
                .context("members")?
                .iter()
                .map(|m| {
                    m["script"]
                        .as_str()
                        .map(str::to_owned)
                        .context("member script")
                })
                .collect::<Result<_>>()?;
            s.total += 1;
            s.hits += u64::from(winner == i);
        }
        let mut entered = BTreeSet::new();
        let mut won = BTreeSet::new();
        let mut bets = tickets.query(rusqlite::params![
            r["pool"].as_str(),
            r["period"].as_str(),
            r["settlement"].as_str(),
            cutoff
        ])?;
        while let Some(b) = bets.next()? {
            let lock = b.get::<_, String>(0)?;
            let s = players.entry(lock.clone()).or_default();
            s.total += 1;
            s.rounds += u64::from(entered.insert(lock.clone()));
            if b.get_ref(1)?.as_str()? == "won" {
                s.hits += 1;
                s.wins += u64::from(won.insert(lock));
                s.paid += u128::from(b.get_ref(2)?.as_str()?.parse::<u64>()?);
            }
        }
    }
    let groups = groups
        .into_iter()
        .map(|(id, s)| json!({"id":id,"name":s.name,"scripts":s.scripts,"hits":s.hits,"total":s.total}))
        .collect::<Vec<_>>();
    let players = players
        .into_iter()
        .map(|(id, s)| {
            json!({"id":id,"hits":s.hits,"total":s.total,
               "wins":s.wins,"rounds":s.rounds,"paid":s.paid.to_string()})
        })
        .collect::<Vec<_>>();
    Ok(json!({"at":at,"days":days,"periods":periods,"groups":groups,"players":players}))
}
