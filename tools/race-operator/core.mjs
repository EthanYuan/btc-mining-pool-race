import { sources } from "./bitcoin-sources.mjs";
import { ccc } from "@ckb-ccc/core";
import * as r from "../../race-sdk/dist/index.js";
import * as rt from "../../race-sdk/runtime.mjs";
import * as b from "@ckb-ccc/bitcoin";
import fs from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import assert from "node:assert/strict";
const read = (f) => JSON.parse(fs.readFileSync(f)),
  json = (x) =>
    JSON.stringify(x, (_, v) => (typeof v === "bigint" ? v.toString() : v), 2) +
    "\n",
  save = (f, x) => {
    fs.writeFileSync(f + ".tmp", json(x), { mode: 0o600 });
    fs.renameSync(f + ".tmp", f);
  },
  exists = fs.existsSync;
const wallets = read("wallets.json"),
  op = wallets[0],
  manifest0 = read("testnet3.json"),
  feed0 = read("feed.testnet3.json"),
  rpc = feed0.ckbRpc,
  api = feed0.bitcoinApi,
  proofRpc = "https://spv-testnet.rgbpp.com";
const client = new ccc.ClientPublicTestnet({ url: rpc, fallbacks: [] }),
  bitcoin = sources(
    api,
    read("policy.json").bitcoinFallbacks ??
      read(new URL("./testnet3.example.json", import.meta.url))
        .bitcoinFallbacks,
    manifest0.bitcoinGenesis,
  ),
  btc = new r.BitcoinSource(api, bitcoin.fetch);
const tip = async () => await client.getTipHeader();
const now = () => Math.floor(Date.now() / 1000);
const known = () => {
  assert.equal(manifest0.network, "Testnet3");
  assert.equal(feed0.network, "Testnet3");
  assert.equal(read("policy.json").network, "Testnet3");
  const ref = read(new URL("../../deployments/testnet3.json", import.meta.url));
  const endpoints = read(
    new URL("../../config/feed.testnet3.example.json", import.meta.url),
  );
  assert.equal(manifest0.ckbGenesis, ref.ckbGenesis);
  assert.equal(manifest0.bitcoinGenesis, ref.bitcoinGenesis);
  assert.equal(api, endpoints.bitcoinApi);
  assert.equal(rpc, endpoints.ckbRpc);
  assert.ok(op.ckb.startsWith("ckt1") && op.bitcoin.startsWith("tb1q"));
};
const genesis = async () => {
  known();
  const [c, b] = await Promise.all([
    client.getHeaderByNumberNoCache(0),
    btc.hash(0),
  ]);
  assert.equal(c.hash, manifest0.ckbGenesis);
  assert.equal(b, manifest0.bitcoinGenesis);
};
const lock = (i) => ccc.Script.from(wallets[i].lock);
const key = (i) => {
  assert.equal(i, 0);
  assert.equal(op.name, "operator");
  assert.ok(process.env.CREDENTIALS_DIRECTORY);
  assert.ok(!exists("PAUSE") && !exists("STOP-WORKER"));
  const f = process.env.CREDENTIALS_DIRECTORY + "/operator.key";
  const info = fs.lstatSync(f);
  assert.ok(info.isFile() && info.size === 32 && !(info.mode & 0o077));
  return new Uint8Array(fs.readFileSync(f));
};
const signer = async (i) => {
  const s = new ccc.SignerCkbPrivateKey(client, key(i));
  assert.equal((await s.getRecommendedAddressObj()).toString(), wallets[i].ckb);
  return s;
};
async function plain(i) {
  const list = [];
  for await (const c of client.findCellsByLock(lock(i), null, true, "desc"))
    if (
      !c.cellOutput.type &&
      c.outputData === "0x" &&
      c.cellOutput.lock.eq(lock(i))
    )
      list.push(c);
  return list;
}
const sats = async () => {
  const x = await bitcoin.fetch(api + "/address/" + op.bitcoin + "/utxo", {
    signal: AbortSignal.timeout(18000),
  });
  assert.equal(x.status, 200);
  return await x.json();
};
async function probe(h, expected) {
  const coin = await btc.at(h, 0),
    q = { height: h, index: 0, depth: 5, txid: b.parseBitcoin(coin.raw).txid },
    service = b.proofRpc(proofRpc);
  const result = await service(q);
  const p = ccc.OutPoint.from({
    txHash: result.spv_client.tx_hash,
    index: result.spv_client.index,
  });
  const live = await r.loadBorn(client, p, true),
    script = live.cell.cellOutput.type,
    instance = script.hash();
  if (expected) assert.equal(instance, expected);
  const v = await b.fetchProof(client, service, instance, q);
  assert.equal(await btc.hash(v.client.height), v.client.hash);
  return {
    q,
    script,
    instance,
    dep: v.dep,
    client: v.client,
    checkedAt: now(),
    proofBytes: ccc.bytesFrom(v.proof).length,
  };
}
const error = (e) => {
  console.error(
    e.name,
    e.code || "operation deferred",
    String(e.stack)
      .split("\n")
      .filter((line) => line.startsWith("    at "))
      .slice(0, 3)
      .map((line) => line.replace(/file:\/\/.*\//, "").slice(0, 130)),
  );
  process.exitCode = 1;
};
export {
  r,
  rt,
  b,
  ccc,
  fs,
  read,
  json,
  save,
  exists,
  assert,
  wallets,
  op,
  manifest0,
  feed0,
  rpc,
  api,
  bitcoin,
  proofRpc,
  client,
  btc,
  tip,
  now,
  genesis,
  lock,
  key,
  signer,
  plain,
  sats,
  probe,
  sleep,
  error,
};
