import {
  r,
  rt,
  b,
  ccc,
  read,
  save,
  exists,
  assert,
  api,
  bitcoin,
  proofRpc,
  client,
  btc,
  now,
  genesis,
  lock,
  error,
} from "./core.mjs";
import { issue, lookup } from "./tx.mjs";
const n = Number(process.argv[3]),
  pre = "r" + n + "-",
  name = pre + "settle",
  send = process.argv[2] === "--send";
const manifest = read("testnet3.json"),
  d = manifest.deployment,
  meta = read(pre + "open-terms.json");
async function get(path) {
  const x = await bitcoin.fetch(api + path, {
    cache: "no-store",
    signal: AbortSignal.timeout(20000),
    redirect: "error",
  });
  if (!x.ok) throw Error("Esplora " + x.status);
  return x.json();
}
async function receipt() {
  const row = await lookup(name, 60),
    info = read(pre + "result-plan.json");
  assert.equal(row.hash, info.hash);
  const t = (await client.getTransactionNoCache(row.hash)).transaction;
  const v = await r.loadBorn(
    client,
    { txHash: row.hash, index: info.payouts.length },
    false,
  );
  const ready = r.readRound(d, v.cell);
  assert.equal(ready.phase, 3);
  assert.equal(Number(ready.period), meta.period);
  assert.equal(ready.carry, BigInt(info.carry));
  assert.equal(ready.bets.length, 0);
  for (const [i, p] of info.payouts.entries()) {
    assert.equal(t.outputs[i].capacity, BigInt(p.amount));
    assert.equal(t.outputs[i].lock.hash(), p.lockHash);
    assert.ok(!t.outputs[i].type);
  }
  assert.equal(ccc.hashCkb(t.getWitnessArgs(0).inputType), info.witnessHash);
  save(pre + "result.json", {
    ...info,
    verifiedAt: now(),
    blockNumber: row.blockNumber,
    blockHash: row.blockHash,
    feeShannons: row.feeShannons,
  });
  console.log(
    pre + "VERIFIED",
    row.hash,
    info.outcome,
    info.winner,
    info.payouts.length,
    "fee",
    info.operatorFee,
    "carry",
    info.carry,
  );
}
async function run() {
  assert.ok(Number.isInteger(n) && n > 0);
  await genesis();
  await r.verifyNetwork(manifest, client, btc);
  if (exists(name + ".json")) return receipt();
  const { txid } = read(
      pre + (exists(pre + "selection.json") ? "selection.json" : "commit.json"),
    ),
    status = await get("/tx/" + txid + "/status"),
    height = await btc.height();
  console.log(
    new Date().toISOString(),
    pre,
    "BTC",
    height,
    "commit at",
    status.block_height,
    "depth at",
    meta.depthHeight,
  );
  if (!status.confirmed) throw Error("unconfirmed commitment");
  if (status.block_height > meta.lastCommit) return; // Reconcile all timely alternatives on the next pass.
  assert.equal(await btc.hash(status.block_height), status.block_hash);
  let job;
  if (
    !exists(name + "-job.json") ||
    !exists(pre + "commit-status.json") ||
    read(name + "-job.json").commitment.txid !== txid ||
    read(name + "-job.json").commitment.height !== status.block_height ||
    read(pre + "commit-status.json").block_hash !== status.block_hash
  ) {
    const ids = await get("/block/" + status.block_hash + "/txids"),
      index = ids.indexOf(txid);
    assert.ok(index > 0);
    job = {
      pool: meta.pool,
      proofRpc,
      commitment: { height: status.block_height, index, txid },
    };
    save(pre + "commit-status.json", status);
    save(name + "-job.json", job);
  } else job = read(name + "-job.json");
  if (height < meta.depthHeight) return;
  const cur = await rt.locate(d, client, meta.pool),
    a = r.readRound(d, cur.cell);
  assert.equal(Number(a.period), meta.period);
  assert.ok(a.phase === 1 || a.phase === 2);
  assert.ok(a.config.operatorLock.eq(lock(0)));
  assert.equal(meta.termsHash, ccc.hashCkb(r.configCodec.encode(a.config)));
  const orig = await rt.opening(d, client, cur.cell.outPoint);
  assert.equal(orig.opening.blockHash, read(pre + "open.json").blockHash);
  const coin = await btc.at(meta.targetHeight, 0),
    target = b.parseBitcoin(coin.raw),
    winner = r.judge(orig.map, target.stripped),
    { payouts, fee, carry } = r.distribute(a, winner);
  const pot = a.bets.reduce((v, i) => v + i.nums.stake, a.carry);
  assert.equal(payouts.reduce((x, i) => x + i.amount, 0n) + fee + carry, pot);
  const targetHash = await btc.hash(meta.targetHeight);
  console.log("judge", winner, payouts.length, fee, carry);
  const tx = await rt.resolveResult(d, client, btc, cur, job);
  assert.equal(tx.outputs.length, payouts.length + 1);
  for (const [i, p] of payouts.entries()) {
    assert.ok(tx.outputs[i].lock.eq(p.lock));
    assert.equal(tx.outputs[i].capacity, p.amount);
  }
  const resolved = r.roundCodec.decode(
    ccc.bytesFrom(tx.outputsData[payouts.length]).slice(1),
  );
  assert.equal(resolved.phase, 3);
  assert.equal(resolved.carry, carry);
  const data = tx.getWitnessArgs(0).inputType,
    s = r.settlementCodec.decode(ccc.bytesFrom(data).slice(4));
  assert.equal(s.target.coinbase, target.stripped);
  assert.equal(b.parseBitcoin(s.sealTx).txid, txid);
  const weights = orig.map.map((g, index) => ({
    index,
    amount: target.outputs.reduce(
      (v, o) => v + (g.scripts.includes(o.script) ? o.amount : 0n),
      0n,
    ),
  }));
  const info = {
    pool: meta.pool,
    period: meta.period,
    hash: tx.hash(),
    fromPhase: a.phase,
    reference: cur.cell.outPoint,
    seal: read(pre + "seal.json").hash,
    commitment: job.commitment,
    commitBlock: status.block_hash,
    targetHeight: meta.targetHeight,
    targetHash,
    targetTxid: target.txid,
    coinbaseOutputs: target.outputs,
    weights,
    bitcoinTip: height,
    spv: tx.cellDeps[1],
    witnessHash: ccc.hashCkb(data),
    sealProofBytes: ccc.bytesFrom(s.sealProof).length,
    targetProofBytes: ccc.bytesFrom(s.target.proof).length,
    winner: winner ?? null,
    outcome:
      winner === undefined ? "refund" : !payouts.length ? "carry" : "prize",
    operatorFee: fee,
    pot,
    oldCarry: a.carry,
    carry,
    roster: a.bets,
    payouts: payouts.map((p, index) => ({
      index,
      lockHash: p.lock.hash(),
      amount: p.amount,
    })),
  };
  const audit = await issue(name, tx, 0, false);
  info.hash = audit.hash;
  assert.equal(await btc.hash(meta.targetHeight), targetHash);
  save(pre + "result-plan.json", info);
  if (send) {
    const committed = await issue(name, tx, 0, true);
    if (committed.hash !== audit.hash)
      save(pre + "result-plan.json", { ...info, hash: committed.hash });
    await receipt();
  }
}
run().catch(error);
