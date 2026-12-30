import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import * as btc from "@scure/btc-signer";
import { pubECDSA } from "@scure/btc-signer/utils.js";
import { ccc } from "@ckb-ccc/core";
import {
  cellCommitment,
  buildPsbt,
  parseBitcoin,
  checkPayer,
} from "@ckb-ccc/bitcoin";
import { slotCount } from "./policy.mjs";
import { available, plan, resolveInputs, signCommitment } from "./coins.mjs";

const policy = { feePerCommitSat: 160, changeFloor: 295 };
const id = "1".repeat(64);
const row = (value, vout) => ({
  value,
  vout,
  status: { confirmed: true },
  txid: id,
});
test("R-92 | reserve existing rounds and spend four 295-sat outputs without a separate sweep", () => {
  assert.equal(slotCount([295, 295, 295, 295], 0, policy), 4);
  assert.equal(slotCount([295, 295, 295, 295], 3, policy), 1);
  assert.equal(slotCount([295, 295, 295, 295], 5, policy), -1);
  const next = plan(
    [0, 1, 2, 3].map((i) => row(295, i)),
    policy,
  );
  assert.equal(next.fee, 229);
  assert.equal(next.change, 361);
  assert.equal(next.count, 2);
  assert.equal(slotCount([454], 0, policy), 0);
  assert.equal(slotCount([455], 0, policy), 1);
  assert.equal(slotCount([262, 261], 0, policy), 0);
  assert.equal(slotCount([262, 262], 0, policy), 1);
  assert.equal(slotCount([200, 200, 200], 0, policy), 1);
  assert.equal(slotCount([165, 165, 165, 165], 0, policy), 0);
  assert.equal(slotCount([166, 166, 166, 166], 0, policy), 1);
  assert.equal(plan([row(295, 1), row(500, 2)], policy).inputs.length, 1);
});
test("R-92 | reserve all old and new receipt inputs, skip pending and reject duplicates", () => {
  const coins = [0, 1, 2, 3, 4, 5].map((i) => row(295, i));
  coins[5].status.confirmed = false;
  assert.throws(() => available(coins, [{ inputs: [] }]));
  const used = [{ input: id + ":0" }, { inputs: [id + ":1", id + ":2"] }];
  assert.deepEqual(
    available(coins, used).map((x) => x.vout),
    [3, 4],
  );
  assert.throws(() => available([coins[0], coins[0]], []));
  assert.throws(() => available([row(-1, 0)], []));
  assert.deepEqual(available([coins[5]], []), []);
  assert.deepEqual(available([coins[0], coins[2]], used), []);
});
test("R-92 | simulated slots agree with repeated selection and confirmed change", () => {
  for (let n = 1; n <= 90; n++) {
    let a = Array.from({ length: (n % 13) + 1 }, (_, i) =>
      row((i * 127 + n * 19) % 1111, i),
    );
    const expected = slotCount(
      a.map((c) => c.value),
      0,
      policy,
    );
    let count = 0;
    while (true) {
      const x = plan(a, policy);
      if (!x) break;
      a = a.filter((c) => !x.inputs.includes(c));
      a.push(row(x.change, 100 + count));
      count++;
      assert(count < 200);
    }
    assert.equal(count, expected);
  }
});
test("R-92 | validate every parent and sign all selected P2WPKH inputs offline", async () => {
  const key = randomBytes(32);
  const script = btc.p2wpkh(pubECDSA(key)).script;
  const own = ccc.hexFrom(script);
  const ref = {
    outPoint: { txHash: "0x" + "22".repeat(32), index: 0 },
    blockHash: "0x" + "33".repeat(32),
  };
  for (const values of [
    [455],
    [295, 295],
    [200, 200, 200],
    [166, 166, 166, 166],
  ]) {
    const parent = new btc.Transaction();
    parent.addInput({ txid: id, index: 0 });
    for (const value of values)
      parent.addOutput({ script, amount: BigInt(value) });
    const raw = ccc.hexFrom(parent.toBytes(true, false));
    const coins = values.map((v, i) => ({
      ...row(v, i),
      txid: parseBitcoin(raw).txid,
    }));
    const pick = plan(coins, policy);
    const funding = await resolveInputs(pick, own, async () => raw);
    const unsigned = buildPsbt(
      cellCommitment(ref),
      undefined,
      funding.inputs,
      funding.outputs,
      funding.fee,
    );
    const tx = signCommitment(unsigned, pick, own, ref, key);
    assert.equal(tx.verified.inputs.length, values.length);
    assert.equal(tx.verified.outputs[0].amount, BigInt(pick.change));
    assert.ok(tx.vsize <= pick.fee);
    for (let i = 0; i < values.length; i++)
      checkPayer(
        parseBitcoin("0x" + tx.hex),
        i,
        raw,
        "0x" + own.slice(6),
        true,
      );
    await assert.rejects(
      resolveInputs(pick, "0x0014" + "aa".repeat(20), async () => raw),
    );
    const copy = structuredClone(pick);
    copy.inputs.at(-1).value++;
    await assert.rejects(resolveInputs(copy, own, async () => raw));
  }
});
