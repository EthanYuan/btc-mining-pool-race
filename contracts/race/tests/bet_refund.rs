mod common;

use ckb_testtool::{
    builtin::ALWAYS_SUCCESS,
    ckb_types::{
        bytes::Bytes,
        core::{Capacity, ScriptHashType, TransactionBuilder, TransactionView},
        packed::*,
        prelude::*,
    },
    context::Context,
};
use common::{table, typed, verify};

const CKB: u64 = 100_000_000;
const BET_CAPACITY: u64 = 400 * CKB;
const ABS: u64 = 0x4000_0000_0000_0000;
const REFUND: u64 = ABS | 2_200;

type Cell = (CellOutput, Bytes);

#[derive(Clone)]
struct Bet {
    choice: u8,
    period: u64,
    refund_after: u64,
    payout: Script,
}

impl Bet {
    fn new(payout: &Script) -> Self {
        Self {
            choice: 1,
            period: 1,
            refund_after: REFUND,
            payout: payout.clone(),
        }
    }

    fn cell(&self, race: &Script, capacity: u64) -> Cell {
        let mut data = vec![2];
        let mut terms = self.period.to_le_bytes().to_vec();
        terms.push(self.choice);
        terms.extend(self.refund_after.to_le_bytes());
        data.extend(table(&[terms, self.payout.as_slice().to_vec()]));
        let proxy = race
            .clone()
            .as_builder()
            .args(race.calc_script_hash().as_bytes().pack())
            .build();
        (typed(&proxy, Some(race.clone()), capacity), data.into())
    }
}

fn cash(lock: &Script, capacity: u64) -> Cell {
    (typed(lock, None, capacity), Bytes::new())
}

struct Fixture {
    ctx: Context,
    race: Script,
    alice: Script,
    bob: Script,
    sponsor: Script,
}

impl Fixture {
    fn new() -> Self {
        let mut ctx = Context::default();
        let binary = std::env::var_os("RACE_CONTRACT_ELF").expect("run make check");
        let code = ctx.deploy_cell(std::fs::read(binary).unwrap().into());
        let builtin = ctx.deploy_cell(ALWAYS_SUCCESS.clone());
        let mut script = |point, args| {
            ctx.build_script_with_hash_type(point, ScriptHashType::Data2, args)
                .unwrap()
        };
        let race = script(&code, Bytes::from(vec![0x12; 32]));
        let alice = script(&builtin, Bytes::from(vec![0xa1; 20]));
        let bob = script(&builtin, Bytes::from(vec![0xb2; 20]));
        let sponsor = script(&builtin, Bytes::from(vec![0xc3; 20]));
        Self {
            ctx,
            race,
            alice,
            bob,
            sponsor,
        }
    }

    fn input(&mut self, cell: Cell) -> CellInput {
        CellInput::new(self.ctx.create_cell(cell.0, cell.1), 0)
    }

    fn check(&mut self, inputs: &[CellInput], outputs: Vec<Cell>) -> Result<TransactionView, i8> {
        let mut tx = TransactionBuilder::default().inputs(inputs.iter().cloned());
        for (output, data) in outputs {
            tx = tx.output(output).output_data(data.pack());
        }
        let tx = self.ctx.complete_tx(tx.build());
        verify(&self.ctx, &tx)?;
        Ok(tx)
    }

    fn place(&mut self, outputs: Vec<Cell>) -> Result<TransactionView, i8> {
        let funding = outputs
            .iter()
            .map(|(out, _)| Unpack::<u64>::unpack(&out.capacity()))
            .sum();
        let input = self.input(cash(&self.alice, funding));
        self.check(&[input], outputs)
    }

    // Spend the exact output verified by the placement, including its transaction hash.
    fn placed_input(&mut self, tx: &TransactionView, index: u32, since: u64) -> CellInput {
        let point = OutPoint::new(tx.hash(), index);
        self.ctx.create_cell_with_out_point(
            point.clone(),
            tx.output(index as usize).unwrap(),
            tx.outputs_data().get(index as usize).unwrap().raw_data(),
        );
        CellInput::new(point, since)
    }
}

#[test]
fn r_37_r_136_capacity_is_the_stake_including_the_largest_payout_lock() {
    let mut f = Fixture::new();
    for args_len in [0, 20, 64] {
        let payout = f
            .alice
            .clone()
            .as_builder()
            .args(Bytes::from(vec![7; args_len]).pack())
            .build();
        let bet = Bet::new(&payout);
        let exact = 300 * CKB;
        let (cell, data) = bet.cell(&f.race, exact);
        assert_eq!(
            cell.occupied_capacity(Capacity::bytes(data.len()).unwrap())
                .unwrap()
                .as_u64(),
            (221 + args_len as u64) * CKB
        );
        f.place(vec![(cell, data)]).unwrap();
        f.place(vec![bet.cell(&f.race, exact + 1)]).unwrap();
        assert_eq!(f.place(vec![bet.cell(&f.race, exact - 1)]).unwrap_err(), 8);
    }

    let normal = Bet::new(&f.alice);
    let valid = normal.cell(&f.race, BET_CAPACITY);
    let mut invalid = normal.clone();
    invalid.period = 0;
    assert!(f.place(vec![invalid.cell(&f.race, BET_CAPACITY)]).is_err());
    assert!(f
        .place(vec![valid.clone(), invalid.cell(&f.race, BET_CAPACITY)])
        .is_err());
    invalid.period = 2;
    assert!(f
        .place(vec![valid.clone(), invalid.cell(&f.race, BET_CAPACITY)])
        .is_err());
    let mut legacy = vec![2];
    legacy.extend(table(&[
        vec![1],
        (300 * CKB).to_le_bytes().to_vec(),
        REFUND.to_le_bytes().to_vec(),
        (ABS | 10_000).to_le_bytes().to_vec(),
        f.alice.as_slice().to_vec(),
    ]));
    assert!(f.place(vec![(valid.0.clone(), legacy.into())]).is_err());
    invalid = normal;
    invalid.payout = f
        .alice
        .clone()
        .as_builder()
        .args(Bytes::from(vec![7; 65]).pack())
        .build();
    assert!(f
        .place(vec![valid, invalid.cell(&f.race, BET_CAPACITY)])
        .is_err());
}

#[test]
fn bet_placement_checks_one_clock_and_defers_round_eligibility_to_collection() {
    let mut f = Fixture::new();
    let mut bet = Bet::new(&f.alice);
    bet.choice = u8::MAX;
    bet.period = 2;
    f.place(vec![
        cash(&f.sponsor, 100 * CKB),
        bet.cell(&f.race, BET_CAPACITY),
    ])
    .unwrap();
    for refund in [2_200, REFUND | (1 << 63), REFUND | (1 << 56)] {
        bet.refund_after = refund;
        assert!(f.place(vec![bet.cell(&f.race, BET_CAPACITY)]).is_err());
    }
}

#[test]
fn payout_hash_type_must_be_supported_by_ckb_outputs() {
    let mut f = Fixture::new();
    let first = Bet::new(&f.alice).cell(&f.race, BET_CAPACITY);
    for hash_type in 0u8..=u8::MAX {
        let payout = f
            .alice
            .clone()
            .as_builder()
            .hash_type(hash_type.into())
            .build();
        let second = Bet::new(&payout).cell(&f.race, BET_CAPACITY);
        let error = f.place(vec![first.clone(), second]).err();
        // A single unpayable entry would prevent the whole roster from exiting.
        let expected = match hash_type {
            0 | 1 | 2 | 4 => None,
            _ => Some(2),
        };
        assert_eq!(error, expected, "payout hash type {hash_type}");
    }
}

#[test]
fn all_placed_bets_use_the_round_proxy_and_the_published_wire_format() {
    let mut f = Fixture::new();
    let valid = Bet::new(&f.alice).cell(&f.race, BET_CAPACITY);
    let proxy = valid.0.lock();
    for wrong in [
        f.alice.clone().as_builder().args(proxy.args()).build(),
        proxy
            .clone()
            .as_builder()
            .hash_type(ScriptHashType::Data1.into())
            .build(),
        proxy
            .as_builder()
            .args(Bytes::from(vec![1; 32]).pack())
            .build(),
    ] {
        let bad = (
            valid.0.clone().as_builder().lock(wrong).build(),
            valid.1.clone(),
        );
        assert_eq!(f.place(vec![valid.clone(), bad]).unwrap_err(), 5);
    }
    let mut other_kind = valid.1.to_vec();
    other_kind[0] = 3;
    for data in [
        Bytes::from(other_kind),
        Bytes::new(),
        Bytes::from_static(&[2, 0]),
        Bytes::from_static(&[1]),
        Bytes::from_static(&[3]),
    ] {
        assert!(f
            .place(vec![valid.clone(), (valid.0.clone(), data)])
            .is_err());
    }
}

#[test]
fn r_40_r_41_r_70_owner_recovers_the_placed_capacity_at_the_deadline() {
    let mut f = Fixture::new();
    let bet = Bet::new(&f.alice);
    let tx = f
        .place(vec![
            cash(&f.alice, 100 * CKB),
            bet.cell(&f.race, BET_CAPACITY),
        ])
        .unwrap();
    let auth = f.placed_input(&tx, 0, 0);
    let input = f.placed_input(&tx, 1, REFUND);
    let payouts = vec![cash(&f.alice, BET_CAPACITY), cash(&f.alice, 100 * CKB)];
    f.check(&[auth.clone(), input.clone()], payouts.clone())
        .unwrap();

    for since in [REFUND - 1, REFUND | (1 << 63), REFUND | (1 << 56), 2_200] {
        let early = input.clone().as_builder().since(since.pack()).build();
        assert_eq!(
            f.check(&[auth.clone(), early], payouts.clone())
                .unwrap_err(),
            9
        );
    }
    let rollover = bet.cell(&f.race, BET_CAPACITY);
    assert!(f.check(&[input, auth], vec![rollover]).is_err());
}

#[test]
fn r_84_r_85_anyone_can_refund_at_the_single_deadline() {
    let mut f = Fixture::new();
    let bet = Bet::new(&f.alice);
    let tx = f.place(vec![bet.cell(&f.race, BET_CAPACITY)]).unwrap();
    let sponsor = f.input(cash(&f.sponsor, 100 * CKB));
    let early = f.placed_input(&tx, 0, REFUND - 1);
    let payouts = vec![cash(&f.alice, BET_CAPACITY), cash(&f.sponsor, 100 * CKB)];
    assert_eq!(
        f.check(&[sponsor.clone(), early.clone()], payouts.clone())
            .unwrap_err(),
        9
    );
    let mature = early.as_builder().since(REFUND.pack()).build();
    f.check(&[sponsor, mature], payouts).unwrap();
}

#[test]
fn r_42_each_bet_has_its_own_plain_payout_at_the_group_ordinal() {
    let mut f = Fixture::new();
    let alice = Bet::new(&f.alice).cell(&f.race, BET_CAPACITY);
    let bob = Bet::new(&f.bob).cell(&f.race, BET_CAPACITY + CKB);
    let tx = f
        .place(vec![alice.clone(), cash(&f.sponsor, 100 * CKB), bob, alice])
        .unwrap();
    let sponsor = f.placed_input(&tx, 1, 0);
    let first = f.placed_input(&tx, 0, REFUND);
    let second = f.placed_input(&tx, 2, REFUND);
    let third = f.placed_input(&tx, 3, REFUND);
    let auth = f.input(cash(&f.bob, 100 * CKB));
    let inputs = [first, sponsor, second, third, auth];
    let owed = BET_CAPACITY;
    let outputs = vec![
        cash(&f.alice, owed),
        cash(&f.bob, owed + CKB),
        cash(&f.alice, owed),
        cash(&f.sponsor, 100 * CKB),
        cash(&f.bob, 100 * CKB),
    ];
    f.check(&inputs, outputs.clone()).unwrap();
    f.check(&inputs[..4], outputs[..3].to_vec()).unwrap();

    for (replacement, expected) in [
        (cash(&f.alice, owed + CKB), 43),
        (cash(&f.bob, owed + CKB - 1), 45),
        (
            (
                typed(&f.bob, Some(f.sponsor.clone()), owed + CKB),
                Bytes::new(),
            ),
            44,
        ),
        (
            (typed(&f.bob, None, owed + CKB), Bytes::from_static(b"x")),
            44,
        ),
    ] {
        let mut bad = outputs.clone();
        bad[1] = replacement;
        assert_eq!(f.check(&inputs, bad).unwrap_err(), expected);
    }
    assert!(f.check(&inputs, outputs[..2].to_vec()).is_err());
}

#[test]
fn r_82_r_83_even_fully_funded_refunds_keep_each_round_separate() {
    let mut f = Fixture::new();
    let other = f
        .race
        .clone()
        .as_builder()
        .args(Bytes::from(vec![0x33; 32]).pack())
        .build();
    let bet = Bet::new(&f.alice);
    let this_round = bet.cell(&f.race, BET_CAPACITY);
    let other_round = bet.cell(&other, BET_CAPACITY);
    assert!(f
        .place(vec![this_round.clone(), other_round.clone()])
        .is_err());
    let tx_a = f.place(vec![this_round]).unwrap();
    let tx_b = f.place(vec![other_round]).unwrap();
    let a = f.placed_input(&tx_a, 0, REFUND);
    let b = f.placed_input(&tx_b, 0, REFUND);
    let payout = cash(&f.alice, BET_CAPACITY);
    f.check(std::slice::from_ref(&a), vec![payout.clone()])
        .unwrap();
    f.check(std::slice::from_ref(&b), vec![payout.clone()])
        .unwrap();
    assert_eq!(
        f.check(&[a.clone(), b], vec![payout.clone(), payout.clone()])
            .unwrap_err(),
        41
    );
    let foreign = f.input((
        typed(&f.sponsor, Some(f.bob.clone()), 300 * CKB),
        Bytes::new(),
    ));
    assert_eq!(f.check(&[foreign, a], vec![payout]).unwrap_err(), 41);
}

#[test]
fn r_124_public_refunds_cannot_mix_periods_even_with_full_payouts() {
    let mut f = Fixture::new();
    let mut bet = Bet::new(&f.alice);
    let first = f.place(vec![bet.cell(&f.race, BET_CAPACITY)]).unwrap();
    bet.period = 2;
    let next = f.place(vec![bet.cell(&f.race, BET_CAPACITY)]).unwrap();
    let a = f.placed_input(&first, 0, REFUND);
    let b = f.placed_input(&next, 0, REFUND);
    assert!(f
        .check(
            &[a, b],
            vec![cash(&f.alice, BET_CAPACITY), cash(&f.alice, BET_CAPACITY)]
        )
        .is_err());
}
