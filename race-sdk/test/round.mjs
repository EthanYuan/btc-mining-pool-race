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
test("canonical round reads reject spent cells, forged outputs and block replacements", async () => {
  const tx = r.open(deployment, config, map, funding, 10n * S);
  const api = {
    getTransactionNoCache: async () => ({
      transaction: tx,
      status: "committed",
      blockHash: h(8),
      blockNumber: 8n,
    }),
    getHeaderByNumberNoCache: async () => ({
      number: 8n,
      hash: h(8),
      timestamp: 123n,
    }),
    getCellLiveNoCache: async () => round,
  };
  assert.deepEqual((await r.loadBorn(api, round.outPoint)).cell, round);
  for (const bad of [
    { getCellLiveNoCache: async () => undefined },
    { getCellLiveNoCache: async () => bet(1) },
    { getHeaderByNumberNoCache: async () => ({ hash: h(1) }) },
    {
      getTransactionNoCache: async () => ({
        transaction: tx,
        status: "pending",
      }),
    },
  ])
    await assert.rejects(r.loadBorn({ ...api, ...bad }, round.outPoint));
  await assert.rejects(r.loadBorn(api, { txHash: h(99), index: 0 }));
});
test("refuse unconfigured profiles, wrong chains and an altered signed transaction", async () => {
  const m = {
    network: "Testnet4",
    deployment,
    ckbGenesis: h(1),
    bitcoinGenesis: h(2).slice(2),
  };
  const api = { getHeaderByNumberNoCache: async () => ({ hash: h(1) }) };
  const source = { hash: async () => m.bitcoinGenesis };
  assert.equal(await r.verifyNetwork(m, api, source), deployment);
  for (const fault of [
    { network: "Mainnet" },
    { deployment: null },
    { ckbGenesis: h(7) },
    { bitcoinGenesis: "bad" },
  ])
    await assert.rejects(r.verifyNetwork({ ...m, ...fault }, api, source));
  const tx = r.refundBet(deployment, bet(7));
  const invalid = tx.clone();
  invalid.outputs[0].capacity--;
  assert.throws(() => r.checkSigned(tx, invalid), /changed/);
  const ok = tx.clone();
  ok.setWitness(0, "0x00");
  assert.doesNotThrow(() => r.checkSigned(tx, ok));
});
test("backtrack from a collected round to the opening without the player feed", async () => {
  const a = r.open(deployment, config, map, funding, 10n * S);
  const collected = r.collect(
    deployment,
    block(round, 10),
    [block(bet(7), 11)],
    funding,
  );
  const current = asCell(collected);
  const chain = async (point) =>
    point.txHash === a.hash()
      ? { ...block(round, 10), tx: a }
      : { ...block(current, 12), tx: collected };
  const trace = await r.recoverOpening(deployment, current.outPoint, chain);
  assert.deepEqual(trace.map, map);
  assert.equal(trace.opening.height, 10n);
  assert.equal(trace.current.height, 12n);
  const bad = a.clone();
  bad.setWitnessArgs(0, { outputType: "0x0000000000" });
  await assert.rejects(
    r.recoverOpening(deployment, current.outPoint, async (p) =>
      p.txHash === a.hash() ? { ...block(round, 10), tx: bad } : chain(p),
    ),
  );
  await assert.rejects(
    r.recoverOpening(deployment, current.outPoint, async () =>
      chain(current.outPoint),
    ),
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
test("the independent reader refuses an incomplete or changed CKB history", async () => {
  const { auditPool } = await import("../runtime.mjs");
  const a = r.open(deployment, config, map, funding, 10n * S);
  const x = r.place(deployment, round, checks, lock(7), 1, S);
  const b = asCell(x);
  const entries = [a, x].map((tx, i) => ({
    txHash: tx.hash(),
    blockNumber: 10n + BigInt(i),
    cells: [{ isInput: false, cellIndex: 0n }],
  }));
  const api = {
    getTipHeader: async () => ({ number: 48n, hash: h(48) }),
    getHeaderByNumberNoCache: async (n) => ({
      number: n,
      hash: h(Number(n)),
      timestamp: 1000000n,
    }),
    getTransactionNoCache: async (hash) => ({
      transaction: hash === a.hash() ? a : x,
      status: "committed",
      blockHash: h(hash === a.hash() ? 10 : 11),
      blockNumber: hash === a.hash() ? 10n : 11n,
    }),
    getCellLiveNoCache: async (p) => (p.eq(b.outPoint) ? b : round),
    findCellsByType: async function* () {
      yield round;
      yield b;
    },
    findTransactionsByType: async function* () {
      yield* entries;
    },
  };
  const index = async () => ({ block_number: "0x30", block_hash: h(48) });
  const result = await auditPool(deployment, api, block(round, 10), index);
  assert.equal(result.eligible.length, 1);
  assert.equal(result.times.length, 37);
  await assert.rejects(
    auditPool(deployment, api, block(round, 10), async () => ({
      block_number: "0x30",
      block_hash: h(47),
    })),
  );
  for (const fault of [
    { getCellLiveNoCache: async () => undefined },
    {
      findTransactionsByType: async function* () {
        yield entries[0];
      },
    },
    {
      findTransactionsByType: async function* () {
        yield entries[1];
      },
    },
  ])
    await assert.rejects(
      auditPool(deployment, { ...api, ...fault }, block(round, 10), index),
    );
});
test("Esplora uses browser fetch without rebinding the receiver", async () => {
  const old = globalThis.fetch;
  try {
    globalThis.fetch = async function () {
      assert.equal(this, undefined);
      return new Response("101");
    };
    assert.equal(
      await new r.BitcoinSource("https://test.invalid").height(),
      101,
    );
  } finally {
    globalThis.fetch = old;
  }
});

test("R-92: Testnet3 and Testnet4 share CKB but require distinct live Bitcoin genesis blocks", async () => {
  const { readFile } = await import("node:fs/promises");
  const load = async (file) =>
    JSON.parse(await readFile("../deployments/" + file + ".json", "utf8"));
  const three = await load("testnet3"),
    four = await load("testnet");
  assert.equal(three.ckbGenesis, four.ckbGenesis);
  assert.notEqual(three.bitcoinGenesis, four.bitcoinGenesis);
  const api = {
    getHeaderByNumberNoCache: async () => ({ hash: three.ckbGenesis }),
  };
  for (const [selected, other] of [
    [three, four],
    [four, three],
  ]) {
    const manifest = { ...selected, deployment };
    const live = { hash: async () => selected.bitcoinGenesis };
    assert.equal(await r.verifyNetwork(manifest, api, live), deployment);
    await assert.rejects(
      r.verifyNetwork(manifest, api, {
        hash: async () => other.bitcoinGenesis,
      }),
      /genesis/,
    );
    await assert.rejects(r.verifyNetwork(selected, api, live), /deployment/);
    await assert.rejects(
      r.verifyNetwork({ ...manifest, network: "unknown" }, api, live),
    );
  }
});

test("R-94 | every choice survives opening, admission and payout including option 32", () => {
  const groups = Array.from({ length: 32 }, (_, i) => ({
    name: "0x",
    tags: [],
    scripts: ["0x5120" + h(i).slice(2)],
  }));
  const terms = {
    ...config,
    poolCount: groups.length,
    poolMapHash: ccc.hashCkb(r.checkedPoolMap(groups)),
  };
  const open = asCell(r.open(deployment, terms, groups, funding, 10n * S));
  const check = {
    ...checks,
    termsHash: ccc.hashCkb(r.configCodec.encode(terms)),
    map: groups,
  };
  const ticket = (choice) =>
    asCell(r.place(deployment, open, check, lock(7), choice, S));
  for (let i = 0; i < groups.length; i++) {
    const collected = asCell(
      r.collect(deployment, block(open, 30), [block(ticket(i), 42)], funding),
    );
    const current = r.readRound(deployment, collected);
    assert.equal(current.bets[0].nums.choice, i);
    const paid = r.distribute(current, i);
    assert.equal(paid.payouts[0].amount + paid.fee, S);
    assert.equal(r.distribute(current, (i + 1) % 32).carry, S);
    assert.equal(r.distribute(current, undefined).payouts[0].amount, S);
  }
  assert.throws(() => ticket(32));
});
