use crate::{check_output_proxy, config, wire::RoundData, Error, Result, ROUND};
use btc_ckb_cell_rules::{require_input_lock, sum_amounts};
use ckb_std::{
    ckb_constants::Source,
    ckb_types::{packed::Script, prelude::*},
    high_level::{
        load_cell_capacity, load_cell_data, load_cell_lock_hash, load_cell_occupied_capacity,
        load_input_out_point, load_input_since, load_witness_args,
    },
};
use molecule::prelude::Entity;

fn read(index: usize, source: Source) -> Result<RoundData> {
    let data = load_cell_data(index, source)?;
    let Some((&ROUND, packed)) = data.split_first() else {
        return Err(Error::Shape);
    };
    use molecule::prelude::Reader;
    // Validate before transferring ownership of the syscall buffer to Molecule.
    crate::wire::RoundDataReader::from_slice(packed).map_err(|_| Error::Encoding)?;
    let bytes: molecule::bytes::Bytes = data.into();
    Ok(RoundData::new_unchecked(bytes.slice(1..)))
}

const OPEN: u8 = 0;
const READY: u8 = 3;
const CKB: u64 = 100_000_000;

fn period(round: &RoundData) -> u64 {
    round.period().unpack()
}

fn fresh(round: &RoundData, phase: u8) -> Result<()> {
    let height: u64 = round.opened_at().unpack();
    if u8::from(round.phase()) != phase
        || height != 0
        || !round.bets().is_empty()
        || round.seal_ref().to_opt().is_some()
    {
        return Err(Error::Shape);
    }
    Ok(())
}

pub fn open(script: &Script, type_hash: &[u8; 32], pool_id: &[u8; 32], index: usize) -> Result<()> {
    let round = read(index, Source::Output)?;
    if period(&round) != 1 || carry(&round) != 0 {
        return Err(Error::Shape);
    }
    let first = load_input_out_point(0, Source::Input)?;
    let mut hash = ckb_hash::new_blake2b();
    hash.update(first.as_slice());
    hash.update(&(index as u64).to_le_bytes());
    let mut expected = [0u8; 32];
    hash.finalize(&mut expected);
    if &expected != pool_id {
        return Err(Error::PoolId);
    }
    check_open(script, type_hash, index, &round)
}

fn check_open(
    script: &Script,
    type_hash: &[u8; 32],
    index: usize,
    round: &RoundData,
) -> Result<()> {
    fresh(round, OPEN)?;
    check_output_proxy(script, type_hash, 0)?;

    let cfg = round.config();
    config::check(&cfg)?;
    let witness = load_witness_args(index, Source::Output)?
        .output_type()
        .to_opt()
        .ok_or(Error::Map)?;
    config::check_map(&cfg, &witness.raw_data())?;
    let fee: u64 = cfg.max_fee().unpack();
    let base = load_cell_occupied_capacity(index, Source::Output)?;
    let historical = carry(round);
    let needed = sum_amounts([base, historical, 68 * CKB, fee, fee, fee]).ok_or(Error::Capacity)?;
    if load_cell_capacity(index, Source::Output)? < needed {
        return Err(Error::Capacity);
    }
    let owner = ckb_hash::blake2b_256(cfg.operator_lock().as_slice());
    if owner == load_cell_lock_hash(index, Source::Output)? {
        return Err(Error::Proxy);
    }
    require_input_lock(&owner)?;
    Ok(())
}

fn carry(round: &RoundData) -> u64 {
    round.carry().unpack()
}

pub fn transition(script: &Script, type_hash: &[u8; 32], index: usize) -> Result<()> {
    let old = read(0, Source::GroupInput)?;
    let next = read(index, Source::Output)?;
    let more = crate::optional(load_cell_capacity(1, Source::GroupInput))?.is_some();
    if more || !old.bets().is_empty() || matches!(u8::from(old.phase()), 1 | 2) {
        check_output_proxy(script, type_hash, 0)?;
        return crate::period::validate(&old, &next, index, more);
    }
    if u8::from(next.phase()) == READY {
        check_output_proxy(script, type_hash, 0)?;
        return retain_prize(&old, &next, index);
    }
    fresh(&old, READY)?;
    let prev = old.config();
    let cfg = next.config();
    let h: u32 = prev.target_height().unpack();
    let new_h: u32 = cfg.target_height().unpack();
    if period(&old).checked_add(1) != Some(period(&next))
        || new_h <= h
        || prev.operator_lock().as_slice() != cfg.operator_lock().as_slice()
        || carry(&old) != carry(&next)
    {
        return Err(Error::Shape);
    }
    if carry(&old) != 0 {
        // Only the schedule may change while the pool holds a prize.
        let expected = prev
            .as_builder()
            .target_height(cfg.target_height())
            .bet_deadline(cfg.bet_deadline())
            .seal_deadline(cfg.seal_deadline())
            .result_deadline(cfg.result_deadline())
            .build();
        if cfg.as_slice() != expected.as_slice() {
            return Err(Error::Config);
        }
    }
    check_open(script, type_hash, index, &next)
}

// The owner can withdraw surplus without closing a funded pool. A public
// timeout can only put an empty period back into Ready, preserving the funds.
fn retain_prize(old: &RoundData, next: &RoundData, index: usize) -> Result<()> {
    fresh(next, READY)?;
    let cfg = old.config();
    if carry(old) == 0
        || carry(old) != carry(next)
        || period(old) != period(next)
        || cfg.as_slice() != next.config().as_slice()
        || !old.bets().is_empty()
        || old.seal_ref().to_opt().is_some()
    {
        return Err(Error::Shape);
    }
    let amount = load_cell_capacity(index, Source::Output)?;
    let base = load_cell_occupied_capacity(index, Source::Output)?;
    if amount < base.checked_add(carry(old)).ok_or(Error::Capacity)? {
        return Err(Error::Capacity);
    }
    match u8::from(old.phase()) {
        READY => {
            fresh(old, READY)?;
            require_input_lock(&ckb_hash::blake2b_256(cfg.operator_lock().as_slice()))?;
        }
        OPEN => {
            expired(old)?;
            let input = load_cell_capacity(0, Source::GroupInput)?;
            if amount
                < input
                    .checked_sub(cfg.max_fee().unpack())
                    .ok_or(Error::Capacity)?
            {
                return Err(Error::Capacity);
            }
        }
        _ => return Err(Error::Shape),
    }
    Ok(())
}

fn expired(round: &RoundData) -> Result<()> {
    let since = load_input_since(0, Source::GroupInput)?;
    if config::absolute(since)? < config::absolute(round.config().result_deadline().unpack())? {
        return Err(Error::Since);
    }
    Ok(())
}

pub fn cancel() -> Result<()> {
    let round = read(0, Source::GroupInput)?;
    if !round.bets().is_empty() || carry(&round) != 0 {
        return Err(Error::Shape);
    }
    match u8::from(round.phase()) {
        OPEN => expired(&round)?,
        READY => fresh(&round, READY)?,
        _ => return Err(Error::Shape),
    }
    require_input_lock(&ckb_hash::blake2b_256(
        round.config().operator_lock().as_slice(),
    ))?;
    Ok(())
}
