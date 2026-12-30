import {
  r,
  b,
  ccc,
  api,
  bitcoin,
  btc,
  client,
  lock,
  manifest0,
  genesis,
  assert,
  read,
  save,
  exists,
  fs,
  now,
  sats,
  error,
} from "./core.mjs";
import { history } from "./history.mjs";
import { releaseAllowed, nextStep } from "./recovery.mjs";
import { timeout } from "./timeout.mjs";

const n = Number(process.argv[3]),
  pre = "r" + n + "-",
  file = (k) => pre + k + ".json";
const has = (k) => exists(file(k)),
  get = (k) => read(file(k)),
  put = (k, v) => save(file(k), v);
const maySend = () =>
  assert.ok(!exists("PAUSE") && !exists("STOP-WORKER") && !has("result"));
async function query(path) {
  return bitcoin.fetch(api + path, {
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(18000),
  });
}
async function absent(row) {
  return releaseAllowed(row, await bitcoin.absent(row), await sats());
}
function retire(row) {
  maySend();
  assert.equal(get("commit").txid, row.txid);
  fs.renameSync(file("commit"), file("retired-" + row.txid));
  console.log("retired", row.txid);
}
async function checkSeal(seal, live) {
  const born = await r.loadBorn(client, { txHash: seal.hash, index: 0 }, live);
  assert.equal(born.blockHash, seal.blockHash);
}
async function retry(row, ref, last) {
  if (!row.signedHex || now() - row.submittedAt < 180 || !(await absent(row)))
    return;
  const tx = b.parseBitcoin(ccc.hexFrom(row.signedHex));
  assert.equal(tx.txid, row.txid);
  r.checkCommitment(tx, ref);
  assert.equal(
    (await r.loadBorn(client, ref.outPoint)).blockHash,
    ref.blockHash,
  );
  assert.ok((await btc.height()) < last);
  maySend();
  put("commit", { ...row, submittedAt: now() });
  await bitcoin.broadcast(row.signedHex, tx.txid);
  put("commit", { ...row, status: "broadcast", submittedAt: now() });
}
async function run() {
  assert.ok(Number.isSafeInteger(n) && n > 0 && process.argv[2] === "--send");
  maySend();
  if (has("settle")) return import("./settle.mjs");
  await genesis();
  const m = get("open-terms"),
    d = manifest0.deployment,
    seal = get("seal");
  await r.verifyNetwork(manifest0, client, btc);
  const pending = has("request");
  const born = await r.loadBorn(
    client,
    { txHash: seal.hash, index: 0 },
    !pending,
  );
  const a = r.readRound(d, born.cell);
  assert.equal(a.phase, 1);
  assert.ok(a.config.operatorLock.eq(lock(0)));
  assert.equal(born.cell.cellOutput.type.args, m.pool);
  assert.equal(Number(a.period), m.period);
  assert.equal(ccc.hashCkb(r.configCodec.encode(a.config)), m.termsHash);
  assert.equal(a.config.targetHeight - a.config.leadBlocks, m.lastCommit);
  const ref = { outPoint: born.cell.outPoint, blockHash: born.blockHash };
  const row = has("commit") ? get("commit") : null;
  const changed = seal.blockHash !== born.blockHash;
  if (row) {
    assert.equal(row.ckbSeal, seal.hash);
    assert.match(row.txid, /^[a-f0-9]{64}$/);
  }
  let status = { confirmed: false };
  if (row && row.blockHash === ref.blockHash) {
    const res = await query("/tx/" + row.txid + "/status");
    if (res.ok) status = await res.json();
    else if (res.status !== 404)
      console.warn("Bitcoin status unavailable", res.status);
  }
  if (status.confirmed)
    assert.equal(await btc.hash(status.block_height), status.block_hash);
  const tip = await btc.height(),
    last = m.lastCommit;
  const action = nextStep({
    receipt: row,
    seal: ref.blockHash,
    tip,
    last,
    confirmed: status.confirmed,
    at: status.block_height,
  });
  const settle = async (txid) => {
    if (
      tip < m.depthHeight &&
      has("commit-status") &&
      has("selection") &&
      get("selection").txid === txid
    )
      return;
    put("selection", { txid });
    return import("./settle.mjs");
  };
  if (action === "settle") return settle(row.txid);
  if (action === "retry") return retry(row, ref, last);
  if (changed || action === "replace" || action === "scan") {
    const end = Math.min(last, tip),
      prior = has("scan") ? get("scan") : undefined;
    const result = await history({
      probe: get("open-probe"),
      seal: born,
      instance: d.spvTypeHash,
      last: end,
      prior,
      save: (s) => put("scan", s),
    });
    console.log("scan", result.first, end, result.next, result.complete);
    if (!result.complete) return;
    await checkSeal({ ...seal, blockHash: born.blockHash }, !pending);
    if (!result.match) await bitcoin.agree(end, result.anchor);
    if (result.match) {
      if (
        row &&
        result.match.txid !== row.txid &&
        !status.confirmed &&
        (await absent(row))
      )
        retire(row);
      return settle(result.match.txid);
    }
    if (action === "scan") {
      assert.equal(await btc.hash(last), result.anchor);
      if (row && !status.confirmed && (await absent(row))) retire(row);
      return timeout(n, true, tip, null, result);
    }
    if (row) {
      const check = await query("/tx/" + row.txid + "/status");
      const old = check.ok ? await check.json() : null;
      if (old?.confirmed)
        assert.equal(await btc.hash(old.block_height), old.block_hash);
      else if (!(await absent(row))) return;
      retire(row);
    }
    if (changed) {
      put("old-seal-" + seal.blockHash, seal);
      put("seal", {
        ...seal,
        blockHash: born.blockHash,
        blockNumber: Number(born.height),
        timestamp: Number(born.timestamp),
      });
    }
  }
  if (!pending && !has("missed")) return import("./commit-btc.mjs");
}
run().catch(error);
