//! Decode the contract's actual Molecule schema and replay typed inputs in chain order.
use super::{ensure, json, Result, Value};
use crate::{
    cache,
    chain::{array, id, num, txt, Network},
    model::{digest, hex0, Bet, Change},
};
use anyhow::{bail, Context};
use ckb_gen_types::{
    packed::{Script, WitnessArgs},
    prelude::*,
};
use molecule::prelude::{Builder, Entity};
use race_judge::{packed, PoolMap};
use rusqlite::Connection;
use std::collections::{BTreeSet, HashMap, VecDeque};
mod blockchain {
    pub use ckb_gen_types::packed::*;
}
#[allow(dead_code, clippy::all)]
mod wire {
    include!(concat!(env!("OUT_DIR"), "/race.rs"));
}

fn bytes(value: &Value) -> Result<Vec<u8>> {
    Ok(hex::decode(
        txt(value)?
            .strip_prefix("0x")
            .context("missing hex prefix")?,
    )?)
}
pub fn script(s: &Value) -> Result<Vec<u8>> {
    id(&s["code_hash"])?;
    let kind = match txt(&s["hash_type"])? {
        "data" => 0u8,
        "type" => 1,
        "data1" => 2,
        "data2" => 4,
        _ => bail!("unknown script hash type"),
    };
    Ok(Script::new_builder()
        .code_hash(ckb_gen_types::packed::Byte32::from_slice(&bytes(
            &s["code_hash"],
        )?)?)
        .hash_type(kind)
        .args(bytes(&s["args"])?.pack())
        .build()
        .as_slice()
        .to_vec())
}
fn absolute(since: u64) -> Result<u64> {
    ensure!(since >> 56 == 0x40, "invalid timestamp");
    Ok(since & 0x00ff_ffff_ffff_ffff)
}
fn group_id(genesis: &str, mut scripts: Vec<Vec<u8>>) -> String {
    scripts.sort();
    scripts.dedup();
    let mut b = genesis.as_bytes().to_vec();
    for s in scripts {
        b.extend((s.len() as u32).to_le_bytes());
        b.extend(s);
    }
    digest(b)
}
fn groups(map: &[u8], count: u8, cfg: &Network) -> Result<Vec<Value>> {
    PoolMap::parse(map, count).map_err(|_| anyhow::anyhow!("invalid pool mapping"))?;
    let pools = packed::PoolMap::from_slice(map)?;
    Ok(pools.into_iter().map(|rule|{
        let scripts=rule.scripts().into_iter().map(|s|s.raw_data().to_vec()).collect::<Vec<_>>();
        let name=String::from_utf8_lossy(&rule.name().raw_data()).into_owned();
        let tags=rule.tags().into_iter().map(|t|String::from_utf8_lossy(&t.raw_data()).into_owned()).collect::<Vec<_>>();
        let members=scripts.iter().map(|s|json!({"script":hex0(s)})).collect::<Vec<_>>();
        json!({"id":group_id(&cfg.bitcoin_genesis,scripts),"name":name,"tags":tags,"members":members})
    }).collect())
}
fn u16n(n: wire::Uint16) -> u16 {
    u16::from_le_bytes(n.as_slice().try_into().expect("fixed width"))
}
fn point(p: &Value) -> Result<String> {
    Ok(format!(
        "{}:{}",
        id(&p["tx_hash"])?,
        u32::try_from(num(&p["index"])?)?
    ))
}
fn opening_view(
    cfg: &Network,
    tx: &Value,
    r: &wire::RoundData,
    index: usize,
    h: u64,
    time: u64,
    pool: &str,
) -> Result<Value> {
    let c = r.config();
    let w = WitnessArgs::from_slice(&bytes(&tx["witnesses"][index])?)?
        .output_type()
        .to_opt()
        .context("no mapping witness")?
        .raw_data();
    ensure!(w.get(..4) == Some(&[0; 4]), "wrong mapping tag");
    let map = &w[4..];
    let count = u8::from(c.pool_count());
    let map_hash = digest(map);
    ensure!(
        map_hash == hex0(c.pool_map_hash().as_slice()),
        "mapping hash mismatch"
    );
    let groups = groups(map, count, cfg)?;
    let min: u64 = c.min_stake().unpack();
    let max = u16n(c.max_bets());
    let bet: u64 = c.bet_deadline().unpack();
    let seal = absolute(c.seal_deadline().unpack())?;
    let deadline = absolute(c.result_deadline().unpack())?;
    let wait: u64 = c.refund_wait().unpack();
    let height: u32 = c.target_height().unpack();
    let depth = u8::from(c.result_depth());
    let lead = u8::from(c.lead_blocks());
    let rate = u16n(c.rake_bps());
    ensure!(
        u8::from(c.version()) == 4
            && (1..=2000).contains(&max)
            && min >= 30_000_000_000
            && lead >= 6
            && depth >= 5
            && height.checked_add(u32::from(depth)).is_some()
            && wait >> 56 == 0xc0
            && rate <= 1000
            && seal.checked_sub(bet).is_some_and(|n| n >= 1200)
            && deadline > seal
            && deadline - seal <= 604800
            && (wait & 0x00ff_ffff_ffff_ffff) <= 86400,
        "bad v4 terms"
    );
    let spv = hex0(c.spv_type_hash().as_slice());
    let period: u64 = r.period().unpack();
    let carry: u64 = r.carry().unpack();
    let op = digest(c.operator_lock().as_slice());
    let deps = cfg.deployment.as_ref().context("missing deployment")?;
    Ok(json!({
        "pool":pool,"period":period.to_string(),"openingHeight":h,"opens":time/1000,
        "openingRef":format!("{}:{index}",id(&tx["hash"])?),"height":height,"carry":carry.to_string(),
        "operatorLock":hex0(c.operator_lock().as_slice()),"observerIdentity":{"operator":op,"genesis":cfg.ckb_genesis},
        "termsHash":digest(c.as_slice()),"terms":{"minStake":min.to_string(),"poolCount":count,"maxBets":max,
          "betDeadline":bet,"sealDeadline":seal,"resultDeadline":deadline,"refundWait":wait&0x00ff_ffff_ffff_ffff,
          "leadBlocks":lead,"resultDepth":depth,"rakeBps":rate,"spvTypeHash":spv,"currentSpv":deps.spv_type_hash==spv},
        "mappingBytes":hex0(map),"mappingHash":map_hash,"groups":groups,"phase":"open","roster":[],
        "outcome":"waiting","review":"unknown","account":null
    }))
}

struct Event<'a> {
    db: &'a Connection,
    tx: &'a Value,
    hash: &'a str,
    pool: &'a str,
    h: u64,
    time: u64,
}
impl Event<'_> {
    fn pay(&self, b: &Bet, i: usize, min: u64, kind: &str) -> Result<()> {
        let o = &self.tx["outputs"][i];
        let paid = num(&o["capacity"])?;
        ensure!(
            o["type"].is_null()
                && self.tx["outputs_data"][i] == "0x"
                && hex0(script(&o["lock"])?) == b.payout
                && paid >= min,
            "unmatched payout output"
        );
        let mut c = Change::new(self.h, self.hash, kind);
        c.output = Some(i);
        c.paid = Some(paid);
        cache::change(self.db, &b.point, &c)
    }
    fn place(&self, i: usize, raw: &[u8]) -> Result<()> {
        let b = wire::BetData::from_slice(raw)?;
        let t = b.terms();
        let payout = b.payout_lock();
        let period: u64 = t.period().unpack();
        let stake = num(&self.tx["outputs"][i]["capacity"])?;
        ensure!(
            period > 0 && stake >= 30_000_000_000 && payout.args().len() <= 64,
            "invalid Bet"
        );
        cache::place(
            self.db,
            &Bet {
                pool: self.pool.into(),
                period: period.to_string(),
                point: format!("{}:{i}", self.hash),
                height: self.h,
                time_ms: self.time,
                lock_hash: digest(payout.as_slice()),
                payout: hex0(payout.as_slice()),
                choice: t.choice().into(),
                stake,
                refund_after: absolute(t.refund_after().unpack())?,
            },
        )
    }
    fn roster(&self, prev: &Value) -> Result<Vec<Bet>> {
        array(&prev["roster"])?
            .iter()
            .map(|p| {
                let (b, s) = cache::find(self.db, txt(p)?)?;
                ensure!(s.as_deref() == Some("included"), "invalid prior roster");
                Ok(b)
            })
            .collect()
    }
    fn collect(
        &self,
        view: &mut Value,
        r: &wire::RoundData,
        new: Vec<Bet>,
        index: usize,
    ) -> Result<()> {
        let old = self.roster(view)?;
        let mut combined = old.clone();
        let terms = &view["terms"];
        for b in &new {
            ensure!(
                b.period == view["period"]
                    && b.height > view["openingHeight"].as_u64().context("no opening")?
                    && b.time_ms
                        <= terms["betDeadline"]
                            .as_u64()
                            .context("cutoff")?
                            .saturating_mul(1000)
                    && u64::from(b.choice) < terms["poolCount"].as_u64().context("options")?
                    && b.refund_after >= terms["sealDeadline"].as_u64().context("expiry")?
                    && b.stake >= txt(&terms["minStake"])?.parse()?,
                "ineligible collected Bet"
            );
        }
        combined.extend(new.iter().cloned());
        combined.sort_by_key(|b| b.height);
        let cap = usize::from(u16n(r.config().max_bets()));
        let dropped = combined.split_off(cap.min(combined.len()));
        ensure!(r.bets().len() == combined.len(), "roster count mismatch");
        let old_points = old.iter().map(|b| &b.point).collect::<BTreeSet<_>>();
        for (n, b) in dropped.iter().enumerate() {
            ensure!(
                old_points.contains(&b.point),
                "cannot displace incoming bet"
            );
            self.pay(b, index + 1 + n, b.stake, "displaced")?;
        }
        for b in new {
            cache::change(
                self.db,
                &b.point,
                &Change::new(self.h, self.hash, "included"),
            )?;
        }
        // Same-height additions may be permuted. Match exact entries, retaining old ties and outpoints.
        let mut pending = HashMap::<_, VecDeque<_>>::new();
        for b in &combined {
            pending
                .entry((b.height, b.choice, b.stake, b.lock_hash.clone()))
                .or_default()
                .push_back(b);
        }
        let mut ordered = Vec::new();
        for (entry, slot) in r.bets().into_iter().zip(&combined) {
            let nums = entry.nums();
            let key = (
                nums.born().unpack(),
                u8::from(nums.choice()),
                nums.stake().unpack(),
                digest(entry.payout_lock().as_slice()),
            );
            let matched = pending
                .get_mut(&key)
                .and_then(|v| v.pop_front())
                .context("unknown roster entry")?;
            ensure!(
                slot.height == matched.height
                    && (!old_points.contains(&slot.point) || slot.point == matched.point),
                "roster order mismatch"
            );
            ordered.push(&matched.point);
        }
        view["roster"] = json!(ordered);
        Ok(())
    }
}

// SettleWitness and BlockEvidence have no generated contract type yet.
fn fields(data: &[u8], count: usize) -> Result<Vec<&[u8]>> {
    let header = data.get(..4 * (count + 1)).context("short witness")?;
    let mut offsets = header
        .as_chunks::<4>()
        .0
        .iter()
        .map(|b| u32::from_le_bytes(*b) as usize)
        .collect::<Vec<_>>();
    ensure!(
        offsets[0] == data.len() && offsets[1] == header.len(),
        "bad witness offsets"
    );
    offsets.push(data.len());
    offsets[1..]
        .windows(2)
        .map(|w| data.get(w[0]..w[1]).context("bad witness field"))
        .collect()
}
impl Event<'_> {
    fn settle(&self, view: &mut Value, input: usize, index: usize, carry: u64) -> Result<()> {
        use race_judge::settlement::{self, Outcome};
        let roster = self.roster(view)?;
        let witness = WitnessArgs::from_slice(&bytes(&self.tx["witnesses"][input])?)?
            .input_type()
            .to_opt()
            .context("missing settlement")?
            .raw_data();
        let winner = match witness.get(..4) {
            Some([2, 0, 0, 0]) if view["phase"] == "refundPending" => None,
            Some([1, 0, 0, 0]) => {
                let f = fields(&witness[4..], 4)?;
                ensure!(
                    digest(f[0]) == view["mappingHash"],
                    "settlement map changed"
                );
                let evidence = fields(f[3], 2)?;
                let raw = packed::Bytes::from_slice(evidence[0])?.raw_data();
                let map = PoolMap::parse(f[0], array(&view["groups"])?.len().try_into()?)
                    .map_err(|_| anyhow::anyhow!("bad map"))?;
                let height = view["height"].as_u64().context("H")?.try_into()?;
                let choice = map
                    .at_height(height, height, &raw)
                    .map_err(|_| anyhow::anyhow!("bad confirmed coinbase"))?;
                view["settledChoice"] = json!(choice);
                view["settledCoinbase"] = json!(hex0(raw));
                choice
            }
            _ => bail!("unknown settlement witness"),
        };
        let bets = roster
            .iter()
            .map(|b| settlement::Bet {
                choice: b.choice,
                stake: b.stake,
            })
            .collect::<Vec<_>>();
        let d = settlement::settle(
            txt(&view["carry"])?.parse()?,
            &bets,
            winner,
            view["terms"]["rakeBps"]
                .as_u64()
                .context("rate")?
                .try_into()?,
        )
        .context("bad distribution")?;
        ensure!(
            d.carry == carry && d.payouts.len() == index,
            "payment sequence mismatch"
        );
        let mut payments = d.payouts.iter().enumerate().peekable();
        for (i, b) in roster.iter().enumerate() {
            if let Some((n, (_, min))) = payments.next_if(|(_, p)| p.0 == i) {
                self.pay(
                    b,
                    n,
                    *min,
                    if winner.is_some() { "won" } else { "returned" },
                )?;
            } else {
                let kind = if d.outcome == Outcome::Carried {
                    "rolled"
                } else {
                    "lost"
                };
                cache::change(self.db, &b.point, &Change::new(self.h, self.hash, kind))?;
            }
        }
        view["outcome"] = json!(match d.outcome {
            Outcome::Carried => "carry",
            Outcome::Paid => "prize",
            Outcome::Refunded => "refund",
        });
        view["fee"] = json!(d.fee.to_string());
        view["settlement"] = json!(self.hash);
        Ok(())
    }
    fn transition(
        &self,
        mut v: Value,
        r: &wire::RoundData,
        index: usize,
        input: usize,
        bets: Vec<Bet>,
    ) -> Result<Value> {
        let phase = u8::from(r.phase());
        let period: u64 = r.period().unpack();
        let carry: u64 = r.carry().unpack();
        ensure!(
            txt(&v["period"])?.parse::<u64>()? == period
                && v["termsHash"] == digest(r.config().as_slice()),
            "period terms changed"
        );
        let old = txt(&v["phase"])?.to_owned();
        if phase != 3 {
            ensure!(txt(&v["carry"])?.parse::<u64>()? == carry, "carry changed");
        }
        ensure!(
            bets.is_empty() || (phase == 0 && old == "open"),
            "unexpected Bet inputs"
        );
        match (old.as_str(), phase) {
            ("open", 0) if !bets.is_empty() => self.collect(&mut v, r, bets, index)?,
            ("open", 1) if !r.bets().is_empty() => {
                self.collect(&mut v, r, vec![], index)?;
                v["sealedAt"] = json!(self.time / 1000);
                v["phase"] = json!("sealed");
            }
            ("sealed", 2) => {
                self.collect(&mut v, r, vec![], index)?;
                v["requestAt"] = json!(self.time / 1000);
                v["phase"] = json!("refundPending");
            }
            ("sealed" | "refundPending", 3) => {
                self.settle(&mut v, input, index, carry)?;
                v["phase"] = json!("ready");
            }
            ("open" | "ready", 3)
                if v["outcome"] == "waiting"
                    && array(&v["roster"])?.is_empty()
                    && txt(&v["carry"])?.parse::<u64>()? == carry =>
            {
                v["phase"] = json!("ready");
                v["outcome"] = json!("cancelled");
            }
            ("ready", 3) if txt(&v["remainingCarry"])?.parse::<u64>()? == carry => {}
            _ => bail!("unrecognized round transition"),
        }
        Ok(v)
    }
}

pub fn apply(
    db: &Connection,
    cfg: &Network,
    ty: &Value,
    row: &Value,
    head: &Value,
    tx: &Value,
) -> Result<()> {
    let e = Event {
        db,
        tx,
        hash: id(&tx["hash"])?,
        pool: id(&ty["args"])?,
        h: num(&head["number"])?,
        time: num(&head["timestamp"])?,
    };
    let mut inputs = BTreeSet::new();
    let mut outputs = BTreeSet::new();
    for cell in array(&row["cells"])? {
        let i = usize::try_from(num(&cell[1])?)?;
        let set = match txt(&cell[0])? {
            "input" => &mut inputs,
            "output" => &mut outputs,
            _ => bail!("bad indexer cell"),
        };
        ensure!(set.insert(i), "duplicate cell");
    }
    let actual = array(&tx["outputs"])?
        .iter()
        .enumerate()
        .filter_map(|(i, o)| (&o["type"] == ty).then_some(i))
        .collect::<BTreeSet<_>>();
    ensure!(
        outputs == actual
            && (!inputs.is_empty() || !outputs.is_empty())
            && array(&tx["outputs_data"])?.len() == array(&tx["outputs"])?.len(),
        "incomplete indexer event"
    );
    let mut proxy = ty.clone();
    proxy["args"] = json!(digest(script(ty)?));
    let mut round = None;
    for &i in &outputs {
        ensure!(tx["outputs"][i]["lock"] == proxy, "wrong proxy lock");
        let data = bytes(&tx["outputs_data"][i])?;
        match data.split_first() {
            Some((2, raw)) if inputs.is_empty() && round.is_none() => e.place(i, raw)?,
            Some((1, raw)) if outputs.len() == 1 => {
                round = Some((i, wire::RoundData::from_slice(raw)?))
            }
            _ => bail!("bad Race cell kind"),
        }
    }
    if round.is_none() && inputs.is_empty() {
        return Ok(());
    }
    let mut prev = cache::current(db, e.pool)?;
    let mut old_index = None;
    let mut bets = vec![];
    for i in inputs {
        let p = point(&tx["inputs"][i]["previous_output"])?;
        if prev.as_ref().is_some_and(|v| v["roundRef"] == p) {
            ensure!(old_index.replace(i).is_none(), "multiple round inputs");
        } else {
            let (b, action) = cache::find(db, &p)?;
            ensure!(
                b.pool == e.pool && action.is_none(),
                "wrong pool or spent Bet"
            );
            bets.push(b);
        }
    }
    let Some((i, r)) = round else {
        if old_index.is_some() {
            let mut v = prev.context("missing round")?;
            ensure!(
                bets.is_empty()
                    && (v["phase"] == "ready"
                        || v["phase"] == "open" && array(&v["roster"])?.is_empty()),
                "bad cancellation"
            );
            if v["phase"] == "open" {
                v["outcome"] = json!("cancelled");
            }
            v["phase"] = json!("closed");
            v["closedBy"] = json!(e.hash);
            return cache::version(db, &v, e.h, false);
        }
        for (i, b) in bets.iter().enumerate() {
            e.pay(b, i, b.stake, "returned")?;
        }
        return Ok(());
    };
    let opening = old_index.is_none()
        || prev
            .as_ref()
            .is_some_and(|v| v["phase"] == "ready" && u8::from(r.phase()) == 0);
    let period: u64 = r.period().unpack();
    let carry: u64 = r.carry().unpack();
    let mut v = if opening {
        ensure!(
            u8::from(r.phase()) == 0 && r.bets().is_empty() && bets.is_empty(),
            "missing opening history"
        );
        if let Some(p) = prev.take() {
            ensure!(
                old_index.is_some()
                    && p["phase"] == "ready"
                    && txt(&p["period"])?.parse::<u64>()?.checked_add(1) == Some(period)
                    && txt(&p["remainingCarry"])?.parse::<u64>()? == carry
                    && p["operatorLock"] == hex0(r.config().operator_lock().as_slice()),
                "broken period continuity"
            );
        } else {
            ensure!(period == 1 && carry == 0, "missing prior period");
        }
        opening_view(cfg, tx, &r, i, e.h, e.time, e.pool)?
    } else {
        e.transition(
            prev.context("missing prior period")?,
            &r,
            i,
            old_index.context("missing round input")?,
            bets,
        )?
    };
    v["roundRef"] = json!(format!("{}:{i}", e.hash));
    v["updatedHeight"] = json!(e.h);
    v["updatedBlock"] = head["hash"].clone();
    v["remainingCarry"] = json!(carry.to_string());
    if u8::from(r.phase()) != 3 {
        let mut stakes = vec![0u64; usize::from(u8::from(r.config().pool_count()))];
        let mut fresh = 0u64;
        for b in r.bets().into_iter() {
            let amount: u64 = b.nums().stake().unpack();
            fresh = fresh.checked_add(amount).context("stake overflow")?;
            let n = usize::from(u8::from(b.nums().choice()));
            *stakes.get_mut(n).context("unknown option")? += amount;
        }
        v["stakes"] = json!(stakes.iter().map(u64::to_string).collect::<Vec<_>>());
        v["fresh"] = json!(fresh.to_string());
        v["count"] = json!(r.bets().len());
    }
    cache::version(db, &v, e.h, opening)
}
