import assert from "node:assert/strict";
import { test } from "node:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
test("the operator rejects undeployed and mainnet profiles before loading a signer", () => {
  for (const [name, reason] of [
    ["feed.example", /deployment required/],
    ["feed.testnet3.example", /deployment required/],
    ["feed.mainnet.example", /expected Testnet3 or Testnet4/],
  ]) {
    const p = spawnSync(
      process.execPath,
      [
        "race.mjs",
        "run",
        "../config/" + name + ".json",
        "../config/operator.example.json",
        "--send",
      ],
      { encoding: "utf8", env: {} },
    );
    assert.notEqual(p.status, 0);
    assert.match(p.stderr, reason);
    assert.equal(p.stdout, "");
  }
});

test("R-92: refuse a mismatched manifest before operator actions", () => {
  const read = (file) => JSON.parse(readFileSync(file, "utf8"));
  const dir = mkdtempSync(join(tmpdir(), "race-network-"));
  try {
    const file = join(dir, "feed.json");
    const profile = read("../config/feed.testnet3.example.json");
    const three = read("../deployments/testnet3.json");
    const four = read("../deployments/testnet.json");
    writeFileSync(
      file,
      JSON.stringify({ ...profile, manifest: "network.json" }),
    );
    for (const [change, reason] of [
      [four, /network mismatch/],
      [{ protocolVersion: 3 }, /protocol/],
      [{ ckbGenesis: "0x" + "00".repeat(32) }, /genesis/],
      [{ bitcoinGenesis: four.bitcoinGenesis }, /genesis/],
    ]) {
      writeFileSync(
        join(dir, "network.json"),
        JSON.stringify({ ...three, ...change }),
      );
      const result = spawnSync(
        process.execPath,
        ["race.mjs", "run", file, file],
        {
          encoding: "utf8",
          env: {},
        },
      );
      assert.notEqual(result.status, 0);
      assert.match(result.stderr, reason);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
