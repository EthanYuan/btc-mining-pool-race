//! Rebuild each sealed roster by outpoint before comparing *height buckets*.
//! Equal-height winners cannot be inferred from lexical tx hash order.
use crate::{wire::*, Result};
use serde_json::{json, Value};
use std::collections::{BTreeMap, BTreeSet};

struct Period {
    rules: Round,
    opened: u64,
    open_tx: String,
    seal: Option<String>,
    sealed_ms: Option<u64>,
    transactions: Vec<String>,
    closed: bool,
    roster: Vec<String>,
}
fn qualifies(b: &Bet, p: &Period) -> bool {
    b.period == p.rules.period
        && b.entry.born > p.opened
        && b.ms <= p.rules.close_ms
        && b.entry.choice < p.rules.choices
        && b.entry.stake >= p.rules.min
        && b.refund >= p.rules.seal
}
fn point(v: &Value) -> Result<String> {
    Ok(format!("{}:{}", id(&v["tx_hash"])?, num(&v["index"])?))
}
fn u(v: &Value) -> Result<u64> {
    v.as_u64().ok_or_else(|| "expected unsigned number".into())
}
fn percentage(m: u64, n: u64) -> Value {
    if n == 0 {
        Value::Null
    } else {
        json!(m as f64 * 100.0 / n as f64)
    }
}
fn replay(s: &Value) -> Result<Vec<Value>> {
    let ty = &s["type_script"];
    let pool = id(&ty["args"])?;
    let script_hash = hash(&script(ty)?);
    let mut proxy = ty.clone();
    proxy["args"] = json!(script_hash);
    let mut bets = BTreeMap::<String, Bet>::new();
    let mut spent = BTreeSet::new();
    let mut seen = BTreeSet::new();
    let mut history = BTreeMap::<u64, Period>::new();
    let mut live = None::<(String, u64, u8)>;
    let mut previous = None;
    let mut heights = BTreeMap::new();
    for event in array(&s["events"])? {
        let h = u(&event["height"])?;
        let ms = u(&event["time_ms"])?;
        let index = u(&event["index"])?;
        let block = id(&event["block_hash"])?;
        if h > u(&s["height"])?
            || previous.is_some_and(|a| a >= (h, index))
            || heights
                .insert(h, (block.clone(), ms))
                .is_some_and(|old| old != (block, ms))
        {
            return Err("unordered, unconfirmed or conflicting block evidence".into());
        }
        previous = Some((h, index));
        let tx = &event["tx"];
        let hash = id(&tx["hash"])?;
        if !seen.insert(hash.clone()) {
            return Err("duplicate transaction".into());
        }
        let mut consumed = vec![];
        let mut old = None;
        for input in array(&tx["inputs"])? {
            let op = point(&input["previous_output"])?;
            if live.as_ref().is_some_and(|v| v.0 == op) {
                old = live.take();
            }
            if bets.contains_key(&op) {
                if !spent.insert(op.clone()) {
                    return Err("Bet spent twice".into());
                }
                consumed.push(op);
            }
        }
        let outputs = array(&tx["outputs"])?;
        let data = array(&tx["outputs_data"])?;
        if outputs.len() != data.len() {
            return Err("missing output data".into());
        }
        let mut state = None;
        let mut added = 0;
        for (i, o) in outputs.iter().enumerate() {
            if &o["type"] != ty {
                continue;
            }
            if o["lock"] != proxy {
                return Err("invalid Race proxy".into());
            }
            let op = format!("{hash}:{i}");
            let b = bytes(&data[i])?;
            let (&tag, body) = b.split_first().ok_or("empty tagged cell")?;
            match tag {
                1 if state.is_none() => state = Some((op, round(body)?)),
                2 => {
                    bets.insert(op.clone(), bet(body, op, h, ms, num(&o["capacity"])?)?);
                    added += 1;
                }
                _ => return Err("unsupported or duplicate Race state".into()),
            }
        }
        if let Some((op, r)) = state {
            if added != 0 || live.is_some() {
                return Err("overlapping round outputs or missing input history".into());
            }
            let n = r.period;
            if let Some((_, prev, phase)) = old {
                if !((prev == n
                    && matches!(
                        (phase, r.phase),
                        (0, 0 | 1 | 3) | (1, 2 | 3) | (2, 3) | (3, 3)
                    ))
                    || (prev.checked_add(1) == Some(n) && phase == 3 && r.phase == 0))
                {
                    return Err("round transition gap".into());
                }
            } else if !history.is_empty() || n != 1 || r.phase != 0 {
                return Err("history must start at Open #1".into());
            }
            if !history.contains_key(&n) {
                if !r.entries.is_empty() || !consumed.is_empty() {
                    return Err("opening roster is not empty".into());
                }
                if let Some(first) = history.values().next() {
                    if first.rules.operator != r.operator {
                        return Err("pool operator changed".into());
                    }
                }
                history.insert(
                    n,
                    Period {
                        rules: r.clone(),
                        opened: h,
                        open_tx: hash.clone(),
                        seal: None,
                        sealed_ms: None,
                        transactions: vec![],
                        closed: false,
                        roster: vec![],
                    },
                );
            }
            let p = history.get_mut(&n).ok_or("unknown period")?;
            p.transactions.push(hash.clone());
            if p.rules.config != r.config {
                return Err("config changed within a period".into());
            }
            if r.phase != 0 && !consumed.is_empty() {
                return Err("only an Open collection can consume Bets with a state".into());
            }
            if r.phase == 3 {
                if !r.entries.is_empty() || (p.seal.is_none() && !p.roster.is_empty()) {
                    return Err("invalid Ready roster or missing seal".into());
                }
                p.closed = true;
            } else {
                let same =
                    |names: &[String]| names.iter().map(|key| &bets[key].entry).eq(&r.entries);
                if !consumed.is_empty() || !same(&p.roster) {
                    if p.seal.is_some()
                        || r.phase != 0
                        || consumed.is_empty()
                        || consumed.iter().any(|x| !qualifies(&bets[x], p))
                    {
                        return Err("cannot reconcile the roster with eligible Bet inputs".into());
                    }
                    p.roster.extend(consumed.iter().cloned());
                    p.roster.sort_by_key(|x| bets[x].entry.born);
                    p.roster.truncate(r.cap);
                    if !same(&p.roster) || consumed.iter().any(|key| !p.roster.contains(key)) {
                        return Err("roster history incomplete".into());
                    }
                }
                if r.phase == 1 && p.seal.is_none() {
                    if p.roster.is_empty() {
                        return Err("empty sealed roster".into());
                    }
                    p.sealed_ms = Some(ms);
                    p.seal = Some(hash.clone());
                }
            }
            live = Some((op, n, r.phase));
        } else if let Some((_, n, phase)) = old {
            let p = history.get_mut(&n).ok_or("missing opening")?;
            if !consumed.is_empty()
                || !matches!(phase, 0 | 3)
                || (!p.roster.is_empty() && p.seal.is_none())
            {
                return Err("missing round state".into());
            }
            p.transactions.push(hash.clone());
            p.closed = true;
        } else if !consumed.is_empty() && added == 0 {
            // A refund shared across periods is charged once, to the earliest period.
            let n = consumed.iter().map(|k| bets[k].period).min().unwrap();
            if let Some(p) = history.get_mut(&n) {
                p.transactions.push(hash.clone());
            }
        } else if added == 0 && consumed.is_empty() {
            return Err("unrelated transaction or incomplete input history".into());
        }
    }
    if history.is_empty() && !bets.is_empty() {
        return Err("missing opening history for the supplied pool".into());
    }
    let mut groups = BTreeMap::<u64, Vec<&Bet>>::new();
    for b in bets.values() {
        groups.entry(b.period).or_default().push(b);
    }
    let median = u(&s["median_ms"])?;
    history
        .into_iter()
        .map(|(n, p)| score(p, groups.remove(&n).unwrap_or_default(), &pool, median))
        .collect()
}

pub(crate) fn band(ms: u64) -> usize {
    match ms {
        600_000.. => 0,
        300_000.. => 1,
        60_000.. => 2,
        _ => 3,
    }
}
fn distribution(counts: [(u64, u64); 4]) -> Value {
    Value::Array(counts.into_iter().zip([600,300,60,0]).map(|((m,n),sec)|json!({"min_seconds":sec,"expected":n,"missed":m,"rate_percent":percentage(m,n)})).collect())
}
fn score(p: Period, bets: Vec<&Bet>, pool: &str, median: u64) -> Result<Value> {
    let sealed = p.seal.is_some();
    let status = if sealed {
        "sealed"
    } else if p.closed || median >= p.rules.result_ms {
        "unsealed"
    } else {
        "pending"
    };
    let included = p.roster.iter().collect::<BTreeSet<_>>();
    let mut at = BTreeMap::<u64, Vec<&Bet>>::new();
    let mut evidence = vec![];
    let mut lead = [(0, 0); 4];
    let mut late = 0;
    let mut invalid = 0;
    let item = |b: &Bet, kind: &str| json!({"time_ms":b.ms,"outpoint":b.point,"height":b.entry.born,"stake_shannons":b.entry.stake.to_string(),"choice":b.entry.choice,"status":kind});
    for b in bets {
        if qualifies(b, &p) {
            at.entry(b.entry.born).or_default().push(b)
        } else if b.ms > p.rules.close_ms {
            late += 1;
            evidence.push(item(b, "late"));
        } else {
            invalid += 1;
            evidence.push(item(b, "ineligible"));
        }
    }
    let eligible = at.values().map(Vec::len).sum::<usize>();
    let expected = eligible.min(p.rules.cap);
    let (mut left, mut missed, mut ties, mut excess, mut low, mut high) =
        (p.rules.cap, 0usize, 0usize, 0usize, 0u128, 0u128);
    for group in at.values() {
        let bucket = band(p.rules.close_ms - group[0].ms);
        let quota = left.min(group.len());
        left -= quota;
        let mut out = vec![];
        for b in group {
            if included.contains(&b.point) {
                evidence.push(item(b, if sealed { "included" } else { "collected" }));
            } else {
                out.push(*b);
            }
        }
        let deficit = quota.saturating_sub(group.len() - out.len());
        if sealed {
            lead[bucket].0 += deficit as u64;
            lead[bucket].1 += quota as u64;
            missed += deficit;
            out.sort_by_key(|b| b.entry.stake);
            low += out
                .iter()
                .take(deficit)
                .map(|b| b.entry.stake as u128)
                .sum::<u128>();
            high += out
                .iter()
                .rev()
                .take(deficit)
                .map(|b| b.entry.stake as u128)
                .sum::<u128>();
            if quota == 0 {
                excess += out.len()
            } else {
                ties += out.len() - deficit;
            }
        }
        let label = if !sealed {
            "not_sealed"
        } else if quota == 0 {
            "excess"
        } else if deficit == out.len() {
            "missed"
        } else if deficit == 0 {
            "tie"
        } else {
            "ambiguous"
        };
        for b in out {
            evidence.push(item(b, label));
        }
    }
    let measured = |v: Value| if sealed { v } else { Value::Null };
    Ok(
        json!({"transactions":p.transactions,"cutoff_ms":p.rules.close_ms,"scheduled_ms":p.rules.seal.checked_mul(1000).ok_or("seal overflow")?,"sealed_ms":p.sealed_ms,"lead":measured(distribution(lead)),"pool":pool,"operator":p.rules.operator,"period":p.rules.period,"target":p.rules.target,"open_tx":p.open_tx,"seal_tx":p.seal,"status":status,"eligible":eligible,"collected":included.len(),"expected":expected,"missed":measured(json!(missed)),"rate_percent":measured(percentage(missed as u64,expected as u64)),"missed_min_shannons":measured(json!(low.to_string())),"missed_max_shannons":measured(json!(high.to_string())),"late":late,"ineligible":invalid,"tie_excess":measured(json!(ties)),"other_excess":measured(json!(excess)),"evidence":evidence}),
    )
}

pub fn summarize(s: &Value) -> Result<Value> {
    let pools = if s["pools"].is_array() {
        array(&s["pools"])?.iter().collect::<Vec<_>>()
    } else {
        vec![s]
    };
    let mut periods = vec![];
    let mut unique = BTreeSet::new();
    let mut operator = None;
    for p in pools {
        let mut payload = p.clone();
        for k in ["height", "median_ms"] {
            payload[k] = s[k].clone();
        }
        if !unique.insert(hash(&script(&p["type_script"])?)) {
            return Err("duplicate pool".into());
        }
        let mut list = replay(&payload)?;
        for row in &mut list {
            let i = unique.len() - 1;
            if i < 26 {
                row["pool_label"] = json!(((b'A' + i as u8) as char).to_string());
            }
        }
        for row in &list {
            if operator
                .replace(row["operator"].clone())
                .is_some_and(|op| op != row["operator"])
            {
                return Err("different operators require separate reports".into());
            }
        }
        periods.extend(list);
    }
    let count = |s: &str| periods.iter().filter(|p| p["status"] == s).count();
    let total = |field: &str| {
        periods
            .iter()
            .filter(|p| p["status"] == "sealed")
            .filter_map(|p| p[field].as_u64())
            .sum::<u64>()
    };
    let m = total("missed");
    let n = total("expected");
    let amount = |field: &str| {
        periods
            .iter()
            .filter(|p| p["status"] == "sealed")
            .map(|p| text(&p[field])?.parse::<u128>().map_err(Into::into))
            .sum::<Result<u128>>()
    };
    let mut lead = [(0, 0); 4];
    for p in periods.iter().filter(|p| p["status"] == "sealed") {
        for ((m, n), v) in lead.iter_mut().zip(array(&p["lead"])?) {
            *m += u(&v["missed"])?;
            *n += u(&v["expected"])?;
        }
    }
    let summary = json!({"lead":distribution(lead),"missed":m,"expected":n,"rate_percent":percentage(m,n),"sealed":count("sealed"),"unsealed":count("unsealed"),"pending":count("pending"),"late":total("late"),"tie_excess":total("tie_excess"),"missed_min_shannons":amount("missed_min_shannons")?.to_string(),"missed_max_shannons":amount("missed_max_shannons")?.to_string()});
    Ok(
        json!({"median_ms":s["median_ms"],"schema":1,"sample":s["sample"]==true,"operator":operator,"pools":unique,"genesis":id(&s["genesis"])?,"height":u(&s["height"])?,"block_hash":id(&s["block_hash"])?,"confirmations":u(&s["confirmations"])?,"summary":summary,"periods":periods}),
    )
}
