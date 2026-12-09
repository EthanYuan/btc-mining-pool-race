#![no_std]
#![no_main]

use btc_ckb_cell_rules::{check_other_inputs, Error as CellRuleError};
use ckb_std::{
    ckb_constants::Source,
    ckb_types::{packed::Script, prelude::*},
    default_alloc, entry,
    error::SysError,
    high_level::{
        load_cell_capacity, load_cell_lock, load_cell_lock_hash, load_cell_type,
        load_cell_type_hash, load_script, load_script_hash,
    },
};

mod bet;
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
// Allow simultaneous input and output buffers for full current-period rosters.
default_alloc!(4_096, 2_097_152, 64);

const ROUND: u8 = 1;
const BET: u8 = 2;

#[repr(i8)]
#[derive(Clone, Copy)]
enum Error {
    Read = 1,
    Encoding,
    Shape,
    PoolId,
    Proxy,
    Config,
    Map,
    Capacity,
    Since,
    OtherRound,
    Bet,
    ForeignTypedInput = 41,
    MissingAuthorization = 42,
    WrongOutputLock = 43,
    WrongOutputContent = 44,
    InsufficientPayout = 45,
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
            CellRuleError::MissingAuthorizingInput => Self::MissingAuthorization,
            CellRuleError::WrongOutputLock => Self::WrongOutputLock,
            CellRuleError::WrongOutputContent => Self::WrongOutputContent,
            CellRuleError::InsufficientCapacity => Self::InsufficientPayout,
            CellRuleError::Read => Self::Read,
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

fn check_output_proxy(script: &Script, type_hash: &[u8; 32], index: usize) -> Result<()> {
    let lock = load_cell_lock(index, Source::GroupOutput)?;
    if !same_program(script, &lock) || lock.args().raw_data().as_ref() != type_hash {
        return Err(Error::Proxy);
    }
    Ok(())
}

fn first_kind(source: Source) -> Result<Option<u8>> {
    let mut tag = [0u8; 1];
    match ckb_std::syscalls::load_cell_data(&mut tag, 0, 0, source) {
        Ok(0) => Err(Error::Shape),
        Ok(_) | Err(SysError::LengthNotEnough(_)) => Ok(Some(tag[0])),
        Err(SysError::IndexOutOfBound) => Ok(None),
        Err(error) => Err(error.into()),
    }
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
    let mut first_output = None;
    let mut index = 0;
    while let Some(ty) = optional(load_cell_type(index, Source::Output))? {
        if let Some(ty) = ty.filter(|ty| same_program(ty, &script)) {
            if ty.args().raw_data().as_ref() != args {
                return Err(Error::OtherRound);
            }
            first_output.get_or_insert(index);
        }
        index += 1;
    }
    match (first_kind(Source::GroupInput)?, first_output) {
        (None, Some(index)) => match first_kind(Source::GroupOutput)? {
            Some(ROUND) if optional(load_cell_capacity(1, Source::GroupOutput))?.is_none() => {
                round::open(&script, &script_hash, &args, index)
            }
            Some(BET) => bet::place(&script, &script_hash),
            _ => Err(Error::Shape),
        },
        (Some(ROUND), Some(index))
            if optional(load_cell_capacity(1, Source::GroupInput))?.is_none()
                && optional(load_cell_capacity(1, Source::GroupOutput))?.is_none() =>
        {
            round::transition(&script, &script_hash, index)
        }
        (Some(ROUND), None) if optional(load_cell_capacity(1, Source::GroupInput))?.is_none() => {
            round::cancel()
        }
        (Some(BET), None) => bet::refund(),
        _ => Err(Error::Shape),
    }
}
