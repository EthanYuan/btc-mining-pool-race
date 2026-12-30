import assert from "node:assert/strict";
export function config(p) {
  if (p.network === "Mainnet") {
    assert.deepEqual(p, { network: "Mainnet", mode: "read-only" });
    return p;
  }
  assert.equal(p.network, "Testnet3");
  assert.equal(p.mode, "operate");
  for (const k of [
    "firstJob",
    "entrySeconds",
    "reviewSeconds",
    "minimumCKB",
    "maximumCKB",
    "depth",
    "slots",
    "maxUnresolved",
  ])
    assert.ok(Number.isSafeInteger(p[k]) && p[k] > 0, k);
  assert.ok(p.entrySeconds >= 600 && p.reviewSeconds >= 1200);
  assert.ok(
    p.slots >= 5 && p.slots <= 2000 && p.depth > p.leadBlocks + p.resultDepth,
  );
  assert.equal(p.leadBlocks, 6);
  assert.equal(p.resultDepth, 5);
  assert.equal(p.minimumCKB, 300);
  assert.ok(p.maximumCKB >= 300 && p.maximumCKB <= 310);
  assert.equal(p.feePerCommitSat, 160);
  assert.equal(p.changeFloor, 295);
  assert.ok(typeof p.freeFaucet === "boolean" && typeof p.npc === "boolean");
  assert.ok(Object.keys(p.targets).length > 0);
  for (const [k, v] of Object.entries(p.targets)) {
    assert.match(k, /^[A-Z]$/);
    assert.ok(Number.isSafeInteger(v) && v > 0 && v < p.firstJob);
  }
  return p;
}
export function authorize(p, name, fee, next, opening) {
  assert.equal(config(p).network, "Testnet3");
  assert.ok(fee > 0n && fee <= 1000000n);
  const m =
    /^r([1-9][0-9]*)-(open|collect-[0-9a-f]{16}|seal|request|refund|settle)$/.exec(
      name,
    );
  assert.ok(m);
  const n = Number(m[1]);
  if (m[2] === "open") assert.ok(opening && n === next && n >= p.firstJob);
  else assert.ok(n < next);
}
// Keep the one-input price. Allow up to 69 additional vbytes per native
// P2WPKH input, then verify the final signed size before broadcast.
const maxInputs = 4;
const extra = 69;
export function commitFee(n) {
  assert.ok(Number.isInteger(n) && n >= 1 && n <= maxInputs);
  return 160 + extra * (n - 1);
}
// Values must be in descending order. Do not spend uneconomic dust.
export function pickValues(values, p) {
  let total = 0;
  for (let i = 0; i < Math.min(values.length, maxInputs); i++) {
    if (values[i] <= extra) break;
    total += values[i];
    const count = i + 1,
      fee = commitFee(count),
      change = total - fee;
    if (change >= p.changeFloor) return { count, fee, change };
  }
}
// Simulate confirmed change, never counting a coin twice. Collapse all
// single-input runs arithmetically, then apply the same fallback as signing.
export function slotCount(values, due, p) {
  let slots = 0;
  const small = [];
  function reserve(v) {
    const n = Math.max(0, Math.floor((v - p.changeFloor) / p.feePerCommitSat));
    slots += n;
    const change = v - n * p.feePerCommitSat;
    if (change > extra) small.push(change);
  }
  values.forEach(reserve);
  small.sort((a, b) => a - b);
  while (small.length > 1) {
    const pick = pickValues(small.slice(-maxInputs).reverse(), p);
    if (!pick) break;
    small.length -= pick.count;
    slots++;
    reserve(pick.change);
    // Insert the residual change back into the sorted suffix.
    for (let i = small.length - 1; i > 0 && small[i] < small[i - 1]; i--) {
      [small[i], small[i - 1]] = [small[i - 1], small[i]];
    }
  }
  return slots - due;
}
// A deferred pool yields to the next Ready pool for one pass.
export function select(options, ready, count, p, after = 0) {
  if (count >= p.maxUnresolved) return;
  const waiting = options
    .filter((s) => ready(s.previous))
    .sort((a, b) => a.previous - b.previous);
  return waiting.find((s) => s.previous > after) ?? waiting[0];
}

export function nextTarget(tip, previous, active, p) {
  for (const h of [tip, previous, ...active])
    assert.ok(Number.isSafeInteger(h) && h >= 0 && h <= 0xffffffff);
  const taken = new Set(active);
  let target = Math.max(tip + p.depth, previous + 1);
  while (taken.has(target)) target++;
  assert.ok(target + p.resultDepth <= 0xffffffff);
  return target;
}

// auditPool orders eligible bets by birth height. Re-audit the new cell
// after each collection instead of reusing a stale tail.
export function collectionBatch(eligible) {
  return eligible.slice(0, 64);
}
