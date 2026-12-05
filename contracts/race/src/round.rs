use crate::{config, same_program, wire::RoundData, Error, Result};
use btc_ckb_cell_rules::{require_input_lock, sum_amounts};
use ckb_std::{
    ckb_constants::Source,
    ckb_types::{packed::Script, prelude::*},
    high_level::{
        load_cell_capacity, load_cell_data, load_cell_lock, load_cell_occupied_capacity,
        load_input_out_point, load_input_since, load_witness_args,
    },
};
use molecule::prelude::Entity;

fn read(index: usize, source: Source) -> Result<RoundData> {
    let data = load_cell_data(index, source)?;
    let Some((&1, packed)) = data.split_first() else {
        return Err(Error::Shape);
    };
    RoundData::from_slice(packed).map_err(|_| Error::Encoding)
}

pub fn open(
    script: &Script,
    type_hash: &[u8; 32],
    round_id: &[u8; 32],
    index: usize,
) -> Result<()> {
    let round = read(index, Source::Output)?;
    let paid: u64 = round.comp_paid().unpack();
    if u8::from(round.phase()) != 0
        || !round.bets().is_empty()
        || paid != 0
        || round.seal_ref().to_opt().is_some()
    {
        return Err(Error::Shape);
    }
    let first = load_input_out_point(0, Source::Input)?;
    let mut hash = ckb_hash::new_blake2b();
    hash.update(first.as_slice());
    hash.update(&(index as u64).to_le_bytes());
    let mut expected = [0u8; 32];
    hash.finalize(&mut expected);
    if &expected != round_id {
        return Err(Error::RoundId);
    }
    let lock = load_cell_lock(index, Source::Output)?;
    if !same_program(script, &lock) || lock.args().raw_data().as_ref() != type_hash {
        return Err(Error::Proxy);
    }

    let cfg = round.config();
    config::check(&cfg)?;
    let witness = load_witness_args(index, Source::Output)?
        .output_type()
        .to_opt()
        .ok_or(Error::Map)?;
    config::check_map(&cfg, &witness.raw_data())?;
    let fee: u64 = cfg.max_fee().unpack();
    let needed = sum_amounts([
        load_cell_occupied_capacity(index, Source::Output)?,
        cfg.deposit().unpack(),
        fee,
        fee,
    ])
    .ok_or(Error::Capacity)?;
    if load_cell_capacity(index, Source::Output)? < needed {
        return Err(Error::Capacity);
    }
    require_input_lock(&ckb_hash::blake2b_256(cfg.operator_lock().as_slice()))?;
    Ok(())
}

pub fn cancel() -> Result<()> {
    let round = read(0, Source::GroupInput)?;
    if u8::from(round.phase()) != 0 || !round.bets().is_empty() {
        return Err(Error::Shape);
    }
    let cfg = round.config();
    let since = config::absolute(load_input_since(0, Source::GroupInput)?)?;
    if since < config::absolute(cfg.result_deadline().unpack())? {
        return Err(Error::Since);
    }
    require_input_lock(&ckb_hash::blake2b_256(cfg.operator_lock().as_slice()))?;
    Ok(())
}
