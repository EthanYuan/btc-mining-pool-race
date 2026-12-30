import { collectionBatch } from "./policy.mjs";
import {
  r,
  rt,
  ccc,
  read,
  save,
  assert,
  client,
  btc,
  genesis,
  lock,
  plain,
  error,
} from "./core.mjs";
import { issue, unit } from "./tx.mjs";
import { fastHistory } from "./audit.mjs";
const n = Number(process.argv[3]),
  pre = "r" + n + "-",
  manifest = read("testnet3.json"),
  d = manifest.deployment,
  meta = read(pre + "open-terms.json");
async function run() {
  assert.ok(n > 0);
  await genesis();
  await r.verifyNetwork(manifest, client, btc);
  const cur = await rt.locate(d, client, meta.pool),
    a = r.readRound(d, cur.cell);
  assert.equal(Number(a.period), meta.period);
  assert.ok(a.config.operatorLock.eq(lock(0)));
  assert.equal(ccc.hashCkb(r.configCodec.encode(a.config)), meta.termsHash);
  if (a.phase !== 0) {
    console.log("closed", n);
    return;
  }
  const { tip, median, eligible } = await fastHistory(d, cur);
  console.log(
    new Date().toISOString(),
    n,
    "height",
    tip.number,
    "eligible",
    eligible.length,
    "roster",
    a.bets.length,
    "median",
    median,
  );
  if (!eligible.length) return;
  const name = pre + "collect-" + cur.cell.outPoint.txHash.slice(2, 18);
  const fund = (await plain(0)).find(
    (c) => c.cellOutput.capacity > 1300n * unit,
  );
  assert.ok(fund);
  const batch = collectionBatch(eligible);
  const tx = r.collect(d, cur, batch, fund),
    after = r.roundCodec.decode(ccc.bytesFrom(tx.outputsData[0]).slice(1));
  assert.equal(
    after.bets.length,
    Math.min(a.config.maxBets, a.bets.length + batch.length),
  );
  const rec = await issue(name, tx, 0, process.argv[2] === "--send");
  if (rec.status === "committed") {
    const z = await r.loadBorn(client, { txHash: rec.hash, index: 0 }, false);
    assert.equal(z.cell.outputData, tx.outputsData[0]);
    console.log("roster after", after.bets.length);
    save(name + "-roster.json", after.bets);
  }
}
run().catch(error);
