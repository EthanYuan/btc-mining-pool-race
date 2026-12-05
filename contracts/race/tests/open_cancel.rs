use ckb_testtool::{
    builtin::ALWAYS_SUCCESS,
    ckb_hash::blake2b_256,
    ckb_script::{ScriptError, TransactionScriptError},
    ckb_types::{
        bytes::Bytes,
        core::{Capacity, ScriptHashType, TransactionBuilder},
        packed::*,
        prelude::*,
    },
    context::Context,
};

const ABS: u64 = 0x4000_0000_0000_0000;
const REL: u64 = 0xc000_0000_0000_0000;
const RESULT: u64 = 10_000;
const FEE: u64 = 1_000_000;
const DEPOSIT: u64 = 200_000_000_000;

// Encode the published Molecule layout independently of the contract's generated reader.
fn table(fields: &[Vec<u8>]) -> Vec<u8> {
    let mut offset = 4 + 4 * fields.len();
    let size = offset + fields.iter().map(Vec::len).sum::<usize>();
    let mut bytes = (size as u32).to_le_bytes().to_vec();
    for field in fields {
        bytes.extend((offset as u32).to_le_bytes());
        offset += field.len();
    }
    for field in fields {
        bytes.extend(field);
    }
    bytes
}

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
    Phase,
    CompPaid,
    SealRef,
    WitnessIndex,
    WitnessKind,
    BadConfig(usize),
    NotRound,
    WithGroupOutput,
    Lifecycle,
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
    table(&pools)
}

fn round_data(operator: &Script, map: &[u8], change: Change) -> Vec<u8> {
    let u64v = |n: u64| n.to_le_bytes().to_vec();
    let u16v = |n: u16| n.to_le_bytes().to_vec();
    let mut config = vec![
        vec![1],
        vec![0x20; 32],
        800_000u32.to_le_bytes().to_vec(),
        vec![6],
        vec![5],
        blake2b_256(map).to_vec(),
        vec![2],
        u64v(100),
        u16v(2),
        u64v(1_000),
        u64v(ABS | 1_600),
        u64v(ABS | 2_200),
        u64v(ABS | 5_800),
        u64v(ABS | RESULT),
        u64v(REL | 7_200),
        u64v(FEE),
        u16v(200),
        u64v(DEPOSIT),
        u64v(100),
        operator.as_slice().to_vec(),
    ];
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
            5 => config[7] = u64v(0),
            6 => config[10] = u64v(REL | 1_600),
            7 => config[10] = u64v(ABS | 1_599),
            8 => config[11] = u64v(ABS | 2_199),
            9 => config[12] = u64v(ABS | 5_799),
            10 => config[13] = u64v(ABS | 5_800),
            11 => config[13] = u64v(ABS | (2_200 + 604_801)),
            12 => config[14] = u64v(ABS | 7_200),
            13 => config[14] = u64v(REL | 86_401),
            14 => config[15] = u64v(FEE + 1),
            15 => config[16] = u16v(1001),
            16 => config[18] = u64v(0),
            17 => config[17] = u64v(199),
            18 => config[18] = u64v(u64::MAX),
            19 => config[0] = vec![2],
            20 => config[11] = u64v(REL | 2_200),
            21 => config[12] = u64v(REL | 5_800),
            22 => config[13] = u64v(REL | RESULT),
            23 => config[17] = u64v(u64::MAX),
            _ => unreachable!(),
        }
    }
    let bet = table(&[vec![0; 25], operator.as_slice().to_vec()]);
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
        vec![u8::from(change == Change::Phase)],
        table(&config),
        bets,
        u64v(u64::from(change == Change::CompPaid)),
        seal,
    ]));
    data
}

fn typed(lock: &Script, ty: Option<Script>, cap: u64) -> CellOutput {
    CellOutput::new_builder()
        .lock(lock.clone())
        .type_(ScriptOpt::new_builder().set(ty).build())
        .capacity(cap.pack())
        .build()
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
    let funding = ctx.create_cell(typed(&funder, None, DEPOSIT * 2), Bytes::new());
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
    let data: Bytes = round_data(&operator, &map, change).into();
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
    let round = round
        .as_builder()
        .capacity(
            (occupied + DEPOSIT + 2 * configured_fee - u64::from(change == Change::Unfunded))
                .pack(),
        )
        .build();
    let mut tx = TransactionBuilder::default()
        .input(CellInput::new_builder().previous_output(funding).build());
    if change != Change::MissingOperator {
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
                occupied + DEPOSIT + 2 * FEE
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

fn verify(ctx: &Context, tx: &ckb_testtool::ckb_types::core::TransactionView) -> Result<u64, i8> {
    ctx.verify_tx(tx, 100_000_000).map_err(|err| {
        let script = err
            .root_cause()
            .downcast_ref::<TransactionScriptError>()
            .unwrap_or_else(|| panic!("unexpected CKB error: {err}"));
        match script.script_error() {
            ScriptError::ValidationFailure(_, code) => *code,
            other => panic!("unexpected VM error: {other}"),
        }
    })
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
        (Change::CompPaid, 3),
        (Change::SealRef, 3),
        (Change::NotRound, 3),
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
    for case in 0..24 {
        let code = match case {
            6 | 12 | 20..=22 => 9,
            23 => 8,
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
