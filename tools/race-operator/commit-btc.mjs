import { funding, policy } from "./capacity.mjs";
import { timeout } from "./timeout.mjs";
import {
  r,
  ccc,
  read,
  json,
  save,
  exists,
  assert,
  op,
  api,
  client,
  btc,
  tip,
  now,
  genesis,
  key,
  error,
} from "./core.mjs";
import { plan, resolveInputs, signCommitment } from "./coins.mjs";

const n = Number(process.argv[3]),
  pre = "r" + n + "-",
  send = process.argv[2] === "--send",
  name = pre + "commit";
const manifest = read("testnet3.json"),
  d = manifest.deployment,
  meta = read(pre + "open-terms.json"),
  pool = meta.pool;
async function run() {
  await genesis();
  await r.verifyNetwork(manifest, client, btc);
  if (exists(name + ".json")) {
    const prev = read(name + ".json");
    const x = await fetch(api + "/tx/" + prev.txid + "/status");
    assert.ok(x.ok);
    console.log(prev.txid, await x.json());
    return;
  }
  // A confirmed refund request spends the seal. Resume from its receipt
  // before the live seal check used for new Bitcoin commitments.
  if (exists(pre + "missed.json")) {
    const height = await btc.height();
    assert.ok(height >= meta.lastCommit, "Bitcoin tip below the missed window");
    return timeout(n, send, height);
  }
  const seal = read(pre + "seal.json");
  const z = await r.loadBorn(client, { txHash: seal.hash, index: 0 }),
    a = r.readRound(d, z.cell);
  assert.equal(a.phase, 1);
  assert.equal(z.cell.cellOutput.type.args, pool);
  assert.equal(z.blockHash, seal.blockHash);
  assert.equal(ccc.hashCkb(r.configCodec.encode(a.config)), meta.termsHash);
  const bh = await btc.height(),
    confirm = Number((await tip()).number - z.height + 1n);
  console.log(
    new Date().toISOString(),
    name,
    "CKB",
    confirm,
    "BTC",
    bh,
    "last",
    meta.lastCommit,
  );
  if (bh >= meta.lastCommit) return timeout(n, send, bh);
  if (confirm < 24) throw Error("CKB confirmations pending");
  assert.ok(Number.isSafeInteger(n) && n > 0);
  assert.equal(
    meta.pool,
    read("feed.testnet3.json").watch.pools[meta.letter.charCodeAt(0) - 65],
  );
  assert.equal(policy.feePerCommitSat, 160);
  assert.ok(!exists("PAUSE") && !exists("STOP-WORKER"));
  assert.ok(Object.hasOwn(policy.targets, meta.letter));
  const pick = plan((await funding()).coins, policy);
  assert.ok(pick, "waiting for confirmed Testnet3 change");
  const { inputs, outputs, fee } = await resolveInputs(
    pick,
    op.scriptPubKey,
    async (id) => {
      const res = await fetch(api + "/tx/" + id + "/hex", {
        redirect: "error",
        signal: AbortSignal.timeout(18000),
      });
      assert.ok(res.ok);
      return ccc.hexFrom((await res.text()).trim());
    },
  );
  const unsigned = r.sealPsbt(d, z, confirm, bh, inputs, outputs, fee);
  const tx = signCommitment(
    unsigned,
    pick,
    op.scriptPubKey,
    { outPoint: z.cell.outPoint, blockHash: z.blockHash },
    key(0),
  );
  const { verified, hex } = tx;
  const record = {
    txid: tx.id,
    ckbSeal: seal.hash,
    blockHash: z.blockHash,
    confirmations: confirm,
    change: Number(outputs[0].amount),
    fee: Number(fee),
    vsize: tx.vsize,
    script: verified.outputs[1].script,
    bitcoinTip: bh,
    inputs: pick.inputs.map((c) => c.txid + ":" + c.vout),
  };
  console.log(json(record));
  if (!send) return;
  await genesis();
  assert.ok((await btc.height()) < meta.lastCommit);
  assert.equal(
    (await r.loadBorn(client, z.cell.outPoint)).blockHash,
    z.blockHash,
  );
  assert.ok(!exists("PAUSE") && !exists("STOP-WORKER"));
  save(name + ".json", { ...record, status: "submitting", submittedAt: now() });
  save(name + "-job.json", { pool, inputs, outputs, fee });
  const q = await fetch(api + "/tx", {
    method: "POST",
    body: hex,
    headers: { "content-type": "text/plain" },
    redirect: "error",
    signal: AbortSignal.timeout(30000),
  });
  const res = (await q.text()).trim();
  if (!q.ok || res !== tx.id) throw Error(q.status + " " + res.slice(0, 170));
  save(name + ".json", { ...record, status: "broadcast", submittedAt: now() });
  console.log("broadcast", res);
}
run().catch(error);
