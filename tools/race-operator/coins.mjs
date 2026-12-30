import assert from "node:assert/strict";
import { ccc } from "@ckb-ccc/core";
import {
  parseBitcoin,
  assertSignedPsbt,
  checkCommitment,
  cellCommitment,
} from "@ckb-ccc/bitcoin";
import { Transaction } from "@scure/btc-signer";
import { pickValues, commitFee } from "./policy.mjs";

const point = (x) => x.txid + ":" + x.vout;
export function available(utxos, receipts) {
  const used = new Set();
  for (const r of receipts) {
    const points = r.inputs ?? [r.input];
    assert.ok(Array.isArray(points) && points.length > 0);
    for (const id of points) {
      assert.match(id, /^[0-9a-f]{64}:(0|[1-9][0-9]*)$/);
      used.add(id);
    }
  }
  const seen = new Set();
  return utxos.filter((c) => {
    assert.match(c.txid, /^[0-9a-f]{64}$/);
    assert.ok(
      Number.isSafeInteger(c.vout) && c.vout >= 0 && c.vout < 0xffffffff,
    );
    assert.ok(
      Number.isSafeInteger(c.value) &&
        c.value >= 0 &&
        c.value <= 2100000000000000,
    );
    const id = point(c);
    assert(!seen.has(id), "duplicate UTXO");
    seen.add(id);
    return c.status.confirmed === true && !used.has(id);
  });
}
export function plan(coins, policy) {
  const sorted = coins
    .slice()
    .sort(
      (a, b) =>
        b.value - a.value || a.txid.localeCompare(b.txid) || a.vout - b.vout,
    );
  const pick = pickValues(
    sorted.map((x) => x.value),
    policy,
  );
  if (!pick) return;
  return { ...pick, inputs: sorted.slice(0, pick.count) };
}
export async function resolveInputs(pick, script, load) {
  assert.match(script, /^0x0014[0-9a-f]{40}$/);
  assert.equal(pick.inputs.length, pick.count);
  assert.equal(pick.fee, commitFee(pick.count));
  assert.ok(pick.change >= 295);
  const parents = new Map(),
    inputs = [];
  let total = 0n;
  for (const c of pick.inputs) {
    assert.equal(c.status.confirmed, true);
    if (!parents.has(c.txid)) parents.set(c.txid, await load(c.txid));
    const previousTx = parents.get(c.txid);
    const t = parseBitcoin(previousTx);
    assert.equal(t.txid, c.txid);
    assert.equal(t.outputs[c.vout].script, script);
    assert.equal(t.outputs[c.vout].amount, BigInt(c.value));
    total += BigInt(c.value);
    inputs.push({ previousTx, vout: c.vout });
  }
  const fee = BigInt(pick.fee);
  assert.equal(total - fee, BigInt(pick.change));
  return { inputs, outputs: [{ script, amount: total - fee }], fee };
}
export function signCommitment(unsigned, pick, script, ref, key) {
  const tx = Transaction.fromPSBT(ccc.bytesFrom(unsigned), {
    allowUnknownOutputs: true,
    allowUnknownInputs: true,
  });
  assert.equal(tx.inputsLength, pick.count);
  assert.equal(tx.fee, BigInt(commitFee(pick.count)));
  assert.equal(tx.sign(key), pick.count);
  const verified = assertSignedPsbt(unsigned, ccc.hexFrom(tx.toPSBT()));
  tx.finalize();
  assert.equal(verified.txid, tx.id);
  assert.deepEqual(verified.inputs.map(point), pick.inputs.map(point));
  assert.equal(verified.outputs.length, 2);
  assert.equal(verified.outputs[0].amount, BigInt(pick.change));
  assert.ok(verified.outputs[0].amount >= 295n);
  assert.equal(verified.outputs[0].script, script);
  assert.equal(verified.outputs[1].amount, 0n);
  assert.ok(verified.outputs[1].script.startsWith("0x6a2442544343"));
  checkCommitment(verified, cellCommitment(ref));
  assert.ok(tx.vsize <= pick.fee, "fee below one sat/vB");
  return {
    id: tx.id,
    verified,
    vsize: tx.vsize,
    hex: Buffer.from(tx.extract()).toString("hex"),
  };
}
