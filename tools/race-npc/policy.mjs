import assert from "node:assert/strict";
import { randomInt } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const hash = /^0x[0-9a-f]{64}$/;
const positive = (n) => Number.isSafeInteger(n) && n > 0;
const unique = (a) =>
  Array.isArray(a) && a.length > 0 && new Set(a).size === a.length;
export function validate(c) {
  assert.equal(c.network, "Testnet3");
  const u = new URL(c.feed);
  assert.ok(
    u.protocol === "https:" &&
      !u.username &&
      !u.password &&
      !u.search &&
      !u.hash,
  );
  assert.ok(
    typeof c.manifest === "string" &&
      c.manifest &&
      typeof c.state === "string" &&
      c.state,
  );
  assert.ok(unique(c.pools) && c.pools.every((id) => hash.test(id)));
  assert.ok(
    unique(c.accounts) &&
      c.accounts.every(
        (s) => typeof s === "string" && /^[a-zA-Z0-9_-]{1,48}$/.test(s),
      ),
  );
  assert.ok(
    c.stake.length === 2 &&
      c.stake.every(positive) &&
      c.stake[0] <= c.stake[1] &&
      c.stake[1] <= 1e8,
  );
  assert.ok(positive(c.marginSeconds) && c.marginSeconds >= 90);
  assert.ok(positive(c.maxFeeShannons) && c.maxFeeShannons <= 1000000);
  if (c.maxTotalCKB !== undefined) assert.ok(positive(c.maxTotalCKB));
  if (c.pollSeconds !== undefined)
    assert.ok(positive(c.pollSeconds) && c.pollSeconds >= 15);
}
export function choices(c, r) {
  const count = r.groups.length;
  assert.ok(count > 0);
  const shuffled = Array.from({ length: count }, (_, i) => i);
  for (let i = count - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return c.accounts.map((account, i) => ({
    account,
    player: i + 1,
    choice: shuffled[i] ?? randomInt(count),
    stakeCKB: randomInt(c.stake[0], c.stake[1] + 1),
  }));
}
export function eligible(c, r, now, tip, remaining) {
  const t = r.terms;
  return (
    r.phase === "open" &&
    r.openingConfirmed &&
    t.currentSpv &&
    c.pools.includes(r.pool) &&
    /^0x[0-9a-f]{64}:[0-9]+$/.test(r.openingRef) &&
    now + c.marginSeconds < t.betDeadline &&
    Number.isSafeInteger(tip) &&
    tip + Math.ceil((t.sealDeadline - now) / 600) + 1 <=
      r.height - t.leadBlocks &&
    BigInt(c.stake[0]) * 100000000n >= t.minStake &&
    remaining > 0 &&
    r.count + remaining <= t.maxBets
  );
}
export function auditBet(c, r, p, owner, d) {
  assert.equal(d.pool, r.pool);
  assert.equal(d.period, r.period);
  assert.equal(d.payout, owner);
  assert.equal(d.amount, BigInt(p.stakeCKB) * 100000000n);
  assert.equal(d.choice, p.choice);
  assert.ok(d.fee > 0n && d.fee <= BigInt(c.maxFeeShannons));
  assert.ok(d.clean);
}
export function receipt(dir, r, account) {
  assert.match(r.openingRef, /^0x[0-9a-f]{64}:[0-9]+$/);
  assert.match(account, /^[a-zA-Z0-9_-]{1,48}$/);
  return join(
    dir,
    r.openingRef.replace(":", "-") + "." + account + ".bet.json",
  );
}
// Never automatically replay an ambiguous broadcast. The hash exists before the RPC call.
export function reserve(dir, r, account, data) {
  writeFileSync(receipt(dir, r, account), JSON.stringify(data) + "\n", {
    flag: "wx",
    mode: 0o600,
    flush: true,
  });
}
export function limit(c, dir, next) {
  if (c.maxTotalCKB === undefined) return;
  let sum = BigInt(next);
  for (const file of readdirSync(dir).filter((name) =>
    name.endsWith(".bet.json"),
  )) {
    const v = JSON.parse(readFileSync(join(dir, file), "utf8"));
    assert.ok(positive(v.stakeCKB));
    sum += BigInt(v.stakeCKB);
  }
  assert.ok(sum <= BigInt(c.maxTotalCKB), "Cumulative stake limit reached");
}
