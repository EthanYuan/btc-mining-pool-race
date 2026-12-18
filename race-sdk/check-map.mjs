// Offline size and hash check for generated or hand-edited pool maps.
import { readFileSync } from "node:fs";
import { ccc } from "@ckb-ccc/core";
import { checkedPoolMap, MAX_POOL_MAP_BYTES } from "./dist/index.js";

if (process.argv.length !== 3) throw Error("Usage: node race-sdk/check-map.mjs MAP.json");
const input = JSON.parse(readFileSync(process.argv[2], "utf8"));
const map = input.map;
const encoded = checkedPoolMap(map);
const poolMapHash = ccc.hashCkb(encoded);
console.log(JSON.stringify({
  groups: map.length,
  scripts: map.reduce((sum, group) => sum + group.scripts.length, 0),
  mapBytes: encoded.length,
  remainingBytes: MAX_POOL_MAP_BYTES - encoded.length,
  poolMapHash,
}, null, 2));
if (input.poolMapHash !== undefined && input.poolMapHash !== poolMapHash)
  throw Error("Stored poolMapHash does not match these scripts, tags and names");
