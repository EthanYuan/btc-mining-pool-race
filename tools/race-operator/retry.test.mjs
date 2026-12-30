import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, copyFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

test("R-113 | a refund request spent the seal, resume without requiring it live", () => {
  const dir = mkdtempSync(join(tmpdir(), "race-refund-"));
  try {
    const stub = (file, body) => writeFileSync(join(dir, file + ".mjs"), body);
    copyFileSync(
      new URL("./commit-btc.mjs", import.meta.url),
      join(dir, "commit-btc.mjs"),
    );
    stub(
      "core",
      `
      import assert from 'node:assert/strict'; export {assert}; export const read=()=>({lastCommit:100}), exists=f=>f==="r15-missed.json"||f==="r15-request.json",
        r={verifyNetwork:async()=>{},loadBorn:async()=>{throw Error("seal already spent")}},
        btc={height:async()=>Number(process.argv[4])},genesis=async()=>{},error=e=>{throw e},
        ccc={},json={},save={},op={},bitcoin={},api={},client={},tip={},now={},key={};
    `,
    );
    stub(
      "timeout",
      'export function timeout(n,send,h){console.log("timeout",n,send,h)}',
    );
    stub("capacity", "export const funding=null,policy=null");
    stub(
      "coins",
      "export const plan=null,resolveInputs=null,signCommitment=null",
    );
    const run = (height) =>
      spawnSync(
        process.execPath,
        ["commit-btc.mjs", "--send", "15", String(height)],
        { cwd: dir, env: {}, encoding: "utf8" },
      );
    const resumed = run(101);
    assert.equal(resumed.status, 0, resumed.stderr);
    assert.equal(resumed.stdout.trim(), "timeout 15 true 101");
    assert.equal(run(100).stdout.trim(), "timeout 15 true 100");
    assert.notEqual(run(99).status, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
