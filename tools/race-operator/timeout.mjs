import {
  r,
  ccc,
  read,
  save,
  exists,
  assert,
  client,
  btc,
  now,
  genesis,
  lock,
} from "./core.mjs";
import { median } from "./audit.mjs";
import { issue, lookup } from "./tx.mjs";
export async function timeout(n, send, h, late = null, scan = null) {
  assert.ok(Number.isInteger(n) && n > 0);
  const pre = "r" + n + "-",
    m = read(pre + "open-terms.json"),
    manifest = read("testnet3.json"),
    d = manifest.deployment;
  assert.equal(
    m.pool,
    read("feed.testnet3.json").watch.pools[m.letter.charCodeAt(0) - 65],
  );
  assert.ok(
    h >= m.lastCommit &&
      (scan
        ? scan.complete && !scan.match && scan.last === m.lastCommit
        : late
          ? late.block_height > m.lastCommit
          : !exists(pre + "commit.json")),
  );
  const reason = late ? "late-commit" : "missed-window";
  if (!exists(pre + "missed.json"))
    save(pre + "missed.json", {
      reason,
      at: now(),
      observedTip: h,
      lastCommit: m.lastCommit,
      late,
    });
  if (!send || now() < m.resultDeadline) return;
  await genesis();
  await r.verifyNetwork(manifest, client, btc);
  const seal = read(pre + "seal.json"),
    cur = await r.loadBorn(client, { txHash: seal.hash, index: 0 }, false);
  if (scan) {
    assert.equal(scan.seal, cur.blockHash);
    assert.equal(scan.anchor, await btc.hash(m.lastCommit));
  }
  const a = r.readRound(d, cur.cell);
  assert.ok(
    a.phase === 1 && a.bets.length > 0 && a.config.operatorLock.eq(lock(0)),
  );
  assert.equal(m.termsHash, ccc.hashCkb(r.configCodec.encode(a.config)));
  assert.equal(cur.cell.cellOutput.type.args, m.pool);
  const med = await median();
  if (med < m.resultDeadline) return;
  const req = exists(pre + "request.json")
    ? await lookup(pre + "request")
    : await issue(pre + "request", r.advance(d, cur, "request"), 0, true);
  const wait = await r.loadBorn(client, { txHash: req.hash, index: 0 }, false);
  const pending = r.readRound(d, wait.cell);
  assert.equal(pending.phase, 2);
  assert.equal(ccc.hashCkb(r.configCodec.encode(pending.config)), m.termsHash);
  assert.equal(wait.cell.cellOutput.type.args, m.pool);
  const earliest =
    Number(wait.timestamp / 1000n) + Number(a.config.refundWait & r.MASK) + 3;
  if (med < earliest) return;
  const { payouts, fee, carry } = r.distribute(pending, undefined);
  const pot = a.bets.reduce((v, i) => v + i.nums.stake, 0n);
  assert.equal(fee, 0n);
  assert.equal(carry, a.carry);
  assert.equal(
    payouts.reduce((v, p) => v + p.amount, 0n),
    pot,
  );
  const refund = exists(pre + "refund.json")
    ? await lookup(pre + "refund")
    : await issue(pre + "refund", r.advance(d, wait, "refund"), 0, true);
  const born = await r.loadBorn(
      client,
      { txHash: refund.hash, index: payouts.length },
      false,
    ),
    ready = r.readRound(d, born.cell);
  assert.equal(ready.phase, 3);
  assert.equal(ready.carry, carry);
  assert.equal(ready.bets.length, 0);
  const tx = (await client.getTransactionNoCache(refund.hash)).transaction;
  for (const [i, p] of payouts.entries()) {
    assert.equal(tx.outputs[i].capacity, p.amount);
    assert.ok(tx.outputs[i].lock.eq(p.lock) && !tx.outputs[i].type);
  }
  save(pre + "result.json", {
    pool: m.pool,
    period: m.period,
    reason,
    hash: refund.hash,
    fromPhase: 2,
    reference: wait.cell.outPoint,
    seal: seal.hash,
    request: req.hash,
    targetHeight: m.targetHeight,
    bitcoinTip: h,
    winner: null,
    outcome: "refund",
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
    verifiedAt: now(),
    blockNumber: refund.blockNumber,
    blockHash: refund.blockHash,
    feeShannons: refund.feeShannons,
  });
  console.log(pre + "VERIFIED", refund.hash, reason, "refund", payouts.length);
}
