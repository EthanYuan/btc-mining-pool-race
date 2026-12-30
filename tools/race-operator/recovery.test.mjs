import test from "node:test";
import assert from "node:assert/strict";
import { scan, releaseAllowed, nextStep, verifyBlock } from "./recovery.mjs";
const id = "a".repeat(64),
  seal = "0x" + "b".repeat(64);
const receipt = { txid: id, inputs: [id + ":0"], blockHash: seal };
const coin = { txid: id, vout: 0, status: { confirmed: true } };
const cfg = {
  first: 8,
  last: 10,
  seal,
  hash: async () => id,
  readBlock: async () => [],
  save: () => {},
  limit: 5,
};
test("R-58 | no refund from incomplete history or a moving checkpoint", async () => {
  await assert.rejects(
    scan({
      ...cfg,
      readBlock: async () => {
        throw Error("offline");
      },
    }),
    /offline/,
  );
  let count = 0;
  await assert.rejects(
    scan({ ...cfg, hash: async () => (count++ ? "f".repeat(64) : id) }),
    /reorg/,
  );
  const partial = await scan({ ...cfg, limit: 1 });
  assert.equal(partial.complete, false);
  const visited = [];
  const done = await scan({
    ...cfg,
    prior: partial,
    readBlock: async (h) => {
      visited.push(h);
      return [];
    },
  });
  assert.deepEqual(visited, [9, 8]);
  assert.equal(done.complete, true);
  for (const prior of [
    { ...done, seal: "other" },
    { ...done, anchor: "other" },
    { ...done, first: 9 },
  ]) {
    let calls = 0;
    await scan({
      ...cfg,
      prior,
      readBlock: async () => {
        calls++;
        return [];
      },
    });
    assert.equal(calls, 3);
  }
});
test("R-59 | accept an independent commitment at the inclusive cutoff", async () => {
  const tx = { txid: id, height: 10, index: 1 };
  const s = await scan({
    ...cfg,
    readBlock: async (h) => (h === 10 ? [tx] : []),
  });
  assert.equal(s.match.txid, id);
  assert.ok(s.complete);
});
test("R-56 | missing transaction alone cannot release an input", () => {
  assert.ok(releaseAllowed(receipt, true, [coin]));
  for (const status of [200, 429, 500])
    assert.ok(!releaseAllowed(receipt, status, [coin]));
  for (const coins of [
    [],
    [{ ...coin, vout: 1 }],
    [{ ...coin, status: { confirmed: false } }],
  ])
    assert.ok(!releaseAllowed(receipt, true, coins));
  assert.ok(
    !releaseAllowed({ ...receipt, inputs: [id + ":0", id + ":1"] }, true, [
      coin,
    ]),
  );
});
test("R-57 R-58 | re-anchor before signing, never retry after cutoff", () => {
  const s = { receipt, seal, tip: 9, last: 10, confirmed: false };
  assert.equal(nextStep(s), "retry");
  assert.equal(nextStep({ ...s, confirmed: true, at: 10 }), "settle");
  assert.equal(nextStep({ ...s, confirmed: true, at: 11, tip: 12 }), "scan");
  assert.equal(nextStep({ ...s, seal: "changed" }), "replace");
  assert.equal(nextStep({ ...s, seal: "changed", tip: 10 }), "scan");
  assert.equal(nextStep({ ...s, tip: 10 }), "scan");
  assert.equal(nextStep({ ...s, receipt: null }), "send");
});
test("R-58 | reject truncated and mismatched block responses", () => {
  const meta = { id, height: 10, size: 100 };
  assert.throws(() => verifyBlock(meta, 10, id, Buffer.alloc(99)));
  assert.throws(() => verifyBlock(meta, 9, id, Buffer.alloc(100)));
  assert.throws(() => verifyBlock(meta, 10, "b".repeat(64), Buffer.alloc(100)));
  verifyBlock(meta, 10, id, Buffer.alloc(100));
});
test("R-58 | resume a throttled scan at the failed height", async () => {
  let prior;
  await assert.rejects(
    scan({
      ...cfg,
      save: (s) => (prior = s),
      readBlock: async (h) => {
        if (h === 9) throw Error("429");
        return [];
      },
    }),
    /429/,
  );
  assert.equal(prior.next, 9);
  assert.equal(prior.complete, false);
  const seen = [];
  const result = await scan({
    ...cfg,
    prior,
    readBlock: async (h) => {
      seen.push(h);
      return [];
    },
  });
  assert.deepEqual(seen, [9, 8]);
  assert.ok(result.complete);
});
test("R-56 | keep late reservations until the transaction is absent and every input is back", async () => {
  const { stillReserved } = await import("./recovery.mjs");
  const yes = async () => true;
  assert.equal(await stillReserved(receipt, false, [coin], yes), true);
  assert.equal(await stillReserved(receipt, true, [coin], yes), false);
  assert.equal(await stillReserved(receipt, true, [], yes), true);
  assert.equal(
    await stillReserved(receipt, true, [coin], async () => false),
    true,
  );
  assert.equal(
    await stillReserved(receipt, true, [coin], async () => {
      throw Error("offline");
    }),
    true,
  );
});
