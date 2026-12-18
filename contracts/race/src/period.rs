//! All transitions with an active roster. Group positions identify inputs.
//! Payouts and Ready use absolute output positions so none can be reused.
use crate::{bet, config, optional, wire::*, Error, Result};
use alloc::vec::Vec;
use btc_ckb_cell_rules::{check_plain_output, require_input_lock, timestamp_seconds, Timestamp};
use btc_ckb_commit::{digest, has_matching_output, CellReference, CellSuffix};
use btc_ckb_spv::Client;
use ckb_std::{
    ckb_constants::Source::{self, GroupInput as IN, Output as OUT},
    ckb_types::prelude::*,
    high_level::*,
};
use molecule::prelude::{Entity, Reader};
use race_judge::{
    settlement::{self, Bet},
    PoolMap as Options,
};
const OPEN: u8 = 0;
const SEALED: u8 = 1;
const PENDING: u8 = 2;
const READY: u8 = 3;

fn reference() -> Result<SealRef> {
    let point = load_input_out_point(0, IN)?;
    let hash = ckb_hash::blake2b_256(load_header(0, IN)?.as_slice());
    Ok(SealRef::new_builder()
        .out_point(point)
        .block_hash(hash.pack())
        .build())
}
fn floor(amount: u64, index: usize) -> Result<()> {
    if load_cell_capacity(index, OUT)? < amount {
        return Err(Error::Capacity);
    }
    Ok(())
}
fn same(a: impl AsRef<[u8]>, b: impl AsRef<[u8]>) -> Result<()> {
    if a.as_ref() != b.as_ref() {
        return Err(Error::Shape);
    }
    Ok(())
}
pub fn validate(a: &RoundData, b: &RoundData, pos: usize, more: bool) -> Result<()> {
    let cfg = a.config();
    same(cfg.as_slice(), b.config().as_slice())?;
    same(a.period().as_slice(), b.period().as_slice())?;
    let phase = (u8::from(a.phase()), u8::from(b.phase()));
    if more {
        if phase != (OPEN, OPEN) {
            return Err(Error::Shape);
        }
        return collect(a, b, pos);
    }
    if a.bets().is_empty() {
        return Err(Error::Shape);
    }
    let available = load_cell_capacity(0, IN)?
        .checked_sub(cfg.max_fee().unpack())
        .ok_or(Error::Capacity)?;
    let since = load_input_since(0, IN)?;
    match phase {
        (OPEN, SEALED) | (SEALED, PENDING) => {
            let deadline = if phase.0 == OPEN {
                cfg.seal_deadline()
            } else {
                cfg.result_deadline()
            };
            if config::absolute(since)? < config::absolute(deadline.unpack())? {
                return Err(Error::Since);
            }
            let expected = a
                .clone()
                .as_builder()
                .phase(b.phase())
                .seal_ref(
                    SealRefOpt::new_builder()
                        .set(if phase.0 == SEALED {
                            Some(reference()?)
                        } else {
                            None
                        })
                        .build(),
                )
                .build();
            same(expected.as_slice(), b.as_slice())?;
            floor(available, pos)
        }
        (SEALED | PENDING, READY) => {
            let data = load_witness_args(0, IN)?
                .input_type()
                .to_opt()
                .ok_or(Error::Proof)?
                .raw_data();
            let winner = match data.as_ref() {
                [2, 0, 0, 0] if phase.0 == PENDING => {
                    let elapsed =
                        timestamp_seconds(since, Timestamp::Relative).ok_or(Error::Since)?;
                    let wait = timestamp_seconds(cfg.refund_wait().unpack(), Timestamp::Relative)
                        .ok_or(Error::Since)?;
                    if elapsed < wait {
                        return Err(Error::Since);
                    }
                    None
                }
                [1, 0, 0, 0, raw @ ..] => outcome(a, raw)?,
                _ => return Err(Error::Proof),
            };
            finish(a, b, pos, available, winner)
        }
        _ => Err(Error::Shape),
    }
}

struct Incoming {
    height: u64,
    stake: u64,
    choice: u8,
    lock: ckb_std::ckb_types::packed::Script,
}
fn collect(a: &RoundData, b: &RoundData, pos: usize) -> Result<()> {
    let cfg = a.config();
    require_input_lock(&ckb_hash::blake2b_256(cfg.operator_lock().as_slice()))?;
    let mut opening: u64 = a.opened_at().unpack();
    if opening == 0 {
        opening = load_header(0, IN)?.raw().number().unpack();
    }
    if opening == 0
        || opening != b.opened_at().unpack()
        || a.carry().as_slice() != b.carry().as_slice()
        || b.seal_ref().to_opt().is_some()
    {
        return Err(Error::Shape);
    }
    let max = usize::from(config::uint16(cfg.max_bets()));
    let deadline: u64 = cfg.bet_deadline().unpack();
    let cutoff = deadline.checked_mul(1000).ok_or(Error::Since)?;
    let mut capacity = load_cell_capacity(0, IN)?;
    let mut added = Vec::new();
    while let Some(raw) = optional(load_cell_data(added.len() + 1, IN))? {
        if added.len() >= max {
            return Err(Error::Bet);
        }
        let i = added.len() + 1;
        let item = bet::read(&raw)?;
        let header = load_header(i, IN)?.raw();
        let height: u64 = header.number().unpack();
        let timestamp: u64 = header.timestamp().unpack();
        let stake = load_cell_capacity(i, IN)?;
        let t = item.terms();
        let choice = u8::from(t.choice());
        if t.period().as_slice() != a.period().as_slice()
            || choice >= u8::from(cfg.pool_count())
            || stake < cfg.min_stake().unpack()
            || height <= opening
            || timestamp > cutoff
            || config::absolute(t.refund_after().unpack())?
                < config::absolute(cfg.seal_deadline().unpack())?
        {
            return Err(Error::Bet);
        }
        capacity = capacity.checked_add(stake).ok_or(Error::Capacity)?;
        added.push(Incoming {
            height,
            stake,
            choice,
            lock: item.payout_lock().to_entity(),
        });
    }
    added.sort_by_key(|v| v.height);
    let old = a.bets();
    let next = b.bets();
    if next.len() != max.min(added.len() + old.len()) {
        return Err(Error::Shape);
    }
    let (mut i, mut j) = (0, 0);
    for actual in next.into_iter() {
        let prior = old.get(i);
        if let Some(e) = prior.filter(|e| {
            added.get(j).is_none_or(|v| {
                let height: u64 = e.nums().born().unpack();
                height <= v.height
            })
        }) {
            same(actual.as_slice(), e.as_slice())?;
            i += 1;
        } else {
            let v = added.get(j).ok_or(Error::Bet)?;
            let n = actual.nums();
            if u8::from(n.choice()) != v.choice
                || v.height != n.born().unpack()
                || v.stake != n.stake().unpack()
                || v.lock.as_slice() != actual.payout_lock().as_slice()
            {
                return Err(Error::Bet);
            }
            j += 1;
        }
    }
    if j != added.len() {
        return Err(Error::Bet);
    }
    for (k, e) in old.into_iter().skip(i).enumerate() {
        let stake = e.nums().stake().unpack();
        check_plain_output(
            pos + 1 + k,
            &ckb_hash::blake2b_256(e.payout_lock().as_slice()),
            stake,
        )?;
        capacity = capacity.checked_sub(stake).ok_or(Error::Capacity)?;
    }
    floor(capacity, pos)
}

fn outcome(a: &RoundData, raw: &[u8]) -> Result<Option<u8>> {
    let w = SettlementReader::from_slice(raw).map_err(|_| Error::Proof)?;
    let cfg = a.config();
    let map = w.pool_map().as_slice();
    same(ckb_hash::blake2b_256(map), cfg.pool_map_hash().as_slice())?;
    let options = Options::parse(map, cfg.pool_count().into()).map_err(|_| Error::Map)?;
    let r = if u8::from(a.phase()) == SEALED {
        reference()?
    } else {
        a.seal_ref().to_opt().ok_or(Error::Proof)?
    };
    let cell = CellReference {
        tx_hash: r.out_point().tx_hash().unpack(),
        output_index: r.out_point().index().unpack(),
        creation_block_hash: r.block_hash().unpack(),
    };
    let expected = cfg.spv_type_hash().unpack();
    let mut i = 0;
    let client = loop {
        let ty = optional(load_cell_type_hash(i, Source::CellDep))?.ok_or(Error::Proof)?;
        if ty == Some(expected) {
            break Client::load(i, &expected).map_err(|_| Error::Proof)?;
        }
        i += 1;
    };
    let seal = client
        .verify(w.seal_tx().raw_data(), w.seal_proof().raw_data(), 0)
        .map_err(|_| Error::Proof)?;
    let h: u32 = cfg.target_height().unpack();
    if seal
        .height
        .checked_add(u32::from(u8::from(cfg.lead_blocks())))
        .is_none_or(|end| end > h)
        || !has_matching_output(&seal.transaction, &digest(&cell, CellSuffix::Empty))
    {
        return Err(Error::Proof);
    }
    let btc = w.target().coinbase().raw_data();
    let coin = client
        .verify(
            btc,
            w.target().proof().raw_data(),
            u8::from(cfg.result_depth()).into(),
        )
        .map_err(|_| Error::Proof)?;
    if coin.tx_index != 0 {
        return Err(Error::Proof);
    }
    options
        .at_height(h, coin.height, btc)
        .map_err(|_| Error::Proof)
}
fn finish(
    a: &RoundData,
    b: &RoundData,
    pos: usize,
    mut reserve: u64,
    winner: Option<u8>,
) -> Result<()> {
    let roster = a.bets();
    let bets = roster
        .clone()
        .into_iter()
        .map(|e| Bet {
            choice: e.nums().choice().into(),
            stake: e.nums().stake().unpack(),
        })
        .collect::<Vec<_>>();
    let d = settlement::settle(
        a.carry().unpack(),
        &bets,
        winner,
        config::uint16(a.config().rake_bps()),
    )
    .ok_or(Error::Capacity)?;
    if pos != d.payouts.len()
        || d.carry != b.carry().unpack()
        || !b.bets().is_empty()
        || b.seal_ref().to_opt().is_some()
        || b.opened_at().as_slice() != [0; 8]
    {
        return Err(Error::Shape);
    }
    for (out, (index, amount)) in d.payouts.into_iter().enumerate() {
        let entry = roster.get(index).ok_or(Error::Bet)?;
        check_plain_output(
            out,
            &ckb_hash::blake2b_256(entry.payout_lock().as_slice()),
            amount,
        )?;
        reserve = reserve.checked_sub(amount).ok_or(Error::Capacity)?;
    }
    let needed = load_cell_occupied_capacity(pos, OUT)?
        .checked_add(d.carry)
        .ok_or(Error::Capacity)?;
    floor(reserve.max(needed), pos)
}
