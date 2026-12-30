import assert from "node:assert/strict";
import { parseBitcoin } from "@ckb-ccc/bitcoin";
import { ccc } from "@ckb-ccc/core";
import { groupScripts } from "../../race-sdk/dist/selection.js";
import { sampleWindow } from "./window.mjs";

export async function selectMap(btc, tip, { read, save, exists }, encode) {
  const file = "coinbase-window.json";
  const { start, last, endHash, raw } = await sampleWindow(btc, tip, {
    load: () => (exists(file) ? read(file) : undefined),
    store: (data) => save(file, data),
  });
  const map = groupScripts(
    raw.map((bytes) => {
      const tx = parseBitcoin(bytes);
      assert.ok(
        tx.inputs.length === 1 &&
          tx.inputs[0].txid === "0".repeat(64) &&
          tx.inputs[0].vout === 0xffffffff,
        "not coinbase",
      );
      return tx.outputs;
    }),
  );
  const encoded = encode(map);
  assert.ok(encoded.length <= 4096, "oversized pool map");
  const poolMapHash = ccc.hashCkb(encoded);
  assert.equal(await btc.height(), tip, "Bitcoin tip moved during selection");
  return { start, last, endHash, map, poolMapHash };
}
