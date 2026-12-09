use crate::{check_output_proxy, config, optional, wire::BetDataReader, Error, Result, BET};
use btc_ckb_cell_rules::check_plain_output;
use ckb_std::{
    ckb_constants::Source,
    ckb_types::{packed::Script, prelude::*},
    high_level::{load_cell_capacity, load_cell_data, load_input_since},
};
use molecule::prelude::Reader;

const MAX_PAYOUT_ARGS: usize = 64;

pub(crate) fn read(data: &[u8]) -> Result<BetDataReader<'_>> {
    let Some((&BET, packed)) = data.split_first() else {
        return Err(Error::Shape);
    };
    BetDataReader::from_slice(packed).map_err(|_| Error::Encoding)
}

fn same_period(expected: &mut Option<u64>, bet: &BetDataReader<'_>) -> Result<()> {
    let period: u64 = bet.terms().period().unpack();
    if period == 0 || *expected.get_or_insert(period) != period {
        return Err(Error::Bet);
    }
    Ok(())
}

pub fn place(script: &Script, type_hash: &[u8; 32]) -> Result<()> {
    let source = Source::GroupOutput;
    let mut index = 0;
    let mut period = None;
    while let Some(data) = optional(load_cell_data(index, source))? {
        let bet = read(&data)?;
        same_period(&mut period, &bet)?;
        let payout = bet.payout_lock();
        // Reject reserved values before a bet can block settlement or refunds.
        if !matches!(u8::from(payout.hash_type()), 0 | 1 | 2 | 4) {
            return Err(Error::Encoding);
        }
        let args_len = payout.args().raw_data().len();
        if args_len > MAX_PAYOUT_ARGS {
            return Err(Error::Bet);
        }
        config::absolute(bet.terms().refund_after().unpack())?;

        // The entire cell capacity is a stake. Per-period minima are checked at collection.
        if load_cell_capacity(index, source)? < config::MIN_STAKE {
            return Err(Error::Capacity);
        }
        check_output_proxy(script, type_hash, index)?;
        index += 1;
    }
    Ok(())
}

pub fn refund() -> Result<()> {
    let source = Source::GroupInput;
    let mut index = 0;
    let mut period = None;
    while let Some(data) = optional(load_cell_data(index, source))? {
        let bet = read(&data)?;
        same_period(&mut period, &bet)?;
        let since = config::absolute(load_input_since(index, source)?)?;
        if since < config::absolute(bet.terms().refund_after().unpack())? {
            return Err(Error::Since);
        }
        let payout = ckb_hash::blake2b_256(bet.payout_lock().as_slice());
        // A sponsor pays any fee separately. Never deduct it from the stake.
        let minimum = load_cell_capacity(index, source)?;
        // Bet group ordinal j is paid by absolute transaction output j.
        check_plain_output(index, &payout, minimum)?;
        index += 1;
    }
    Ok(())
}
