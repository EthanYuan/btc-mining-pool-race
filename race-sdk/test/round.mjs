import assert from "node:assert/strict";
import test from "node:test";
import { ccc } from "@ckb-ccc/core";
import * as r from "../dist/index.js";
const h = (n) => "0x" + n.toString(16).padStart(2, "0").repeat(32);
const lock = (n) =>
  ccc.Script.from({
    codeHash: h(n),
    hashType: "type",
    args: "0x" + "01".repeat(20),
  });
const S = 30000000000n,
  operator = lock(5);
const deployment = {
  codeHash: h(1),
  hashType: "data2",
  spvTypeHash: h(9),
  cellDep: { outPoint: { txHash: h(2), index: 0 }, depType: "code" },
  feeCeilingShannons: "1000000",
};
const map = [
  { name: "0x41", tags: [], scripts: ["0x51"] },
  { name: "0x42", tags: [], scripts: ["0x52"] },
];
const funding = ccc.Cell.from({
  outPoint: { txHash: h(4), index: 0 },
  cellOutput: { lock: operator, capacity: 12n * S },
  outputData: "0x",
});
const config = {
  version: 4,
  spvTypeHash: h(9),
  targetHeight: 2023,
  leadBlocks: 6,
  resultDepth: 5,
  poolMapHash: ccc.hashCkb(r.poolMap.encode(map)),
  poolCount: 2,
  minStake: S,
  maxBets: 2,
  betDeadline: 10000n,
  sealDeadline: r.ABS | 12200n,
  resultDeadline: r.ABS | 50000n,
  refundWait: r.REL | 7200n,
  maxFee: 1000000n,
  rakeBps: 200,
  operatorLock: operator,
};
const asCell = (tx, i = 0) =>
  ccc.Cell.from({
    cellOutput: tx.outputs[i],
    outputData: tx.outputsData[i],
    outPoint: { txHash: tx.hash(), index: i },
  });
const block = (cell, n) => ({
  cell,
  height: BigInt(n),
  timestamp: 9000000n,
  blockHash: h(n),
});
const round = asCell(r.open(deployment, config, map, funding, 10n * S));
const state = r.readRound(deployment, round);
const checks = {
  openingConfirmations: 24,
  now: 1000n,
  bitcoinHeight: 1970,
  probeInstance: h(9),
  operatorCodeHashes: [operator.codeHash],
  termsHash: ccc.hashCkb(r.configCodec.encode(config)),
  map,
  live: true,
  genesisVerified: true,
};
const bet = (n, choice = 0) =>
  asCell(r.place(deployment, round, checks, lock(n), choice, S));
test("opening, admission, eviction, freezing and full refund use the contract layout", () => {
  assert.equal(state.period, 1n);
  const b = bet(7),
    a = block(round, 30);
  const collected = asCell(
    r.collect(deployment, a, [block(b, 42), block(bet(8), 43)], funding),
  );
  assert.equal(r.readRound(deployment, collected).openedAt, 30n);
  const replaced = r.collect(
    deployment,
    block(collected, 51),
    [block(bet(6), 41)],
    funding,
  );
  assert.equal(replaced.outputs[1].capacity, S);
  assert.ok(replaced.outputs[1].lock.eq(lock(8)));
  const seal = r.advance(deployment, block(asCell(replaced), 52), "seal");
  assert.equal(seal.inputs[0].since, config.sealDeadline);
  const pending = r.advance(deployment, block(asCell(seal), 53), "request");
  const refund = r.advance(deployment, block(asCell(pending), 54), "refund");
  assert.equal(refund.inputs[0].since, config.refundWait);
  assert.equal(refund.outputs[0].capacity, S);
  assert.equal(r.readRound(deployment, asCell(refund, 2)).phase, 3);
  const next = r.open(
    deployment,
    { ...config, targetHeight: 2050 },
    map,
    funding,
    9n * S,
    asCell(refund, 2),
  );
  assert.equal(r.readRound(deployment, asCell(next)).period, 2n);
  assert.equal(r.refundBet(deployment, b).outputs[0].capacity, S);
  assert.throws(() =>
    r.collect(deployment, block(collected, 51), [block(bet(6), 43)], funding),
  );
  assert.throws(() => r.collect(deployment, a, [block(b, 30)], funding));
  assert.throws(() =>
    r.collect(
      deployment,
      a,
      [{ ...block(b, 33), timestamp: 10000001n }],
      funding,
    ),
  );
  assert.throws(() => r.advance(deployment, a, "seal"));
});
test("refuse unsafe wallet plans and malformed or stale deployments", () => {
  for (const change of [
    { openingConfirmations: 23 },
    { now: 9999n },
    { bitcoinHeight: 2020 },
    { probeInstance: h(8) },
    { operatorCodeHashes: [] },
    { termsHash: h(6) },
    { map: map.slice(1) },
    { live: false },
    { genesisVerified: false },
  ])
    assert.throws(() =>
      r.place(deployment, round, { ...checks, ...change }, lock(7), 0, S),
    );
  assert.throws(() => r.place(deployment, round, checks, lock(7), 0, S - 1n));
  assert.throws(() => r.place(deployment, round, checks, lock(7), 2, S));
  assert.throws(() => r.readRound({ ...deployment, hashType: "type" }, round));
  assert.throws(() =>
    r.open(deployment, { ...config, maxBets: 2001 }, map, funding, 10n * S),
  );
});
test("integer settlement preserves prior prizes, pays rounding dust in order and handles 2000 entries", () => {
  const roster = [1n, 2n, 3n].map((n, i) => ({
    nums: { choice: i === 2 ? 1 : 0, stake: n * S, born: 40n },
    payoutLock: lock(i + 3),
  }));
  const a = { ...state, carry: 3n * S, bets: roster };
  assert.deepEqual(
    r.distribute(a, 0).payouts.map((x) => x.amount),
    [88200000000n, 176400000000n],
  );
  assert.equal(r.distribute(a, undefined).carry, 3n * S);
  assert.equal(
    r.distribute({ ...a, bets: roster.slice(0, 2) }, 1).carry,
    6n * S,
  );
  const full = r.distribute({ ...a, bets: Array(2000).fill(roster[0]) }, 0);
  assert.equal(
    full.payouts.reduce((n, p) => n + p.amount, full.fee),
    2003n * S,
  );
});
test("collection includes earlier admissible bets before later ones and never displaces a tie", () => {
  const full = asCell(
    r.collect(
      deployment,
      block(round, 10),
      [block(bet(1), 12), block(bet(2), 13)],
      funding,
    ),
  );
  const candidates = [block(bet(3), 13), block(bet(4), 11), block(bet(5), 14)];
  const eligible = r.admit(deployment, block(full, 15), candidates);
  assert.equal(eligible.length, 1);
  assert.equal(eligible[0].height, 11n);
  assert.equal(
    r.admit(deployment, block(full, 15), [block(bet(3), 13)]).length,
    0,
  );
});
