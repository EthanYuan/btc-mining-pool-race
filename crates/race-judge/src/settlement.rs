//! Integer amounts for a validated, nonempty current roster. This module
//! cannot verify inclusion, bind a CKB output or authorize a state transition.
use alloc::vec::Vec;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Bet {
    pub choice: u8,
    pub stake: u64,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Outcome {
    Paid,
    Carried,
    Refunded,
}

#[derive(Debug, PartialEq, Eq)]
pub struct Distribution {
    pub outcome: Outcome,
    /// Each pair contains the original roster index and an amount in shannons.
    pub payouts: Vec<(usize, u64)>,
    pub carry: u64,
    pub fee: u64,
}

/// A verified miss refunds the current period. Never pass missing evidence
/// as a miss. The timeout path must establish its own eligibility on chain.
pub fn settle(
    history: u64,
    bets: &[Bet],
    matched: Option<u8>,
    rake_bps: u16,
) -> Option<Distribution> {
    if bets.is_empty() || bets.len() > 2000 || rake_bps > 1000 {
        return None;
    }
    let mut pot = history;
    let mut winning = 0u64;
    for bet in bets {
        if bet.stake == 0 {
            return None;
        }
        pot = pot.checked_add(bet.stake)?;
        if Some(bet.choice) == matched {
            winning = winning.checked_add(bet.stake)?;
        }
    }
    let Some(choice) = matched else {
        return Some(Distribution {
            outcome: Outcome::Refunded,
            payouts: bets.iter().enumerate().map(|(i, b)| (i, b.stake)).collect(),
            carry: history,
            fee: 0,
        });
    };
    if winning == 0 {
        return Some(Distribution {
            outcome: Outcome::Carried,
            payouts: Vec::new(),
            carry: pot,
            fee: 0,
        });
    }
    let fee = u64::try_from(u128::from(pot) * u128::from(rake_bps) / 10_000).ok()?;
    let net = pot.checked_sub(fee)?;
    let mut left = net;
    let mut payouts = Vec::new();
    for (i, b) in bets.iter().enumerate().filter(|(_, b)| b.choice == choice) {
        let share =
            u64::try_from(u128::from(net) * u128::from(b.stake) / u128::from(winning)).ok()?;
        left = left.checked_sub(share)?;
        payouts.push((i, share));
    }
    for (_, value) in payouts.get_mut(..usize::try_from(left).ok()?)? {
        *value = value.checked_add(1)?;
    }
    Some(Distribution {
        outcome: Outcome::Paid,
        payouts,
        carry: 0,
        fee,
    })
}
