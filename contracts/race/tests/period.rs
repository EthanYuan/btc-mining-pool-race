mod common;
use bitcoin::{
    consensus::{deserialize, serialize},
    ScriptBuf,
};
use btc_ckb_commit::{digest, output_script, CellReference, CellSuffix};
use ckb_bitcoin_spv_prover::{BlockProofGenerator, DummyService};
use ckb_bitcoin_spv_verifier::types::{
    core as spv, packed as proof,
    prelude::{Builder as SpvBuilder, Entity as SpvEntity},
};
use ckb_testtool::{
    builtin::ALWAYS_SUCCESS,
    ckb_hash::blake2b_256,
    ckb_types::{
        bytes::Bytes,
        core::{BlockBuilder, ScriptHashType, TransactionBuilder},
        packed::*,
        prelude::*,
    },
    context::Context,
};
use common::{table, typed, verify};
const S: u64 = 30_000_000_000;
const ABS: u64 = 1 << 62;
const REL: u64 = 3 << 62;
fn num(n: u64) -> Vec<u8> {
    n.to_le_bytes().to_vec()
}
fn blob(b: &[u8]) -> Vec<u8> {
    [(b.len() as u32).to_le_bytes().as_slice(), b].concat()
}
fn mine(h: &mut bitcoin::block::Header) {
    while h.validate_pow(h.target()).is_err() {
        h.nonce += 1;
    }
}
fn evidence(reference: CellReference, map: Vec<u8>, fault: &str) -> (Bytes, Vec<u8>) {
    use ckb_bitcoin_spv_verifier::types::prelude::Pack as P;
    let mut b: bitcoin::Block = deserialize(
        &hex::decode(
            include_str!("../../../build/spv/verification/vectors/spv-regtest/2017.block.hex")
                .trim(),
        )
        .unwrap(),
    )
    .unwrap();
    let start: bitcoin::block::Header = deserialize(
        &hex::decode(
            include_str!(
                "../../../build/spv/verification/vectors/spv-regtest/2016-2018.headers.hex"
            )
            .lines()
            .next()
            .unwrap(),
        )
        .unwrap(),
    )
    .unwrap();
    let mut script = output_script(&digest(&reference, CellSuffix::Empty));
    if fault == "binding" {
        script[8] ^= 1
    }
    b.txdata[1].output[0].script_pubkey = ScriptBuf::from_bytes(script.to_vec());
    b.header.merkle_root = b.compute_merkle_root().unwrap();
    mine(&mut b.header);
    let mut target = b.clone();
    target.txdata.truncate(1);
    target.txdata[0].output.truncate(1);
    target.txdata[0].output[0].script_pubkey = ScriptBuf::from_bytes(vec![match fault {
        "carry" => 0x52,
        "miss" => 0x53,
        _ => 0x51,
    }]);
    target.header.merkle_root = target.compute_merkle_root().unwrap();
    let mut h = b.header;
    let mut headers = vec![h];
    for i in 2018..=2028 {
        h.prev_blockhash = h.block_hash();
        h.time += 1;
        if i == 2023 {
            h.merkle_root = target.header.merkle_root;
        }
        mine(&mut h);
        headers.push(h);
        if i == 2023 {
            target.header = h;
        }
    }
    let mut svc = DummyService::bootstrap(2016, start).unwrap();
    let old: proof::SpvClient = P::pack(&svc.tip_client());
    let update = svc.update(headers).unwrap();
    let client: proof::SpvClient = P::pack(&svc.tip_client());
    old.verify_new_client(&client, update, 0)
        .map_err(|e| e as i8)
        .unwrap();
    let pair = |block: &bitcoin::Block, height: u32, i: u32| {
        let merkle = BlockProofGenerator::from_slice(&serialize(block))
            .unwrap()
            .generate_txoutproof_via_indexes(&[i])
            .unwrap();
        let p = proof::TransactionProof::new_builder()
            .height(P::pack(&height))
            .tx_index(P::pack(&i))
            .header_proof(P::pack(
                &svc.generate_header_proof(height).unwrap().unwrap(),
            ))
            .transaction_proof(P::pack(&spv::Bytes::from(merkle)))
            .build();
        let mut tx = block.txdata[i as usize].clone();
        for v in &mut tx.input {
            v.witness.clear()
        }
        [blob(&serialize(&tx)), blob(p.as_slice())]
    };
    let [raw, p] = pair(&b, 2017, 1);
    let mut target = pair(&target, 2023, 0);
    if fault == "proof" {
        target[1][32] ^= 1
    }
    let args = table(&[map, raw, p, table(&target)]);
    (
        Bytes::copy_from_slice(client.as_slice()),
        [1u32.to_le_bytes().to_vec(), args].concat(),
    )
}

fn run(action: &str, fault: &str) -> Result<u64, i8> {
    let mut ctx = Context::default();
    let elf = std::env::var("RACE_CONTRACT_ELF").unwrap();
    let code = ctx.deploy_cell(std::fs::read(elf).unwrap().into());
    let always = ctx.deploy_cell(ALWAYS_SUCCESS.clone());
    let mut script = |c: &OutPoint, b: Vec<u8>| {
        ctx.build_script_with_hash_type(c, ScriptHashType::Data2, b.into())
            .unwrap()
    };
    let op = script(&always, vec![1]);
    let alice = script(&always, vec![2; if fault == "full" { 64 } else { 1 }]);
    let bob = script(&always, vec![3]);
    let spv = script(&always, vec![4]);
    let ty = script(&code, vec![8; 32]);
    let proxy = script(&code, ty.calc_script_hash().as_slice().to_vec());
    let group = |tag| table(&[blob(&[]), table(&[]), table(&[blob(&[tag])])]);
    let map = table(&[group(0x51), group(0x52)]);
    let target: u32 = if fault == "height" { 2024 } else { 2023 };
    let cfg = table(&[
        vec![4],
        spv.calc_script_hash().as_slice().to_vec(),
        target.to_le_bytes().to_vec(),
        vec![if fault == "late-seal" { 7 } else { 6 }],
        vec![if fault == "depth" { 6 } else { 5 }],
        blake2b_256(&map).to_vec(),
        vec![2],
        num(S),
        (if fault == "full" { 2000u16 } else { 1 })
            .to_le_bytes()
            .to_vec(),
        num(1000),
        num(ABS | 2200),
        num(ABS | 10000),
        num(REL | 7200),
        num(1_000_000),
        200u16.to_le_bytes().to_vec(),
        op.as_slice().to_vec(),
    ]);
    let entry = |lock: &Script, height| {
        table(&[
            [
                vec![if fault == "choice" { 2 } else { 0 }],
                num(S - u64::from(fault == "stake")),
                num(if fault == "birth" { 40 } else { height }),
            ]
            .concat(),
            lock.as_slice().to_vec(),
        ])
    };
    let n = if fault == "full" { 2000 } else { 1 };
    let roster = vec![entry(&alice, 42); n];
    let header = BlockBuilder::default()
        .epoch((1u64 << 40).pack())
        .number(40u64.pack())
        .timestamp(900_000u64.pack())
        .build()
        .header();
    let point = OutPoint::new_builder()
        .tx_hash([8; 32].pack())
        .index(1u32.pack())
        .build();
    let reference = CellReference {
        tx_hash: [8; 32],
        output_index: 1,
        creation_block_hash: header.hash().unpack(),
    };
    let seal = [point.as_slice(), header.hash().as_slice()].concat();
    let (from, to, since) = match action {
        "collect" | "evict" => (0, 0, 0),
        "seal" => (0, 1, ABS | 2200),
        "request" => (1, 2, ABS | 10000),
        "refund" => (2, 3, REL | 7200),
        "settle" => (1, 3, 0),
        "rescue" => (2, 3, 0),
        _ => unreachable!(),
    };
    let round = |phase, bets: Vec<Vec<u8>>, height, prize, out| {
        let mut r = if phase == 2 { seal.clone() } else { vec![] };
        if out && fault == "reference" {
            r[0] ^= 1
        }
        let mut data = vec![1];
        data.extend(table(&[
            vec![phase],
            num(if out && fault == "period" { 2 } else { 1 }),
            num(height),
            num(prize),
            cfg.clone(),
            table(&bets),
            r,
        ]));
        Bytes::from(data)
    };
    let batch = if action == "collect" && fault == "full" {
        64
    } else {
        1
    };
    let initial = if action == "collect" {
        roster[..n - batch].to_vec()
    } else if action == "evict" {
        vec![entry(&bob, if fault == "tie" { 42 } else { 43 })]
    } else {
        roster.clone()
    };
    let cap = (n as u64 + 1000) * S;
    ctx.create_cell_with_out_point(
        point.clone(),
        typed(&proxy, Some(ty.clone()), cap),
        round(
            from,
            initial,
            if action == "collect" && n == 1 { 0 } else { 40 },
            S,
            false,
        ),
    );
    ctx.insert_header(header.clone());
    ctx.link_cell_with_block(point.clone(), header.hash(), 0);
    let inp = |op: OutPoint, s: u64| {
        CellInput::new_builder()
            .previous_output(op)
            .since(s.pack())
            .build()
    };
    let mut tx = TransactionBuilder::default()
        .input(inp(point, if fault == "early" { since - 1 } else { since }))
        .header_dep(header.hash());
    let mut amount = cap;
    let mut carry = S;
    let mut w = vec![];
    if to == 0 {
        let bh = BlockBuilder::default()
            .epoch((1u64 << 40).pack())
            .number((if fault == "birth" { 40u64 } else { 42 }).pack())
            .timestamp(
                (if fault == "late" {
                    1_000_001u64
                } else {
                    1_000_000
                })
                .pack(),
            )
            .build()
            .header();
        let data = [
            vec![2],
            table(&[
                [
                    num(if fault == "bet-period" { 2 } else { 1 }),
                    vec![if fault == "choice" { 2 } else { 0 }],
                    num(ABS | if fault == "expiry" { 2199 } else { 2200 }),
                ]
                .concat(),
                alice.as_slice().to_vec(),
            ]),
        ]
        .concat();
        ctx.insert_header(bh.clone());
        for i in 0..batch {
            let bet = ctx.create_cell(
                typed(
                    &proxy,
                    Some(ty.clone()),
                    if fault == "stake" { S - 1 } else { S },
                ),
                data.clone().into(),
            );
            ctx.link_cell_with_block(bet.clone(), bh.hash(), i);
            tx = tx.input(inp(bet, 0));
        }
        let fund = ctx.create_cell(
            typed(if fault == "owner" { &alice } else { &op }, None, S),
            Bytes::new(),
        );
        tx = tx.header_dep(bh.hash()).input(inp(fund, 0));
        if action == "collect" {
            amount += S * batch as u64;
        }
    }
    if to == 3 {
        if action == "refund" {
            w = 2u32.to_le_bytes().to_vec()
        } else {
            let (data, wit) = evidence(reference, map, fault);
            w = wit;
            let client = ctx.create_cell(
                typed(
                    &op,
                    Some(if fault == "instance" { op.clone() } else { spv }),
                    S,
                ),
                data,
            );
            tx = tx.cell_dep(CellDep::new_builder().out_point(client).build());
        }
        if fault == "carry" {
            carry = 2 * S;
        } else {
            let paid = if action == "refund" || fault == "miss" {
                S
            } else {
                carry = 0;
                (n as u64 + 1) * S * 98 / 100 / (n as u64)
            };
            for _ in 0..n {
                tx = tx
                    .output(typed(
                        if fault == "recipient" { &bob } else { &alice },
                        None,
                        paid - u64::from(fault == "payment"),
                    ))
                    .output_data(Bytes::new().pack());
                amount -= paid;
            }
        }
    }
    if fault == "loss" {
        amount -= if to == 0 { 1 } else { 1_000_001 }
    }
    tx = tx.output(typed(&proxy, Some(ty), amount)).output_data(
        round(
            to,
            if to == 3 {
                vec![]
            } else if fault == "roster" {
                vec![entry(&bob, 42)]
            } else {
                roster
            },
            if to == 3 {
                0
            } else if fault == "opened" {
                39
            } else {
                40
            },
            carry + u64::from(fault == "history"),
            true,
        )
        .pack(),
    );
    if action == "evict" {
        tx = tx
            .output(typed(
                if fault == "eviction" { &alice } else { &bob },
                None,
                S,
            ))
            .output_data(Bytes::new().pack())
    }
    if !w.is_empty() {
        let witness = WitnessArgs::new_builder()
            .input_type(Some(Bytes::from(w)).pack())
            .build();
        tx = tx.witness(witness.as_bytes().pack())
    }
    let tx = ctx.complete_tx(tx.build());
    if matches!(action, "settle" | "rescue") && matches!(fault, "ok" | "carry" | "miss") {
        if let Some(dir) = std::env::var_os("RACE_VM_CASES") {
            let dir = std::path::PathBuf::from(dir);
            std::fs::create_dir_all(&dir).unwrap();
            let (input, data) = ctx
                .get_cell(&tx.inputs().get(0).unwrap().previous_output())
                .unwrap();
            let (client, raw) = ctx
                .get_cell(&tx.cell_deps().get(0).unwrap().out_point())
                .unwrap();
            let fields = [
                hex::encode(tx.data().as_slice()),
                hex::encode(input.as_slice()),
                hex::encode(&data),
                hex::encode(client.as_slice()),
                hex::encode(&raw),
                hex::encode(header.hash().as_slice()),
            ];
            std::fs::write(dir.join(format!("{action}-{fault}")), fields.join("\n")).unwrap();
        }
    }
    if fault == "full" {
        let size = tx.data().as_slice().len() + 4;
        assert!(size <= 512_000);
        let cycles = ctx.verify_tx(&tx, 3_500_000_000).expect("full roster");
        eprintln!("{action} 2000 entries {size} bytes {cycles} cycles");
        return Ok(cycles);
    }
    verify(&ctx, &tx)
}
#[test]
fn collect_by_header_and_refund_displaced_stakes() {
    for a in ["collect", "evict"] {
        assert!(run(a, "ok").is_ok(), "{a}");
        for f in [
            "birth",
            "late",
            "choice",
            "expiry",
            "owner",
            "bet-period",
            "stake",
            "period",
            "opened",
            "history",
            "loss",
            "roster",
        ] {
            assert!(run(a, f).is_err(), "{a}: {f}");
        }
    }
    for f in ["eviction", "tie"] {
        assert!(run("evict", f).is_err(), "{f}");
    }
}
#[test]
fn seal_request_and_refund_only_after_their_own_deadlines() {
    for a in ["seal", "request", "refund"] {
        assert!(run(a, "ok").is_ok(), "{a}");
        for f in ["early", "period", "history", "loss"] {
            assert!(run(a, f).is_err(), "{a}: {f}");
        }
    }
    for (a, f) in [
        ("seal", "roster"),
        ("request", "reference"),
        ("refund", "recipient"),
        ("refund", "payment"),
    ] {
        assert!(run(a, f).is_err(), "{a}: {f}");
    }
}
#[test]
fn proof_bound_results_and_pending_rescue() {
    for a in ["settle", "rescue"] {
        for f in ["ok", "carry", "miss"] {
            let r = run(a, f);
            assert!(r.is_ok(), "{a}: {f} {r:?}");
        }
        for f in [
            "proof",
            "instance",
            "binding",
            "late-seal",
            "height",
            "depth",
            "payment",
            "recipient",
            "history",
            "loss",
        ] {
            assert!(run(a, f).is_err(), "{a}: {f}");
        }
    }
}

#[test]
fn maximum_roster_with_long_payout_locks() {
    for a in ["collect", "seal", "request", "refund", "settle"] {
        run(a, "full").unwrap();
    }
}
