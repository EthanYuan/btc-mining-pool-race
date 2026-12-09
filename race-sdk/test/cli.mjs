import assert from "node:assert/strict";
import { test } from "node:test";
import { spawnSync } from "node:child_process";
test("the operator rejects undeployed and mainnet profiles before loading a signer", () => {
  for (const [name, reason] of [
    ["feed.example", /deployment required/],
    ["feed.mainnet.example", /expected Testnet4/],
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
