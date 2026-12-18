mod common;
use ckb_testtool::{
    builtin::ALWAYS_SUCCESS,
    ckb_hash::blake2b_256,
    ckb_types::{
        bytes::Bytes,
        core::{Capacity, ScriptHashType, TransactionBuilder},
        packed::*,
        prelude::*,
    },
    context::Context,
};
use common::{table, typed, verify};

const ABS: u64 = 0x4000_0000_0000_0000;
const REL: u64 = 0xc000_0000_0000_0000;
const RESULT: u64 = 10_000;
const FEE: u64 = 1_000_000;
const FUNDING: u64 = 200_000_000_000;

fn blob(data: &[u8]) -> Vec<u8> {
    let mut out = (data.len() as u32).to_le_bytes().to_vec();
    out.extend(data);
    out
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Change {
    None,
    MissingOperator,
    ForeignTypedInput,
    CrossRoundOutput,
    WrongId,
    BadProxy,
    BadProxyArgs,
    BadProxyHashType,
    DuplicateRound,
    Nonempty,
    WithBet,
    Early,
    RelativeSince,
    ReservedSince,
    Unfunded,
    MapHash,
    MapCount,
    EmptyPool,
    RepeatedScript,
    OversizeMap,
    FullField,
    Phase,
    SealRef,
    WitnessIndex,
    WitnessKind,
    BadConfig(usize),
    NotRound,
    WithGroupOutput,
    Lifecycle,
    WrongPeriod,
    OpenHeight,
    FakeCarry,
    Ready,
    EmptyReady,
    Resume(u8),
    Park(u8),
    Boundary,
    Legacy,
}

fn pool_map(change: Change) -> Vec<u8> {
    let script_a = blob(&[0x51]);
    let script_b = if change == Change::RepeatedScript {
        script_a.clone()
    } else {
        blob(&[0x52])
    };
    let name = if change == Change::OversizeMap {
        blob(&vec![0; 4096])
    } else {
        blob(&[])
    };
    let rule = |scripts: Vec<Vec<u8>>| table(&[name.clone(), table(&[]), table(&scripts)]);
    let mut pools = vec![rule(vec![script_a])];
    if change != Change::MapCount {
        pools.push(rule(if change == Change::EmptyPool {
            vec![]
        } else {
            vec![script_b]
        }));
    }
    if change == Change::FullField {
        pools = (0..32)
            .map(|i| {
                let mut script = vec![0x51, 0x20];
                script.extend([i; 32]);
                rule(vec![blob(&script)])
            })
            .collect();
    }
    table(&pools)
}

fn round_data(operator: &Script, map: &[u8], change: Change) -> Vec<u8> {
    let u64v = |n: u64| n.to_le_bytes().to_vec();
    let u16v = |n: u16| n.to_le_bytes().to_vec();
    let mut config = vec![
        vec![4],
        vec![0x20; 32],
        800_000u32.to_le_bytes().to_vec(),
        vec![6],
        vec![5],
        blake2b_256(map).to_vec(),
        vec![2],
        u64v(30_000_000_000),
        u16v(2),
        u64v(1_000),
        u64v(ABS | 2_200),
        u64v(ABS | RESULT),
        u64v(REL | 7_200),
        u64v(FEE),
        u16v(200),
        operator.as_slice().to_vec(),
    ];
    if change == Change::FullField {
        config[6] = vec![32];
    }
    if change == Change::Boundary {
        config[2] = (u32::MAX - 5).to_le_bytes().to_vec();
    }
    if change == Change::MapHash {
        config[5][0] ^= 1;
    }
    if let Change::BadConfig(case) = change {
        match case {
            0 => config[6] = vec![1],
            1 => config[6] = vec![33],
            2 => config[8] = u16v(0),
            3 => config[8] = u16v(2001),
            4 => config[3] = vec![5],
            5 => config[7] = u64v(29_999_999_999),
            6 => config[10] = u64v(REL | 2_200),
            7 => config[10] = u64v(ABS | 2_199),
            8 => config[11] = u64v(ABS | 2_200),
            9 => config[11] = u64v(ABS | (2_200 + 604_801)),
            10 => config[11] = u64v(REL | RESULT),
            11 => config[12] = u64v(ABS | 7_200),
            12 => config[12] = u64v(REL | 86_401),
            13 => config[14] = u16v(1001),
            14 => config[13] = u64v(FEE + 1),
            15 => config[0] = vec![3],
            16 => config[4] = vec![4],
            17 => config[2] = (u32::MAX - 4).to_le_bytes().to_vec(),
            18 => config[9] = u64v(u64::MAX),
            _ => unreachable!(),
        }
    }
    let mut nums = vec![0];
    nums.extend(u64v(30_000_000_000));
    nums.extend(u64v(42));
    let bet = table(&[nums, operator.as_slice().to_vec()]);
    let carry = match change {
        Change::Resume(2) | Change::Park(4) => u64v(30_000_000_001),
        Change::Resume(3 | 11 | 12) => u64v(0),
        Change::Resume(13) | Change::Park(10) => u64v(29_999_999_999),
        Change::Ready | Change::FakeCarry | Change::Resume(_) | Change::Park(_) => {
            u64v(30_000_000_000)
        }
        Change::Legacy => table(&[]),
        _ => u64v(0),
    };
    if let Change::Resume(which) = change {
        config[2] = (if which == 4 { 800_000u32 } else { 800_001 })
            .to_le_bytes()
            .to_vec();
        if which == 5 {
            config[14] = u16v(201);
        }
        if which == 6 {
            config[8] = u16v(3);
        }
        if which == 7 {
            config[11] = u64v(ABS | (RESULT + 86_401));
        }
    }
    let bets = if change == Change::Nonempty {
        table(&[bet])
    } else {
        table(&[])
    };
    let seal = if change == Change::SealRef {
        vec![0; 68]
    } else {
        vec![]
    };
    let mut data = vec![if change == Change::NotRound { 2 } else { 1 }];
    data.extend(table(&[
        vec![match change {
            Change::EmptyReady | Change::Ready | Change::Park(_) => 3,
            Change::Phase => 1,
            _ => 0,
        }],
        u64v(match change {
            Change::Resume(1) | Change::Park(5) => 3,
            Change::Resume(_) | Change::WrongPeriod => 2,
            _ => 1,
        }),
        u64v(u64::from(change == Change::OpenHeight)),
        carry,
        table(&config),
        bets,
        seal,
    ]));
    data
}

fn execute(open: bool, change: Change) -> Result<u64, i8> {
    let mut ctx = Context::default();
    let elf =
        std::env::var_os("RACE_CONTRACT_ELF").expect("run make check to build the race contract");
    let code = ctx.deploy_cell(std::fs::read(elf).unwrap().into());
    let builtin = ctx.deploy_cell(ALWAYS_SUCCESS.clone());
    let operator = ctx
        .build_script_with_hash_type(
            &builtin,
            ScriptHashType::Data2,
            Bytes::from_static(b"operator"),
        )
        .unwrap();
    let funder = ctx
        .build_script_with_hash_type(
            &builtin,
            ScriptHashType::Data2,
            Bytes::from_static(b"sponsor"),
        )
        .unwrap();
    let funding = ctx.create_cell(typed(&funder, None, FUNDING * 2), Bytes::new());
    let mut preimage = funding.as_slice().to_vec();
    preimage.extend(1u64.to_le_bytes()); // The round occupies absolute output 1.
    let mut id = blake2b_256(preimage);
    if change == Change::WrongId {
        id[0] ^= 1;
    }
    let race = ctx
        .build_script_with_hash_type(&code, ScriptHashType::Data2, Bytes::copy_from_slice(&id))
        .unwrap();
    let proxy = ctx
        .build_script_with_hash_type(
            &code,
            ScriptHashType::Data2,
            race.calc_script_hash().as_bytes(),
        )
        .unwrap();
    let map = pool_map(change);
    let data: Bytes = round_data(
        if matches!(change, Change::Resume(8 | 12)) {
            &funder
        } else {
            &operator
        },
        &map,
        change,
    )
    .into();
    let wrong_code = ctx
        .build_script_with_hash_type(
            &builtin,
            ScriptHashType::Data2,
            race.calc_script_hash().as_bytes(),
        )
        .unwrap();
    let wrong_hash_type = ctx
        .build_script_with_hash_type(
            &code,
            ScriptHashType::Data1,
            race.calc_script_hash().as_bytes(),
        )
        .unwrap();
    let wrong_proxy = ctx
        .build_script_with_hash_type(&code, ScriptHashType::Data2, Bytes::from(vec![0x75; 32]))
        .unwrap();
    let round = typed(
        match change {
            Change::BadProxy => &wrong_code,
            Change::BadProxyHashType => &wrong_hash_type,
            Change::BadProxyArgs => &wrong_proxy,
            _ => &proxy,
        },
        Some(race.clone()),
        0,
    );
    let occupied = round
        .occupied_capacity(Capacity::bytes(data.len()).unwrap())
        .unwrap()
        .as_u64();
    let configured_fee = if change == Change::BadConfig(14) {
        FEE + 1
    } else {
        FEE
    };
    let historical = if matches!(change, Change::Resume(_) | Change::FakeCarry)
        && !matches!(change, Change::Resume(3 | 11 | 12))
    {
        30_000_000_000
    } else {
        0
    };
    let round = round
        .as_builder()
        .capacity(
            (occupied + 6_800_000_000 + 3 * configured_fee + historical
                - u64::from(matches!(change, Change::Unfunded | Change::Resume(9))))
            .pack(),
        )
        .build();
    let mut tx = TransactionBuilder::default()
        .input(CellInput::new_builder().previous_output(funding).build());
    if let Change::Park(case) = change {
        let expired_open = matches!(case, 1 | 2 | 6 | 7 | 9 | 10);
        let old = if expired_open {
            Change::FakeCarry
        } else {
            Change::Ready
        };
        let state = ctx.create_cell(
            typed(&proxy, Some(race.clone()), FUNDING),
            round_data(&operator, &map, old).into(),
        );
        let since = if case == 2 {
            ABS | (RESULT - 1)
        } else {
            ABS | RESULT
        };
        let mut park = TransactionBuilder::default().input(
            CellInput::new_builder()
                .previous_output(state)
                .since(since.pack())
                .build(),
        );
        let authorized = !expired_open && case != 3;
        if authorized {
            let auth = ctx.create_cell(typed(&operator, None, 10_000_000_000), Bytes::new());
            park = park.input(CellInput::new_builder().previous_output(auth).build());
        }
        let amount = if expired_open {
            FUNDING - FEE - u64::from(case == 6)
        } else {
            occupied + 30_000_000_000 - u64::from(case == 8)
        };
        let destination = if case == 7 { &wrong_proxy } else { &proxy };
        park = park
            .output(typed(destination, Some(race.clone()), amount))
            .output_data(data.pack());
        if authorized {
            park = park
                .output(typed(&operator, None, FUNDING + 10_000_000_000 - amount))
                .output_data(Bytes::new().pack());
        }
        let tx = ctx.complete_tx(park.build());
        return verify(&ctx, &tx);
    }
    if matches!(change, Change::Resume(_)) {
        let ready = ctx.create_cell(
            typed(&proxy, Some(race.clone()), FUNDING),
            round_data(
                &operator,
                &map,
                if matches!(change, Change::Resume(11 | 12)) {
                    Change::EmptyReady
                } else {
                    Change::Ready
                },
            )
            .into(),
        );
        tx = tx.input(CellInput::new_builder().previous_output(ready).build());
    }
    if !matches!(change, Change::MissingOperator | Change::Resume(10)) {
        let auth = ctx.create_cell(typed(&operator, None, 10_000_000_000), Bytes::new());
        tx = tx.input(CellInput::new_builder().previous_output(auth).build());
    }
    if change == Change::ForeignTypedInput {
        let foreign = ctx.create_cell(
            typed(&funder, Some(funder.clone()), 20_000_000_000),
            Bytes::new(),
        );
        tx = tx.input(CellInput::new_builder().previous_output(foreign).build());
    }
    tx = tx
        .output(typed(
            if open { &funder } else { &operator },
            None,
            if open {
                10_000_000_000
            } else {
                occupied + 6_800_000_000 + 3 * FEE
            },
        ))
        .output_data(Bytes::new().pack());
    if open {
        let mut union = u32::from(change == Change::WitnessKind)
            .to_le_bytes()
            .to_vec();
        union.extend(map);
        let witness = WitnessArgs::new_builder()
            .output_type(Some(Bytes::from(union)).pack())
            .build()
            .as_bytes()
            .pack();
        tx = tx.output(round.clone()).output_data(data.pack());
        if change == Change::DuplicateRound {
            tx = tx.output(round).output_data(data.pack());
        }
        tx = if change == Change::WitnessIndex {
            tx.witness(witness).witness(Bytes::new().pack())
        } else {
            tx.witness(Bytes::new().pack()).witness(witness)
        };
    } else {
        let since = match change {
            Change::Early => ABS | (RESULT - 1),
            Change::RelativeSince => REL | RESULT,
            Change::ReservedSince => ABS | (1 << 56) | RESULT,
            _ => ABS | RESULT,
        };
        let out = ctx.create_cell(round.clone(), data.clone());
        tx = tx.input(
            CellInput::new_builder()
                .previous_output(out)
                .since(since.pack())
                .build(),
        );
        if change == Change::WithBet {
            let bet = ctx.create_cell(
                typed(&proxy, Some(race.clone()), 50_000_000_000),
                Bytes::from_static(&[2]),
            );
            tx = tx.input(CellInput::new_builder().previous_output(bet).build());
        }
        if change == Change::WithGroupOutput {
            tx = tx.output(round).output_data(data.pack());
        }
    }
    if change == Change::CrossRoundOutput {
        let other = ctx
            .build_script_with_hash_type(&code, ScriptHashType::Data2, Bytes::from(vec![0x77; 32]))
            .unwrap();
        tx = tx
            .output(typed(&funder, Some(other), 30_000_000_000))
            .output_data(Bytes::new().pack());
    }
    let tx = ctx.complete_tx(tx.build());
    let cycles = verify(&ctx, &tx)?;
    if change != Change::Lifecycle {
        return Ok(cycles);
    }
    let opened = tx.outputs().get(1).unwrap();
    let deposited: u64 = opened.capacity().unpack();
    let point = OutPoint::new_builder()
        .tx_hash(tx.hash())
        .index(1u32.pack())
        .build();
    ctx.create_cell_with_out_point(
        point.clone(),
        opened,
        tx.outputs_data().get(1).unwrap().raw_data(),
    );
    let authorization = typed(&operator, None, 10_000_000_000);
    let auth = ctx.create_cell(authorization.clone(), Bytes::new());
    let cancel = TransactionBuilder::default()
        .input(
            CellInput::new_builder()
                .previous_output(point)
                .since((ABS | RESULT).pack())
                .build(),
        )
        .input(CellInput::new_builder().previous_output(auth).build())
        .output(typed(&operator, None, deposited))
        .output_data(Bytes::new().pack())
        .output(authorization)
        .output_data(Bytes::new().pack())
        .build();
    let cancel = ctx.complete_tx(cancel);
    assert_eq!(
        cancel.output(0).unwrap().lock().as_slice(),
        operator.as_slice()
    );
    let returned: u64 = cancel.output(0).unwrap().capacity().unpack();
    assert_eq!(returned, deposited);
    Ok(cycles + verify(&ctx, &cancel)?)
}

#[test]
fn r_19_vm_accepts_32_distinct_taproot_scripts_with_two_bet_seats() {
    assert_eq!(pool_map(Change::FullField).len(), 2_372);
    execute(true, Change::FullField).unwrap();
}

#[test]
fn r_93_operator_authorizes_a_sponsored_open() {
    assert!(execute(true, Change::None).is_ok());
    assert_eq!(execute(true, Change::MissingOperator), Err(42));
}
#[test]
fn r_83_funding_inputs_are_untyped_and_each_transaction_handles_one_round() {
    assert_eq!(execute(true, Change::CrossRoundOutput), Err(10));
    for open in [true, false] {
        assert_eq!(execute(open, Change::ForeignTypedInput), Err(41));
        assert!(execute(open, Change::CrossRoundOutput).is_err());
    }
}
#[test]
fn open_checks_identity_initial_state_proxy_capacity_and_pool_map() {
    for (change, code) in [
        (Change::WrongId, 4),
        (Change::BadProxy, 5),
        (Change::BadProxyArgs, 5),
        (Change::BadProxyHashType, 5),
        (Change::DuplicateRound, 3),
        (Change::Nonempty, 3),
        (Change::Phase, 3),
        (Change::SealRef, 3),
        (Change::NotRound, 2),
        (Change::Unfunded, 8),
        (Change::MapHash, 7),
        (Change::MapCount, 7),
        (Change::EmptyPool, 7),
        (Change::RepeatedScript, 7),
        (Change::OversizeMap, 7),
        (Change::WitnessIndex, 1),
        (Change::WitnessKind, 7),
    ] {
        assert_eq!(execute(true, change), Err(code));
    }
}
#[test]
fn open_checks_all_amount_and_time_boundaries() {
    for case in 0..19 {
        let code = match case {
            6 | 10 | 11 => 9,
            _ => 6,
        };
        assert_eq!(
            execute(true, Change::BadConfig(case)),
            Err(code),
            "configuration {case}"
        );
    }
}
#[test]
fn r_49_only_the_operator_cancels_an_empty_open_round_at_the_deadline() {
    assert!(execute(false, Change::None).is_ok());
    for (change, code) in [
        (Change::MissingOperator, 42),
        (Change::Early, 9),
        (Change::RelativeSince, 9),
        (Change::ReservedSince, 9),
        (Change::WithBet, 3),
        (Change::Nonempty, 3),
        (Change::Phase, 3),
        (Change::WithGroupOutput, 3),
    ] {
        assert_eq!(execute(false, change), Err(code));
    }
}

#[test]
fn r_49_the_accepted_open_output_returns_its_full_capacity_on_cancel() {
    assert!(execute(true, Change::Lifecycle).unwrap() > 0);
}

#[test]
fn proxy_lock_requires_the_pinned_type_on_every_group_input() {
    for wrong in [false, true] {
        let mut ctx = Context::default();
        let path = std::env::var_os("RACE_CONTRACT_ELF").unwrap();
        let code = ctx.deploy_cell(std::fs::read(path).unwrap().into());
        let builtin = ctx.deploy_cell(ALWAYS_SUCCESS.clone());
        let ty = ctx
            .build_script_with_hash_type(
                &builtin,
                ScriptHashType::Data2,
                Bytes::from_static(b"pinned"),
            )
            .unwrap();
        let other = ctx
            .build_script_with_hash_type(
                &builtin,
                ScriptHashType::Data2,
                Bytes::from_static(b"other"),
            )
            .unwrap();
        let proxy = ctx
            .build_script_with_hash_type(
                &code,
                ScriptHashType::Data2,
                ty.calc_script_hash().as_bytes(),
            )
            .unwrap();
        let mut tx = TransactionBuilder::default();
        for ty in [ty.clone(), if wrong { other.clone() } else { ty.clone() }] {
            let point = ctx.create_cell(typed(&proxy, Some(ty), 25_000_000_000), Bytes::new());
            tx = tx.input(CellInput::new_builder().previous_output(point).build());
        }
        let tx = ctx.complete_tx(
            tx.output(typed(&other, None, 45_000_000_000))
                .output_data(Bytes::new().pack())
                .build(),
        );
        if wrong {
            assert_eq!(verify(&ctx, &tx), Err(5));
        } else {
            assert!(verify(&ctx, &tx).is_ok());
        }
    }
}

#[test]
fn r_123_fresh_pools_cannot_claim_a_previous_period_or_an_opening_height() {
    for change in [Change::WrongPeriod, Change::OpenHeight, Change::FakeCarry] {
        assert!(execute(true, change).is_err());
    }
}

#[test]
fn r_125_r_126_ready_must_keep_the_same_pool_terms_and_every_shannon() {
    execute(true, Change::Resume(0)).unwrap();
    execute(true, Change::Resume(11)).unwrap();
    assert!(execute(true, Change::Resume(12)).is_err());
    execute(false, Change::EmptyReady).unwrap();
    execute(true, Change::Resume(7)).unwrap();
    for case in [1, 2, 3, 4, 5, 6, 8, 9, 10, 13] {
        assert!(
            execute(true, Change::Resume(case)).is_err(),
            "resume case {case}"
        );
    }
}

#[test]
fn r_127_only_the_original_operator_can_release_surplus_and_never_the_jackpot() {
    assert!(execute(false, Change::FakeCarry).is_err());
    assert!(execute(false, Change::Ready).is_err());
    execute(false, Change::Park(0)).unwrap();
    for case in [3, 4, 5, 8] {
        assert!(
            execute(false, Change::Park(case)).is_err(),
            "park case {case}"
        );
    }
}

#[test]
fn r_133_expired_empty_period_keeps_the_prize_and_needs_no_operator() {
    execute(false, Change::Park(1)).unwrap();
    for case in [2, 6, 7, 10] {
        assert!(
            execute(false, Change::Park(case)).is_err(),
            "empty case {case}"
        );
    }
}

#[test]
fn r_123_depth_is_measured_from_h_and_a_legacy_vector_is_invalid() {
    execute(true, Change::Boundary).unwrap();
    assert_eq!(execute(true, Change::Legacy), Err(2));
}
