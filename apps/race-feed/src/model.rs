use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Bet {
    pub pool: String,
    pub period: String,
    pub point: String,
    pub height: u64,
    pub time_ms: u64,
    pub lock_hash: String,
    pub payout: String,
    pub choice: u8,
    pub stake: u64,
    pub refund_after: u64,
}
#[derive(Debug)]
pub struct Change<'a> {
    pub height: u64,
    pub tx: &'a str,
    pub state: &'a str,
    pub output: Option<usize>,
    pub paid: Option<u64>,
}
impl<'a> Change<'a> {
    pub fn new(height: u64, tx: &'a str, state: &'a str) -> Self {
        Self {
            height,
            tx,
            state,
            output: None,
            paid: None,
        }
    }
}
pub fn hex0(data: impl AsRef<[u8]>) -> String {
    format!("0x{}", hex::encode(data))
}
pub fn digest(data: impl AsRef<[u8]>) -> String {
    hex0(ckb_hash::blake2b_256(data))
}
