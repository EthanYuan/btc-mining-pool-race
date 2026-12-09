// Replay the exact CKB-VM cases. No second copy of the settlement vectors.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ccc } from "@ckb-ccc/core";
import { proofCodec } from "@ckb-ccc/bitcoin";
import * as r from "./dist/index.js";
for (const action of ["settle", "rescue"]) {
  for (const fault of ["ok", "carry", "miss"]) {
    const parts = readFileSync(
      join(process.argv[2], action + "-" + fault),
      "utf8",
    )
      .trim()
      .split("\n")
      .map((x) => "0x" + x);
    const tx = ccc.Transaction.fromBytes(parts[0]);
    const cell = ccc.Cell.from({
      outPoint: tx.inputs[0].previousOutput,
      cellOutput: ccc.CellOutput.fromBytes(parts[1]),
      outputData: parts[2],
    });
    const spv = ccc.Cell.from({
      outPoint: tx.cellDeps[0].outPoint,
      cellOutput: ccc.CellOutput.fromBytes(parts[3]),
      outputData: parts[4],
    });
    const d = {
      ...cell.cellOutput.type,
      cellDep: tx.cellDeps[1],
      feeCeilingShannons: "1000000",
      spvTypeHash: spv.cellOutput.type.hash(),
    };
    const encoded = ccc.WitnessArgs.fromBytes(tx.witnesses[0]).inputType;
    const w = r.settlementCodec.decode(ccc.bytesFrom(encoded).slice(4));
    const a = proofCodec.decode(w.sealProof),
      b = proofCodec.decode(w.target.proof);
    const out = await r.settle(
      d,
      { cell, blockHash: parts[5], height: 40n, timestamp: 900000n },
      w.poolMap,
      { height: a.height, index: a.index, raw: w.sealTx },
      { height: b.height, index: b.index, raw: w.target.coinbase },
      { getCellLiveNoCache: async () => spv },
      async (q) => ({
        proof: q.height === a.height ? w.sealProof : w.target.proof,
        spv_client: {
          tx_hash: spv.outPoint.txHash,
          index: "0x" + spv.outPoint.index.toString(16),
        },
      }),
    );
    assert.deepEqual(
      out.outputs.map((x) => x.toBytes()),
      tx.outputs.map((x) => x.toBytes()),
    );
    assert.deepEqual(out.outputsData, tx.outputsData);
    assert.equal(out.witnesses[0], tx.witnesses[0]);
    assert.deepEqual(
      out.inputs.map((i) => i.toBytes()),
      tx.inputs.map((i) => i.toBytes()),
    );
    assert.equal(out.headerDeps.length, action === "settle" ? 1 : 0);
    console.log("VM ↔ SDK", action, fault, "OK");
  }
}
