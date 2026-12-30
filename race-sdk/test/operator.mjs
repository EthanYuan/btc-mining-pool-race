import { test } from "node:test";
import assert from "node:assert/strict";
import {
  nextAction,
  processPools,
  groupScripts,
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
test("rank scripts by blocks paying at least 90 percent of all positive outputs", () => {
  const row = (a, b) => [
    { script: "0x51", amount: a },
    { script: "0x52", amount: b },
  ];
  assert.deepEqual(
    groupScripts([row(9n, 1n), row(100n, 0n), row(3n, 7n), row(1n, 9n)], 2).map(
      (x) => x.scripts[0],
    ),
    ["0x51", "0x52"],
  );
});
