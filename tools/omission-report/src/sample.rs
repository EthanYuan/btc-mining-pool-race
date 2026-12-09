//! Deterministic, synthetic CKB-shaped history. No real operator or deployment.
use crate::wire::*;
use serde_json::{json, Value};
fn l(n: u64) -> Vec<u8> {
    n.to_le_bytes().to_vec()
}
fn h(n: u64) -> String {
    hash(&l(n))
}
fn op(id: u64) -> Value {
    json!({"previous_output":{"tx_hash":h(id),"index":"0x0"}})
}
fn lock(n: u64) -> Value {
    json!({"code_hash":h(90),"hash_type":"type","args":h(n)})
}
fn stake(i: u64) -> u64 {
    if i == 3 {
        60_000_000_000
    } else {
        30_000_000_000
    }
}
fn entry(i: u64, born: u64) -> Vec<u8> {
    let mut nums = vec![(i % 2) as u8];
    nums.extend(l(stake(i)));
    nums.extend(l(born));
    table(&[nums, script(&lock(i)).unwrap()])
}
fn round(period: u64, phase: u8, roster: &[(u64, u64)]) -> Vec<u8> {
    let t = period * 10_000;
    let cfg = table(&[
        vec![4],
        vec![0x22; 32],
        (840_000 + period as u32).to_le_bytes().to_vec(),
        vec![6],
        vec![5],
        vec![0x11; 32],
        vec![2],
        l(30_000_000_000),
        if period == 1 { 5u16 } else { 3u16 }.to_le_bytes().to_vec(),
        l(t + 3600),
        l(ABS + t + 5400),
        l(ABS + t + 9900),
        l(0xc000_0000_0000_1c20),
        l(1_000_000),
        200u16.to_le_bytes().to_vec(),
        script(&lock(80)).unwrap(),
    ]);
    let mut body = vec![1];
    body.extend(table(&[
        vec![phase],
        l(period),
        l(if roster.is_empty() { 0 } else { period * 100 }),
        l(0),
        cfg,
        table(&roster.iter().map(|&(i, b)| entry(i, b)).collect::<Vec<_>>()),
        vec![],
    ]));
    body
}
fn bet_data(n: u64, i: u64) -> Vec<u8> {
    let t = 10_000 * n;
    let mut terms = l(n);
    terms.push((i % 2) as u8);
    terms.extend(l(ABS + t + 5400));
    let mut b = vec![2];
    b.extend(table(&[terms, script(&lock(i)).unwrap()]));
    b
}
pub fn snapshot() -> Value {
    let ty = lock(87);
    let mut proxy = ty.clone();
    proxy["args"] = json!(hash(&script(&ty).unwrap()));
    let mut events = vec![];
    let mut emit = |seq: u64, height: u64, index: u64, sec: u64, ins: &[u64], data: Vec<u8>| {
        let (outputs, encoded) = if data.is_empty() {
            (vec![], vec![])
        } else {
            let cap = if data[0] == 2 {
                stake(seq)
            } else {
                3_000_000_000_000
            };
            (
                vec![json!({"type":ty,"lock":proxy,"capacity":format!("0x{cap:x}")})],
                vec![hex0(&data)],
            )
        };
        events.push(json!({"height":height,"index":index,"time_ms":sec*1000,"block_hash":h(1000+height),
   "tx":{"hash":h(seq),"inputs":ins.iter().copied().map(op).collect::<Vec<_>>(),"outputs":outputs,"outputs_data":encoded}}));
    };
    emit(1, 100, 1, 10000, &[], round(1, 0, &[]));
    for i in 2..=6 {
        emit(i, 100 + i, 1, 10000 + i, &[], bet_data(1, i));
    }
    emit(7, 107, 1, 13601, &[], bet_data(1, 7));
    let a = [(2, 102), (4, 104), (5, 105), (6, 106)];
    emit(8, 108, 1, 15000, &[1, 2, 4, 5, 6], round(1, 0, &a));
    emit(9, 109, 1, 15400, &[8], round(1, 1, &a));
    emit(10, 110, 1, 15401, &[3], vec![]);
    emit(11, 111, 1, 19000, &[9], round(1, 3, &[]));
    emit(12, 200, 1, 20000, &[11], round(2, 0, &[]));
    for i in 13..=17 {
        emit(i, 201, i - 12, 20100, &[], bet_data(2, i));
    }
    let b = [(13, 201), (14, 201), (15, 201)];
    emit(18, 202, 1, 24500, &[12, 13, 14, 15], round(2, 0, &b));
    emit(19, 203, 1, 25400, &[18], round(2, 1, &b));
    emit(20, 204, 1, 29000, &[19], round(2, 3, &[]));
    emit(21, 300, 1, 30000, &[20], round(3, 0, &[]));
    emit(22, 301, 1, 30100, &[], bet_data(3, 22));
    json!({"sample":true,"genesis":h(888),"confirmations":24,"height":500,"block_hash":h(1500),"median_ms":40_000_000,"type_script":ty,"events":events})
}
