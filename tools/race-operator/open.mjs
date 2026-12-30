import { nextTarget } from "./policy.mjs";
import { selectMap } from "./select-map.mjs";
import {
  r,
  rt,
  ccc,
  read,
  save,
  exists,
  assert,
  api,
  bitcoin,
  client,
  btc,
  now,
  genesis,
  lock,
  plain,
  probe,
  error,
} from "./core.mjs";

import { issue, lookup, unit, code } from "./tx.mjs";
import {
  candidate,
  policy as conf,
  start,
  path,
  funding,
} from "./capacity.mjs";
const manifest = read("testnet3.json"),
  d = manifest.deployment,
  ids = read("feed.testnet3.json").watch.pools;
const send = process.argv[2] === "--send",
  index = Number(process.argv[3]),
  pre = "r" + index + "-",
  name = pre + "open";
async function run() {
  assert.equal(conf.network, "Testnet3");
  assert.ok(Number.isSafeInteger(index) && index >= start);
  const after = Number(process.argv[4] ?? 0);
  assert.ok(Number.isSafeInteger(after) && after >= 0);
  const slot = exists(name + ".json")
    ? read(pre + "open-terms.json")
    : candidate(index, after);
  if (!slot) {
    console.log("no slot now");
    return;
  }
  const past = path(slot.previous);
  const old = "r" + slot.previous + "-",
    from = read(past + old + "open-terms.json"),
    pool = from.pool;
  assert.equal(ids[slot.letter.charCodeAt(0) - 65], pool);
  assert.ok(!exists("STOP-OPEN"));
  await genesis();
  await r.verifyNetwork(manifest, client, btc);
  assert.equal(
    (await r.loadBorn(client, d.cellDep.outPoint)).cell.outputData,
    code,
  );
  if (!exists(name + ".json")) {
    const cur = await rt.locate(d, client, pool),
      a = r.readRound(d, cur.cell);
    if (a.phase !== 3) {
      console.log(slot.letter, "hold", a.phase, String(a.period));
      return;
    }
    const source =
      past +
      old +
      (exists(past + old + "refund.json") ? "refund" : "settle") +
      ".json";
    if (!exists(source) || read(source).status !== "committed") {
      console.log(slot.letter, "hold previous receipt");
      return;
    }
    const prev = read(source);
    assert.equal(cur.cell.outPoint.txHash, prev.hash);
    assert.ok(
      a.config.operatorLock.eq(lock(0)) && a.period === BigInt(from.period),
    );
    assert.equal(a.carry, BigInt(read(past + old + "result.json").carry));
    const currentMap = read(past + (old + "map.json"));
    assert.equal(
      ccc.hashCkb(r.checkedPoolMap(currentMap.map)),
      a.config.poolMapHash,
    );
    const bh = await btc.height(),
      probeAt = await probe(bh - 14, d.spvTypeHash);
    const live = await bitcoin
      .fetch(api + "/blocks/" + bh, {
        signal: AbortSignal.timeout(15000),
        redirect: "error",
      })
      .then((x) => x.json());
    assert.ok(live[0].height === bh && live[0].id === (await btc.hash(bh)));
    if (now() - live[9].timestamp < 900) {
      console.log(slot.letter, "hold rapid BTC blocks");
      return;
    }
    const mapping = a.carry
      ? currentMap
      : await selectMap(btc, bh, { read, save, exists }, r.checkedPoolMap);
    assert.equal(
      mapping.poolMapHash,
      ccc.hashCkb(r.checkedPoolMap(mapping.map)),
    );
    const funds = await funding();
    console.log(
      "confirmed BTC commitment slots",
      funds.slots,
      "reserved",
      funds.due,
    );
    assert.ok(funds.free >= 1, "request Bitcoin Testnet3 faucet");
    if (conf.npc)
      for (const user of read("ui-address.json"))
        assert.ok(
          (await client.getBalanceSingle(ccc.Script.from(user.lock))) >=
            425n * unit,
          user.name + " needs CKB",
        );

    const fund = (await plain(0)).find(
      (c) => c.cellOutput.capacity > 1500n * unit,
    );
    assert.ok(fund);
    // Recheck after sampling and funding before reserving this height.
    const current = candidate(index, after);
    if (current?.previous !== slot.previous || (await btc.height()) !== bh)
      return;
    const ts = now(),
      betDeadline = ts + conf.entrySeconds,
      sealDeadline = betDeadline + conf.reviewSeconds;
    const targetHeight = nextTarget(
        bh,
        from.targetHeight,
        current.active,
        conf,
      ),
      resultDeadline = ts + (targetHeight - bh) * 600 + 43200;
    const config = {
      ...a.config,
      targetHeight,
      betDeadline: BigInt(betDeadline),
      sealDeadline: r.ABS | BigInt(sealDeadline),
      resultDeadline: r.ABS | BigInt(resultDeadline),
    };
    if (!a.carry) {
      config.maxBets = conf.slots;
      config.poolMapHash = mapping.poolMapHash;
      config.poolCount = mapping.map.length;
    }
    assert.ok(
      config.maxBets >= 5 &&
        config.maxBets <= 2000 &&
        config.leadBlocks === 6 &&
        config.resultDepth === 5,
    );
    assert.equal(config.minStake, 300n * unit);
    assert.ok(config.rakeBps <= 200);
    const reserve = 1200n * unit,
      tx = r.open(d, config, mapping.map, fund, reserve + a.carry, cur.cell);
    const opening = r.roundCodec.decode(
      ccc.bytesFrom(tx.outputsData[0]).slice(1),
    );
    assert.equal(opening.carry, a.carry);
    assert.equal(opening.period, a.period + 1n);
    assert.equal(tx.outputs[0].type.args, pool);
    assert.equal(tx.inputs[0].previousOutput.txHash, prev.hash);
    const meta = {
      letter: slot.letter,
      pool,
      period: Number(opening.period),
      parent: prev.hash,
      previous: slot.previous,
      openingCarry: String(a.carry),
      btcTip: bh,
      created: ts,
      betDeadline,
      sealDeadline,
      lastCommit: targetHeight - config.leadBlocks,
      targetHeight,
      depthHeight: targetHeight + config.resultDepth,
      resultDeadline,
      termsHash: ccc.hashCkb(r.configCodec.encode(config)),
      slots: config.maxBets,
    };
    console.log(
      "proposed",
      slot.letter,
      meta.period,
      meta.targetHeight,
      meta.betDeadline,
      meta.slots,
    );
    if (send) {
      assert.equal(
        (await rt.locate(d, client, pool)).cell.outPoint.txHash,
        prev.hash,
      );
      save(pre + "open-terms.json", meta);
      save(pre + "map.json", mapping);
      save(pre + "open-probe.json", probeAt);
      save(pre + "open-job.json", {
        pool,
        config,
        reserveShannons: String(reserve),
        mapFile: pre + "map.json",
        fund: fund.outPoint,
        previous: cur.cell.outPoint,
      });
      assert.ok(!exists("STOP-OPEN"));
    }
    await issue(name, tx, 0, send);
    if (!send) return;
  }
  const rec = await lookup(name),
    meta = read(pre + "open-terms.json");
  const z = await r.loadBorn(client, { txHash: rec.hash, index: 0 }, false),
    round = r.readRound(d, z.cell);
  assert.equal(round.phase, 0);
  assert.equal(round.period, BigInt(meta.period));
  assert.equal(round.carry, BigInt(meta.openingCarry));
  assert.equal(ccc.hashCkb(r.configCodec.encode(round.config)), meta.termsHash);
  assert.equal(z.cell.cellOutput.type.args, pool);
  if (!exists(pre + "ui-picks.json")) {
    save(pre + "ui-picks.json", { opened: true });
  }
  console.log(slot.letter, meta.period, "verified", rec.hash);
}
run().catch(error);
