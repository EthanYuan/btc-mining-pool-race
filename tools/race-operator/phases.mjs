import {
  r,
  rt,
  ccc,
  read,
  save,
  exists,
  assert,
  client,
  btc,
  genesis,
  lock,
  error,
} from "./core.mjs";
import { issue, lookup } from "./tx.mjs";
import { median, fastHistory } from "./audit.mjs";
const n = Number(process.argv[3]),
  pre = "r" + n + "-",
  send = process.argv[2] === "--send",
  action = process.argv[4],
  name = pre + action;
const manifest = read("testnet3.json"),
  d = manifest.deployment,
  meta = read(pre + "open-terms.json"),
  pool = meta.pool;
async function run() {
  if (exists(name + ".json")) return await lookup(name);
  await genesis();
  await r.verifyNetwork(manifest, client, btc);
  const current = await rt.locate(d, client, pool),
    a = r.readRound(d, current.cell),
    c = a.config;
  assert.ok(c.operatorLock.eq(lock(0)));
  assert.equal(meta.termsHash, ccc.hashCkb(r.configCodec.encode(c)));
  let tx;
  const med = await median();
  console.log(
    new Date().toISOString(),
    name,
    "median",
    med,
    "btc",
    await btc.height(),
  );
  if (action === "seal") {
    assert.equal(a.phase, 0);
    assert.equal(Number(a.period), meta.period);
    if (med < meta.sealDeadline)
      throw Error("waiting for seal " + (meta.sealDeadline - med));
    assert.ok(n > 0 && a.bets.length >= 1 && a.bets.length <= a.config.maxBets);
    const orig = await rt.opening(d, client, current.cell.outPoint);
    assert.equal(orig.opening.blockHash, read(pre + "open.json").blockHash);
    const a1 = await fastHistory(d, current);
    assert.equal(a1.eligible.length, 0);
    assert.ok(a1.median > meta.betDeadline && a1.median >= meta.sealDeadline);
    save(pre + "history.json", {
      median: a1.median,
      times: a1.times,
      height: a1.tip.number,
      hash: a1.tip.hash,
      eligible: 0,
      roster: a.bets,
    });
    tx = r.advance(d, current, "seal");
  } else throw Error("unknown phase");
  const rec = await issue(name, tx, 0, send);
  if (send) {
    save(pre + action + "-state.json", {
      phase: a.phase,
      roster: a.bets,
      outputs: rec.outputs,
    });
  }
}
run().catch(error);
