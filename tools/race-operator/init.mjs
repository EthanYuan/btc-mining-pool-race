import { sources } from "./bitcoin-sources.mjs";
// Import Ready outputs into an empty directory. Never sign or send a transaction here.
import assert from "node:assert/strict";
import fs from "node:fs";
import { ccc } from "@ckb-ccc/core";
import { p2wpkh, TEST_NETWORK } from "@scure/btc-signer";
import { secp256k1 } from "@noble/curves/secp256k1.js";
import * as r from "../../race-sdk/dist/index.js";
import * as rt from "../../race-sdk/runtime.mjs";
import { config } from "./policy.mjs";

process.umask(0o077);
const read = (file) => JSON.parse(fs.readFileSync(file, "utf8"));
const p = config(read("policy.json"));
assert.equal(p.network, "Testnet3");
const feed = read("feed.testnet3.json"),
  manifest = read("testnet3.json");
const expected = read(
  new URL("../../deployments/testnet3.json", import.meta.url),
);
const endpoints = read(
  new URL("../../config/feed.testnet3.example.json", import.meta.url),
);
assert.equal(feed.network, p.network);
assert.equal(manifest.network, p.network);
assert.equal(manifest.ckbGenesis, expected.ckbGenesis);
assert.equal(manifest.bitcoinGenesis, expected.bitcoinGenesis);
assert.equal(feed.ckbRpc, endpoints.ckbRpc);
assert.equal(feed.bitcoinApi, endpoints.bitcoinApi);
assert.ok(
  process.env.CREDENTIALS_DIRECTORY,
  "Supply isolated testnet credentials",
);
assert.ok(
  !fs
    .readdirSync(".")
    .some((f) => /^r\d+-|^(wallets|status|ui-address)\.json$/.test(f)),
  "Use an empty state directory",
);
const client = new ccc.ClientPublicTestnet({ url: feed.ckbRpc, fallbacks: [] });
const bitcoin = sources(
  feed.bitcoinApi,
  p.bitcoinFallbacks ??
    read(new URL("./testnet3.example.json", import.meta.url)).bitcoinFallbacks,
  manifest.bitcoinGenesis,
);
const btc = new r.BitcoinSource(feed.bitcoinApi, bitcoin.fetch);
const d = await r.verifyNetwork(manifest, client, btc);
const code = fs.readFileSync(
  new URL("../../build/preflight-testnet3/mining-pool-race", import.meta.url),
);
assert.equal(ccc.hashCkb(code), d.codeHash);
assert.equal(
  (await r.loadBorn(client, d.cellDep.outPoint)).cell.outputData,
  ccc.hexFrom(code),
);
async function identity(name, player) {
  assert.match(name, /^[A-Za-z0-9_-]{1,48}$/);
  const file = process.env.CREDENTIALS_DIRECTORY + "/" + name + ".key";
  const stat = fs.lstatSync(file);
  assert.ok(stat.isFile() && stat.size === 32 && !(stat.mode & 0o077));
  const sk = fs.readFileSync(file);
  try {
    const payment = p2wpkh(secp256k1.getPublicKey(sk, true), TEST_NETWORK);
    const address = player
      ? await ccc.Address.fromKnownScript(
          client,
          ccc.KnownScript.OmniLock,
          ccc.hexFrom([4, ...payment.script.slice(2), 0]),
        )
      : await new ccc.SignerCkbPrivateKey(
          client,
          sk,
        ).getRecommendedAddressObj();
    return {
      name,
      ckb: address.toString(),
      bitcoin: payment.address,
      scriptPubKey: ccc.hexFrom(payment.script),
      lock: address.script,
      lockHash: address.script.hash(),
    };
  } finally {
    sk.fill(0);
  }
}
const op = await identity("operator", false);
const out = new Map([["wallets.json", [op]]]);
if (p.npc) {
  const cfg = read("npc.json");
  assert.equal(cfg.network, p.network);
  assert.deepEqual(cfg.accounts, [
    "player1",
    "player2",
    "player3",
    "player4",
    "player5",
  ]);
  assert.deepEqual(cfg.stake, [p.minimumCKB, p.maximumCKB]);
  assert.equal(cfg.state, "npc");
  assert.equal(cfg.manifest, "testnet3.json");
  const players = await Promise.all(
    cfg.accounts.map((name) => identity(name, true)),
  );
  assert.equal(new Set([op, ...players].map((x) => x.bitcoin)).size, 6);
  for (const a of players) assert.equal(cfg.lockHashes[a.name], a.lockHash);
  out.set("ui-address.json", players);
}
const checkMap = (value) => {
  const digest = ccc.hashCkb(r.checkedPoolMap(value.map));
  assert.equal(digest, value.poolMapHash);
  return digest;
};
assert.equal(
  new Set(Object.values(p.targets)).size,
  Object.keys(p.targets).length,
);
for (const [letter, n] of Object.entries(p.targets)) {
  const pool = feed.watch.pools[letter.charCodeAt(0) - 65];
  assert.ok(pool);
  const live = await rt.locate(d, client, pool);
  const a = r.readRound(d, live.cell);
  assert.equal(a.phase, 3, "Only import a Ready output");
  assert.ok(
    a.config.operatorLock.eq(op.lock),
    "Operator does not control this pool",
  );
  const map = read("map-" + letter + ".json");
  assert.equal(checkMap(map), a.config.poolMapHash);
  const f = "r" + n + "-";
  out.set(f + "map.json", map);
  out.set(f + "open-terms.json", {
    pool,
    letter,
    period: Number(a.period),
    targetHeight: a.config.targetHeight,
  });
  out.set(f + "result.json", { carry: String(a.carry) });
  out.set(f + "settle.json", {
    hash: live.cell.outPoint.txHash,
    status: "committed",
  });
}
for (const [name, value] of out)
  fs.writeFileSync(name, JSON.stringify(value, null, 2) + "\n", {
    flag: "wx",
    mode: 0o600,
  });
console.log("Ready pools verified", Object.keys(p.targets).join(", "));
