import test from "node:test";
import assert from "node:assert/strict";
import { config, authorize, select, slotCount } from "./policy.mjs";
import { readFileSync } from "node:fs";
const sample = (f) => JSON.parse(readFileSync(new URL(f, import.meta.url)));
const p = sample("./testnet3.example.json");
test("R-92 | mainnet has no signing or faucet path", () => {
  assert.equal(config(sample("./mainnet.example.json")).mode, "read-only");
  for (const patch of [
    { network: "Mainnet" },
    { freeFaucet: true, network: "Mainnet", mode: "read-only" },
    { network: "Testnet4" },
    { feePerCommitSat: 161 },
    { maximumCKB: 311 },
    { maxUnresolved: 0 },
  ])
    assert.throws(() => config({ ...p, ...patch }));
  assert.throws(() =>
    authorize({ ...p, network: "Mainnet" }, "r3-open", 1n, 3, true),
  );
});
test("R-92 | only approved transitions within per-transaction caps", () => {
  config(p);
  authorize(p, "r3-open", 1000000n, 3, true);
  for (const action of [
    "r4-open",
    "r3-transfer",
    "reserve",
    "r3-refund",
    "r3-ui-1",
  ])
    assert.throws(() => authorize(p, action, 1n, 3, true));
  assert.throws(() => authorize(p, "r3-open", 1000001n, 3, true));
  assert.throws(() => authorize(p, "r3-open", 1n, 3, false));
  authorize(p, "r2-refund", 10000n, 3, false);
});
test("R-92 | immediately prefer oldest ready pool and reserve BTC for live rounds", () => {
  assert.equal(slotCount([775, 775, 775, 775], 1, p), 15);
  assert.equal(slotCount([454, 200], 1, p), 0);
  const options = [
    { letter: "A", previous: 2 },
    { letter: "B", previous: 1 },
  ];
  assert.equal(select(options, () => true, 0, p).letter, "B");
  assert.equal(select(options, (n) => n === 2, 0, p).letter, "A");
  assert.equal(
    select(options, () => true, 12, p),
    undefined,
  );
  assert.equal(
    select(options, () => false, 1, p),
    undefined,
  );
});
test("R-92 | new Testnet3 periods accept up to 2,000 tickets", () => {
  assert.equal(config(p).slots, 2000);
  assert.equal(config({ ...p, slots: 32 }).slots, 32);
  for (const slots of [4, 2001, 10.5])
    assert.throws(() => config({ ...p, slots }));
});
test("R-92 | collect the admitted prefix in bounded batches without reordering", async () => {
  const { collectionBatch } = await import("./policy.mjs");
  const incoming = Array.from({ length: 2000 }, (_, i) => i);
  const next = collectionBatch(incoming);
  assert.deepEqual(next, incoming.slice(0, 64));
  assert.deepEqual(collectionBatch(incoming.slice(1984)), incoming.slice(1984));
  assert.equal(incoming.length, 2000);
});

test("R-94 | ready pools progress independently and rotate after a deferral", () => {
  const pools = [
    { letter: "K", previous: 165 },
    { letter: "L", previous: 166 },
  ];
  const legacy = config({ ...p, intervalSeconds: 4800 });
  assert.equal(select(pools, () => true, 3, legacy).letter, "K");
  assert.equal(select(pools, () => true, 3, legacy, 165).letter, "L");
  assert.equal(select(pools, () => true, 3, legacy, 166).letter, "K");
  assert.equal(select(pools, (n) => n === 165, 11, p, 165).letter, "K");
  assert.equal(
    select(pools, () => true, 12, p, 165),
    undefined,
  );
});

test("R-94 | twelve openings at one tip use distinct targets within depth bounds", async () => {
  const { nextTarget } = await import("./policy.mjs");
  const used = [];
  for (let i = 0; i < 12; i++) {
    const target = nextTarget(5436587, 5436000, used, p);
    assert.equal(target, 5436625 + i);
    used.push(target);
  }
  assert.equal(nextTarget(100, 151, [138, 152], p), 153);
  assert.equal(nextTarget(100, 101, [138, 140], p), 139);
  for (const tip of [null, -1, NaN, 4294967295])
    assert.throws(() => nextTarget(tip, 1, [], p));
  assert.throws(() => nextTarget(100, 1, [undefined], p));
});
