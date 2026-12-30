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
test("open a round, place a bet and build its uncollected refund", () => {
  assert.equal(state.period, 1n);
  const b = bet(7);
  assert.equal(r.refundBet(deployment, b).outputs[0].capacity, S);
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
