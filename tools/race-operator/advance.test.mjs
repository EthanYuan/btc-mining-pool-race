import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  copyFileSync,
  writeFileSync,
  readFileSync,
  existsSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
const txid = "1".repeat(64),
  other = "2".repeat(64),
  input = "3".repeat(64);
const commit = {
  blockHash: "new",
  txid,
  inputs: [input + ":0"],
  ckbSeal: "seal",
  signedHex: "abab",
  submittedAt: 1,
};
function pass(params) {
  const dir = mkdtempSync(join(tmpdir(), "race-pass-"));
  const path = (k) => join(dir, "r7-" + k + ".json");
  const stub = (k, body) => writeFileSync(join(dir, k + ".mjs"), body);
  try {
    for (const f of ["advance.mjs", "recovery.mjs"])
      copyFileSync(new URL("./" + f, import.meta.url), join(dir, f));
    for (const [k, v] of Object.entries({
      "open-terms": {
        pool: "P",
        period: 7,
        termsHash: "terms",
        lastCommit: 10,
        depthHeight: 21,
      },
      seal: { hash: "seal", blockHash: params.reorg ? "old" : "new" },
      "open-probe": {},
      commit: params.noCommit ? null : commit,
      request: params.pending ? {} : null,
    }))
      if (v) writeFileSync(path(k), JSON.stringify(v));
    stub(
      "core",
      `
   import fs from "node:fs"; import assert from "node:assert/strict";export {fs,assert};
   const opts=${JSON.stringify(params)};
   export const read=f=>JSON.parse(fs.readFileSync(f)),save=(f,v)=>fs.writeFileSync(f,JSON.stringify(v)),exists=fs.existsSync,
    error=e=>{throw e}, now=()=>1000,genesis=async()=>{},lock=()=>0,api="https://example.invalid",bitcoin={agree:async()=>{},absent:async()=>!opts.http||opts.http===404,fetch:(...args)=>fetch(...args),broadcast:async body=>{assert.equal(body,"abab");console.log("replay")}},client={},manifest0={deployment:{}},
    ccc={hashCkb:()=>"terms",hexFrom:x=>x},btc={height:async()=>opts.tip??20,hash:async()=>"anchor"},
    b={parseBitcoin:()=>({txid:opts.corrupt?"bad":"${txid}"})},
    sats=async()=>opts.spent?[]:[{txid:"${input}",vout:0,status:{confirmed:true}}],
    r={verifyNetwork:async()=>{},checkCommitment:()=>{},configCodec:{encode:()=>""},loadBorn:async(_,point,live=true)=>{if(opts.pending&&live)throw Error("spent seal");return {blockHash:"new",height:42,timestamp:99,cell:{outPoint:point,cellOutput:{type:{args:"P"}}}}},
    readRound:()=>({phase:1,period:7,config:{operatorLock:{eq:()=>true},targetHeight:16,leadBlocks:6}})};
   globalThis.fetch=async(url,o={})=>{
    if(o.method==="POST"){assert.equal(o.body,"abab");console.log("replay");return new Response("${txid}")}
    if(url.endsWith("/status"))return Response.json({confirmed:false});
    return new Response(null,{status:opts.http??404});
   }
  `,
    );
    stub(
      "history",
      `export async function history(){return ${JSON.stringify({ anchor: "anchor", complete: !params.partial, match: params.hit ? { txid: other } : undefined })}}`,
    );
    stub("settle", 'console.log("settle")');
    stub("commit-btc", 'console.log("sign")');
    stub("timeout", 'export function timeout(){console.log("refund check")}');
    const result = spawnSync(process.execPath, ["advance.mjs", "--send", "7"], {
      cwd: dir,
      env: {},
      encoding: "utf8",
    });
    if (!params.corrupt) assert.equal(result.status, 0, result.stderr);
    return {
      out: result.stdout,
      code: result.status,
      retained: existsSync(path("commit")),
      selected: existsSync(path("selection"))
        ? JSON.parse(readFileSync(path("selection"))).txid
        : null,
      anchor: JSON.parse(readFileSync(path("seal"))).blockHash,
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
test("R-56 | replay identical bytes only while eligible", () => {
  assert.match(pass({ tip: 9 }).out, /replay/);
  for (const p of [{ spent: true }, { http: 200 }, { http: 429 }])
    assert.equal(pass({ tip: 9, ...p }).out, "");
  const bad = pass({ tip: 9, corrupt: true });
  assert.notEqual(bad.code, 0);
  assert.doesNotMatch(bad.out, /replay/);
});
test("R-57 | refresh the same canonical seal before signing", () => {
  const p = pass({ tip: 9, noCommit: true, reorg: true });
  assert.match(p.out, /sign/);
  assert.equal(p.anchor, "new");
  assert.doesNotMatch(
    pass({ tip: 9, noCommit: true, reorg: true, partial: true }).out,
    /sign|settle|refund check/,
  );
});
test("R-58 R-113 | expire only after a full scan and resume a spent seal", () => {
  const p = pass({ tip: 10 });
  assert.match(p.out, /refund check/);
  assert.equal(p.retained, false);
  assert.ok(pass({ spent: true }).retained);
  assert.ok(pass({ http: 429 }).retained);
  const q = pass({ partial: true });
  assert.doesNotMatch(q.out, /retired|refund check|sign|settle/);
  assert.ok(q.retained);
  assert.match(
    pass({ pending: true, noCommit: true, reorg: true }).out,
    /refund check/,
  );
});
test("R-59 | someone else supplied a valid commitment", () => {
  const p = pass({ hit: true });
  assert.equal(p.selected, other);
  assert.match(p.out, /settle/);
  assert.doesNotMatch(p.out, /refund check/);
});
