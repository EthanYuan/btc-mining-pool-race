import assert from "node:assert/strict";
export function releaseAllowed(receipt, missing, coins) {
  return missing === true && inputsBack(receipt, coins);
}
function inputsBack(receipt, coins) {
  const inputs = receipt.inputs ?? [receipt.input];
  return (
    inputs.length > 0 &&
    inputs.every((id) =>
      coins.some(
        (c) => c.status.confirmed === true && c.txid + ":" + c.vout === id,
      ),
    )
  );
}
export function nextStep({ receipt, seal, tip, last, confirmed, at }) {
  const same = receipt?.blockHash === seal;
  if (same && confirmed && at <= last) return "settle";
  if (tip >= last) return "scan";
  if (!receipt) return "send";
  return same ? "retry" : "replace";
}
export function verifyBlock(meta, height, id, raw) {
  assert.equal(meta.height, height);
  assert.equal(meta.id, id);
  assert.ok(
    raw.length > 80 && raw.length === meta.size,
    "incomplete Bitcoin block",
  );
}
// A negative result only covers this particular seal and Bitcoin fork.
// Bound work per pass so one backfill cannot block other pools.
export async function scan({
  first,
  last,
  seal,
  hash,
  readBlock,
  save,
  prior,
  limit = 5,
}) {
  assert.ok(
    Number.isSafeInteger(first) &&
      first >= 0 &&
      Number.isSafeInteger(last) &&
      last >= 0,
  );
  const anchor = await hash(last);
  const resume =
    prior?.anchor === anchor &&
    prior.seal === seal &&
    prior.first === first &&
    prior.last === last;
  let next = resume ? prior.next : last,
    match = resume ? prior.match : undefined;
  assert.ok(
    Number.isSafeInteger(next) &&
      next <= last &&
      next >= Math.min(last, first - 1),
  );
  while (!match && next >= first && limit-- > 0) {
    let hits;
    try {
      hits = await readBlock(next);
    } catch (e) {
      assert.equal(await hash(last), anchor, "Bitcoin reorg");
      save({ anchor, first, last, seal, next, complete: false });
      throw e;
    }
    if (hits.length) {
      const { txid, height, index } = hits[0];
      assert.equal(height, next);
      assert.ok(index > 0);
      match = { txid, height, index };
    }
    next--;
  }
  assert.equal(await hash(last), anchor, "Bitcoin reorg");
  const result = {
    anchor,
    first,
    last,
    seal,
    next,
    match,
    complete: !!match || next < first,
  };
  save(result);
  return result;
}

// A transaction may leave the mempool after the refund confirms. Preserve
// the receipt for audit and check again only if its inputs reappear.
export async function stillReserved(row, closed, coins, lookup) {
  if (!closed || !inputsBack(row, coins)) return true;
  try {
    assert.match(row.txid, /^[a-f0-9]{64}$/);
    return !releaseAllowed(row, await lookup(row), coins);
  } catch {
    return true;
  }
}
