use crate::{
    wire::{RoundConfig, Uint16},
    Error, Result, FEE_CEILING,
};
use btc_ckb_cell_rules::{timestamp_seconds, Timestamp};
use ckb_std::ckb_types::prelude::*;
use molecule::prelude::Entity;
use race_judge::{PoolMap, MAX_POOLS};

pub const MIN_STAKE: u64 = 30_000_000_000;
pub const MAX_BETS: u16 = 2_000;

pub fn uint16(value: Uint16) -> u16 {
    u16::from_le_bytes(
        value
            .as_slice()
            .try_into()
            .expect("fixed-width Molecule Uint16"),
    )
}

pub fn absolute(since: u64) -> Result<u64> {
    timestamp_seconds(since, Timestamp::Absolute).ok_or(Error::Since)
}

pub fn check(config: &RoundConfig) -> Result<()> {
    let pools = u8::from(config.pool_count());
    let max_bets = uint16(config.max_bets());
    let min_stake: u64 = config.min_stake().unpack();
    let max_fee: u64 = config.max_fee().unpack();
    let target: u32 = config.target_height().unpack();
    let depth = u8::from(config.result_depth());
    if u8::from(config.version()) != 4
        || depth < 5
        || target.checked_add(u32::from(depth)).is_none()
        || !(2..=MAX_POOLS).contains(&pools)
        || !(1..=MAX_BETS).contains(&max_bets)
        || u8::from(config.lead_blocks()) < 6
        || min_stake < MIN_STAKE
        || max_fee > FEE_CEILING
        || uint16(config.rake_bps()) > 1_000
    {
        return Err(Error::Config);
    }
    let bet: u64 = config.bet_deadline().unpack();
    let seal = absolute(config.seal_deadline().unpack())?;
    let result = absolute(config.result_deadline().unpack())?;
    let wait = timestamp_seconds(config.refund_wait().unpack(), Timestamp::Relative)
        .ok_or(Error::Since)?;
    if seal.checked_sub(bet).is_none_or(|gap| gap < 1_200)
        || result <= seal
        || result - seal > 7 * 86_400
        || wait > 86_400
    {
        return Err(Error::Config);
    }
    Ok(())
}

pub fn check_map(config: &RoundConfig, witness: &[u8]) -> Result<()> {
    let (tag, bytes) = witness.split_at_checked(4).ok_or(Error::Map)?;
    if tag != [0u8; 4] {
        return Err(Error::Map);
    }
    PoolMap::parse(bytes, u8::from(config.pool_count())).map_err(|_| Error::Map)?;
    if ckb_hash::blake2b_256(bytes).as_slice() != config.pool_map_hash().as_slice() {
        return Err(Error::Map);
    }
    Ok(())
}
