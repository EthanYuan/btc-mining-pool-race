import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  validate,
  choices,
  reserve,
  eligible,
  auditBet,
  limit,
} from "./policy.mjs";

const ref = "0x" + "a".repeat(64) + ":0";
const pool = "0x" + "b".repeat(64);
const cfg = {
  network: "Testnet3",
  feed: "https://example.org/testnet3",
  manifest: "deployment.json",
  state: "runs",
  accounts: ["a", "b", "c", "d", "e"],
  pools: [pool],
  stake: [300, 310],
  maxFeeShannons: 1000000,
  marginSeconds: 120,
};
const round = {
  phase: "open",
  pool,
  openingConfirmed: true,
  openingRef: ref,
  event: 7,
  count: 27,
  groups: [1, 2, 3, 4],
  period: "1",
  height: 150,
  terms: {
    minStake: 30000000000n,
    currentSpv: true,
    betDeadline: 1121,
    maxBets: 32,
    leadBlocks: 6,
    sealDeadline: 2321,
  },
};
test("R-92 | only configured test accounts, pinned pools and HTTPS feeds", () => {
  validate(cfg);
  for (const change of [
    { network: "mainnet" },
    { accounts: ["a", "a"] },
    { accounts: ["../a"] },
    { accounts: [] },
    { pools: [] },
    { stake: [310, 300] },
    { maxFeeShannons: 1000001 },
    { feed: "http://example.org" },
    { feed: "https://a:b@example.org" },
    { marginSeconds: 10 },
  ])
    assert.throws(() => validate({ ...cfg, ...change }));
});
test("R-92 | five accounts cover four horses, amounts and positions remain valid", () => {
  const picks = choices(cfg, round);
  assert.equal(picks.length, 5);
  assert.equal(new Set(picks.map((x) => x.choice)).size, 4);
  assert.ok(
    picks.every(
      (p, i) =>
        p.stakeCKB >= 300 &&
        p.stakeCKB <= 310 &&
        p.player === i + 1 &&
        p.choice < 4 &&
        p.choice >= 0,
    ),
  );
  assert.throws(() => choices(cfg, { ...round, groups: [] }));
});
test("R-92 | preserve room, opening depth and both closing margins", () => {
  assert.ok(eligible(cfg, round, 1000, 100, 5));
  for (const patch of [
    { pool: ref },
    { phase: "sealed" },
    { openingConfirmed: false },
    { height: 108 },
    { count: 28 },
    { terms: { ...round.terms, betDeadline: 1120 } },
  ])
    assert.ok(!eligible(cfg, { ...round, ...patch }, 1000, 100, 5));
  assert.ok(eligible(cfg, { ...round, count: 30 }, 1000, 100, 2));
});
test("R-92 | a pending broadcast blocks another entry after restart", () => {
  const dir = mkdtempSync(join(tmpdir(), "race-npc-"));
  try {
    const receipt = { hash: pool, feeShannons: "800", stakeCKB: 305 };
    reserve(dir, round, "a", receipt);
    assert.throws(() => reserve(dir, round, "a", receipt));
    reserve(dir, round, "b", receipt);
    assert.throws(() => limit({ ...cfg, maxTotalCKB: 914 }, dir, 305));
    limit({ ...cfg, maxTotalCKB: 915 }, dir, 305);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
test("R-92 | check payout, period, stake, horse, network fee and inputs before broadcast", () => {
  const p = { stakeCKB: 300, choice: 1 },
    data = {
      pool,
      period: "1",
      payout: "a",
      choice: 1,
      amount: 30000000000n,
      fee: 1000n,
      clean: true,
    };
  auditBet(cfg, round, p, "a", data);
  for (const change of [
    { pool: ref },
    { period: "2" },
    { payout: "b" },
    { choice: 2 },
    { amount: 10n },
    { fee: 1000001n },
    { fee: 0n },
    { clean: false },
  ])
    assert.throws(() => auditBet(cfg, round, p, "a", { ...data, ...change }));
});

test("R-92 | five players select distinct entries across a larger field", () => {
  for (const size of [5, 6, 12, 16, 32]) {
    const picks = choices(cfg, { ...round, groups: Array(size).fill({}) });
    assert.equal(picks.length, 5);
    assert.equal(new Set(picks.map(p => p.choice)).size, 5);
    assert.ok(picks.every(p => p.choice >= 0 && p.choice < size));
  }
});
