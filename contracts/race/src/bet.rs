use crate::{
    check_output_proxy, config, optional, wire::BetDataReader, Error, Result, BET, FEE_CEILING,
};
use btc_ckb_cell_rules::{check_plain_output, require_input_lock, sum_amounts};
use ckb_std::{
    ckb_constants::Source,
    ckb_types::{core::ScriptHashType, packed::Script, prelude::*},
    high_level::{load_cell_capacity, load_cell_data, load_input_since},
};
use molecule::prelude::Reader;

const MAX_PAYOUT_ARGS: usize = 64;
const SHANNONS_PER_BYTE: u64 = 100_000_000;

fn read(data: &[u8]) -> Result<BetDataReader<'_>> {
    let Some((&BET, packed)) = data.split_first() else {
        return Err(Error::Shape);
    };
    BetDataReader::from_slice(packed).map_err(|_| Error::Encoding)
}

pub fn place(script: &Script, type_hash: &[u8; 32]) -> Result<()> {
    let source = Source::GroupOutput;
    let mut index = 0;
    while let Some(data) = optional(load_cell_data(index, source))? {
        let bet = read(&data)?;
        let stake: u64 = bet.stake().unpack();
        let payout = bet.payout_lock();
        if !ScriptHashType::verify_value(payout.hash_type().into()) {
            return Err(Error::Encoding);
        }
        let args_len = payout.args().raw_data().len();
        if stake == 0 || args_len > MAX_PAYOUT_ARGS {
            return Err(Error::Bet);
        }
        let refund = config::absolute(bet.refund_after().unpack())?;
        let open_refund = config::absolute(bet.open_refund_after().unpack())?;
        if open_refund < refund {
            return Err(Error::Since);
        }

        // An empty, untyped payout occupies its capacity field, code hash, hash type and args.
        let empty_payout = (8 + 32 + 1 + args_len as u64) * SHANNONS_PER_BYTE;
        let minimum = sum_amounts([stake, empty_payout, FEE_CEILING]).ok_or(Error::Capacity)?;
        if load_cell_capacity(index, source)? < minimum {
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
    while let Some(data) = optional(load_cell_data(index, source))? {
        let bet = read(&data)?;
        let since = config::absolute(load_input_since(index, source)?)?;
        if since < config::absolute(bet.refund_after().unpack())? {
            return Err(Error::Since);
        }
        let payout = ckb_hash::blake2b_256(bet.payout_lock().as_slice());
        if since < config::absolute(bet.open_refund_after().unpack())? {
            require_input_lock(&payout)?;
        }
        let minimum = load_cell_capacity(index, source)?
            .checked_sub(FEE_CEILING)
            .ok_or(Error::Capacity)?;
        // Bet group ordinal j is paid by absolute transaction output j.
        check_plain_output(index, &payout, minimum)?;
        index += 1;
    }
    Ok(())
}
