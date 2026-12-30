use anyhow::{ensure, Result};
use serde_json::{json, Value};
pub mod bitcoin_feed;
pub mod cache;
pub mod chain;
#[cfg(test)]
mod chain_tests;
pub mod decode;
pub mod model;
#[cfg(test)]
mod tests;

fn main() -> Result<()> {
    let path = std::env::args()
        .nth(1)
        .ok_or_else(|| anyhow::anyhow!("race-feed CACHE.sqlite"))?;
    let db = cache::open(&path)?;
    println!("{}", serde_json::to_string(&cache::latest(&db)?)?);
    Ok(())
}
