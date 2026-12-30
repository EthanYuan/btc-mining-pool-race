import assert from "node:assert/strict";

const size = 96;

// Reuse a contiguous prefix only while its last block remains canonical.
// The cache stores observations, never a list of eligible runners.
export async function sampleWindow(btc, tip, cache) {
  const last = tip - 2,
    start = last - size + 1;
  assert.ok(Number.isSafeInteger(tip) && start >= 0);
  const endHash = await btc.hash(last);
  const old = cache.load();
  const raw = [];
  if (
    old &&
    Number.isSafeInteger(old.start) &&
    old.start <= start &&
    old.last >= start &&
    old.last <= last &&
    Array.isArray(old.raw) &&
    old.last === old.start + old.raw.length - 1 &&
    old.raw.length <= size &&
    old.endHash === (await btc.hash(old.last))
  ) {
    raw.push(...old.raw.slice(start - old.start));
  }
  while (raw.length < size) {
    const next = start + raw.length;
    const rows = await Promise.all(
      Array.from({ length: Math.min(3, size - raw.length) }, (_, i) =>
        btc.at(next + i, 0),
      ),
    );
    for (const [i, row] of rows.entries()) {
      assert.equal(row.height, next + i);
      assert.equal(row.index, 0);
      raw.push(row.raw);
    }
  }
  assert.equal(await btc.hash(last), endHash, "Bitcoin reorg during sampling");
  const snapshot = { start, last, endHash, raw };
  cache.store(snapshot);
  return snapshot;
}
