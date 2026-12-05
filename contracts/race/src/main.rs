#![no_std]
#![no_main]

use btc_ckb_cell_rules::{check_other_inputs, Error as CellRuleError};
use ckb_std::{
    ckb_constants::Source,
    ckb_types::{packed::Script, prelude::*},
    default_alloc, entry,
    error::SysError,
    high_level::{
        load_cell_capacity, load_cell_lock_hash, load_cell_type, load_cell_type_hash, load_script,
        load_script_hash,
    },
};

mod config;
mod round;
mod blockchain {
    pub use ckb_std::ckb_types::packed::*;
}
#[allow(dead_code, clippy::all)]
mod wire {
    include!(concat!(env!("OUT_DIR"), "/race.rs"));
}
include!(concat!(env!("OUT_DIR"), "/fee.rs"));

entry!(main);
default_alloc!();

#[repr(i8)]
#[derive(Clone, Copy)]
enum Error {
    Read = 1,
    Encoding,
    Shape,
    RoundId,
    Proxy,
    Config,
    Map,
    Capacity,
    Since,
    OtherRound,
    ForeignTypedInput = 41,
    MissingOperator = 42,
}
impl From<SysError> for Error {
    fn from(_: SysError) -> Self {
        Self::Read
    }
}
impl From<CellRuleError> for Error {
    fn from(error: CellRuleError) -> Self {
        match error {
            CellRuleError::ForeignTypedInput => Self::ForeignTypedInput,
            CellRuleError::MissingAuthorizingInput => Self::MissingOperator,
            _ => Self::Read,
        }
    }
}
type Result<T> = core::result::Result<T, Error>;

fn main() -> i8 {
    match validate() {
        Ok(()) => 0,
        Err(error) => error as i8,
    }
}

fn optional<T>(value: core::result::Result<T, SysError>) -> Result<Option<T>> {
    match value {
        Ok(value) => Ok(Some(value)),
        Err(SysError::IndexOutOfBound) => Ok(None),
        Err(error) => Err(error.into()),
    }
}

fn same_program(a: &Script, b: &Script) -> bool {
    a.code_hash().as_slice() == b.code_hash().as_slice() && a.hash_type() == b.hash_type()
}

fn validate() -> Result<()> {
    let script = load_script()?;
    let script_hash = load_script_hash()?;
    let args: [u8; 32] = script
        .args()
        .raw_data()
        .as_ref()
        .try_into()
        .map_err(|_| Error::Encoding)?;
    if optional(load_cell_lock_hash(0, Source::GroupInput))? == Some(script_hash) {
        // Every input sharing this proxy lock must belong to the type in its args.
        let mut index = 0;
        while let Some(actual) = optional(load_cell_type_hash(index, Source::GroupInput))? {
            if actual != Some(args) {
                return Err(Error::Proxy);
            }
            index += 1;
        }
        return Ok(());
    }
    check_other_inputs(|_, hash| hash == &script_hash)?;
    let mut output = None;
    let mut index = 0;
    while let Some(ty) = optional(load_cell_type(index, Source::Output))? {
        if let Some(ty) = ty.filter(|ty| same_program(ty, &script)) {
            if ty.args().raw_data().as_ref() != args {
                return Err(Error::OtherRound);
            }
            if output.replace(index).is_some() {
                return Err(Error::Shape);
            }
        }
        index += 1;
    }
    let has_input = optional(load_cell_capacity(0, Source::GroupInput))?.is_some();
    match (has_input, output) {
        (false, Some(index)) => round::open(&script, &script_hash, &args, index),
        (true, None) if optional(load_cell_capacity(1, Source::GroupInput))?.is_none() => {
            round::cancel()
        }
        _ => Err(Error::Shape),
    }
}
