use crate::{
    wire::{RoundConfig, Uint16},
    Error, Result, FEE_CEILING,
};
use btc_ckb_cell_rules::{timestamp_seconds, Timestamp};
use ckb_std::ckb_types::prelude::*;
use molecule::prelude::Entity;
use race_judge::{PoolMap, MAX_POOLS};

const MAX_BETS: u16 = 2_000;

fn uint16(value: Uint16) -> u16 {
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
    let compensation: u64 = config.omit_comp().unpack();
    let deposit: u64 = config.deposit().unpack();
    let max_fee: u64 = config.max_fee().unpack();
    if u8::from(config.version()) != 1
        || !(2..=MAX_POOLS).contains(&pools)
        || !(1..=MAX_BETS).contains(&max_bets)
        || u8::from(config.lead_blocks()) < 6
        || min_stake == 0
        || compensation == 0
        || max_fee > FEE_CEILING
        || uint16(config.rake_bps()) > 1_000
        || deposit
            < compensation
                .checked_mul(u64::from(max_bets))
                .ok_or(Error::Config)?
    {
        return Err(Error::Config);
    }
    let bet: u64 = config.bet_deadline().unpack();
    let collect = absolute(config.collect_deadline().unpack())?;
    let seal = absolute(config.seal_deadline().unpack())?;
    let settle = absolute(config.settle_after().unpack())?;
    let result = absolute(config.result_deadline().unpack())?;
    let wait = timestamp_seconds(config.refund_wait().unpack(), Timestamp::Relative)
        .ok_or(Error::Since)?;
    if collect.checked_sub(bet).is_none_or(|gap| gap < 600)
        || seal.checked_sub(collect).is_none_or(|gap| gap < 600)
        || settle.checked_sub(seal).is_none_or(|gap| gap < 3_600)
        || result <= settle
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
