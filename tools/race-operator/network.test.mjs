import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { tmpdir } from "node:os";

test("R-92 | mainnet check needs neither credentials nor testnet modules", () => {
  const dir = mkdtempSync(join(tmpdir(), "race-network-"));
  try {
    writeFileSync(
      join(dir, "policy.json"),
      JSON.stringify({ network: "Mainnet", mode: "read-only" }),
    );
    const start = (flag) =>
      spawnSync(
        process.execPath,
        [fileURLToPath(new URL("./start.mjs", import.meta.url)), flag],
        { cwd: dir, env: {}, encoding: "utf8" },
      );
    assert.equal(start("--check").status, 0);
    for (const flag of ["--run-testnet3", "--init", "--claim-low"])
      assert.notEqual(start(flag).status, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
