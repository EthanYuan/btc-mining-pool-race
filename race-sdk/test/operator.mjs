import { test } from "node:test";
import assert from "node:assert/strict";
import {
  nextAction,
  processPools,
  groupScripts,
  poolMap,
  checkedPoolMap,
  scanStart,
} from "../dist/index.js";
const state = {
  phase: 0,
  count: 4,
  maxBets: 2000,
  betDeadline: 1000,
  sealDeadline: 2200,
  resultDeadline: 10000,
  median: 2200,
  times: Array(37).fill(2200),
  tip: 80,
  indexed: 80,
  canonical: true,
  historyComplete: true,
  pending: false,
  eligible: 0,
  carry: 0n,
  requestConfirmedAt: 0,
  refundWait: 7200,
};
test("operator never seals on missing evidence, pending batches or checkpoint drift", () => {
  assert.equal(nextAction(state), "seal");
  for (const fault of [
    { times: Array(36).fill(2200) },
    { times: Array(37).fill(1000) },
    { indexed: 79 },
    { canonical: false },
    { historyComplete: false },
    { pending: true },
    { median: 2199 },
  ])
    assert.equal(nextAction({ ...state, ...fault }), "wait");
  assert.equal(nextAction({ ...state, eligible: 1 }), "collect");
  assert.equal(nextAction({ ...state, phase: 1, median: 10000 }), "request");
  assert.equal(
    nextAction({
      ...state,
      phase: 2,
      median: 18000,
      requestConfirmedAt: 10000,
    }),
    "refund",
  );
  assert.equal(
    nextAction({
      ...state,
      phase: 2,
      median: 18000,
      requestConfirmedAt: 10000,
      proofsReady: true,
    }),
    "settle",
  );
  assert.equal(nextAction({ ...state, phase: 3 }), "renew");
});
test("operator isolates pool errors and never uses stale state after a write", async () => {
  const sent = [];
  const x = await processPools(["a", "b"], {
    observe: async (id) => {
      if (id === "a") throw Error("offline");
      return state;
    },
    execute: async (id, a) => {
      sent.push([id, a]);
      return "abc";
    },
  });
  assert.deepEqual(sent, [["b", "seal"]]);
  assert.equal(x[0].error, "offline");
  await assert.rejects(processPools(["x", "x"], {}));
});
test("commitment scan uses the last canonical update preceding sealing and falls back to coverage", async () => {
  const updates = [
    { ckb: 10, btc: 20, hash: "a" },
    { ckb: 12, btc: 23, hash: "b" },
    { ckb: 15, btc: 27, hash: "c" },
  ];
  assert.equal(
    await scanStart(14, 8, updates, async (h) => (h === 20 ? "a" : "c")),
    21,
  );
  assert.equal(await scanStart(14, 8, updates, async () => "d"), 8);
});
test("R-126 | rank hits at 90%, sum repeated scripts and skip co-payees before truncating", () => {
  const pay = (script, amount = 1n) => ({ script, amount });
  const a = "0x5a", b = "0x52", c = "0x53", d = "0x54";
  const ids = (rows, limit = 32) => groupScripts(rows, limit).map(x => x.scripts[0]);
  const hits = [[pay(a)], [pay(b)], [pay(c)], [pay(d)]];
  const split = [pay("0x5A", 4n), pay(a, 5n), pay(b), pay(c, 0n)];
  assert.deepEqual(ids([...hits, split], 2), [a, c]);
  assert.deepEqual(ids([...hits, split, [pay(b), pay(c)]]), [a, c, d]);
  assert.deepEqual(ids([...hits, [pay(b, 89n), pay(d, 11n)]]), [b, c, a]);
  assert.throws(() => ids([hits[0], hits[1], split]), /insufficient/);
  assert.throws(() => ids([hits[0], hits[1], [pay(a), pay(b)]]), /insufficient/);
});

test("R-94 | 32 distinct scripts fit, tied hits are ordered and option 33 is rejected", () => {
  const blocks = Array.from({ length: 32 }, (_, i) => [
    { script: "0x0014" + (32 - i).toString(16).padStart(40, "0"), amount: 100n },
  ]);
  const mapping = groupScripts(blocks, 32);
  const extra = [{ script: "0x53", amount: 1n }];
  assert.equal(groupScripts(blocks.slice(0, 7)).length, 7);
  assert.deepEqual(groupScripts([...blocks, extra]), mapping);
  assert.equal(mapping.length, 32);
  assert.equal(mapping[31].scripts[0], blocks[0][0].script);
  assert.ok(poolMap.encode(mapping).length <= 4096);
  assert.throws(() => groupScripts(blocks, 33), /option limit/);
});

test("R-94 | exact 4096-byte budget includes labels and rejects overflow without dropping a script", () => {
  const map = ["0x51", "0x52"].map(script => ({ name: "0x", tags: [], scripts: [script] }));
  map[0].tags = ["0x01"];
  map[0].name = "0x" + "61".repeat(4096 - poolMap.encode(map).length);
  assert.deepEqual(checkedPoolMap(map), poolMap.encode(map));
  map[0].name += "61";
  assert.throws(() => checkedPoolMap(map), /4097.*4096.*1 byte/);
  assert.equal(map[1].scripts[0], "0x52");
  map[0].name = "0x";
  map[1].scripts = ["0x51"];
  assert.throws(() => checkedPoolMap(map), /invalid map/);
});

test("R-94 | the same script in two hex spellings still counts as a duplicate", () => {
  const map = ["0x6a", "0x6A"].map(script => ({ name: "0x", tags: [], scripts: [script] }));
  assert.throws(() => checkedPoolMap(map), /invalid map/);
});
