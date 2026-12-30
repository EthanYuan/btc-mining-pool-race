import { test } from "node:test";
import assert from "node:assert/strict";
import { fee, bitcoinFee, privateLedger } from "./observer.mjs";
test("R-94 transaction fees use exact inputs, reject missing prevouts and negative amounts", () => {
  const prev = { capacity: "0x20000000000001" };
  assert.equal(fee([prev], [{ capacity: "0x20000000000000" }]), 1n);
  assert.throws(() => fee([undefined], []));
  assert.throws(() => fee([{ capacity: "0x0" }], [prev]));
  assert.equal(bitcoinFee([10000n], [9500n, 0n]), 500n);
  assert.throws(() => bitcoinFee([], []));
});
test("R-94 no evidence is not a free commitment", () => {
  const out = privateLedger([
    {
      ckb: [{ tx: "a", fee: "100" }],
      btc: null,
      share: "200",
      base: "100",
      pool: "x",
      closed: false,
    },
  ]);
  assert.equal(out.pendingBitcoin, 1);
  assert.equal(out.ckbFees, "100");
  assert.equal(out.share, "200");
  assert.equal(out.base, "100");
});
