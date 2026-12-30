import { authorize } from "./policy.mjs";
import { jobs, policy, start } from "./capacity.mjs";
import {
  r,
  ccc,
  fs,
  read,
  json,
  save,
  exists,
  assert,
  manifest0,
  feed0,
  client,
  now,
  genesis,
  lock,
  signer,
  plain,
  sleep,
} from "./core.mjs";
export const unit = 100000000n,
  inventory = read(
    new URL("../../build/preflight-testnet3/inventory.json", import.meta.url),
  ).contracts[0],
  maxFee = BigInt(inventory.feeCeilingShannons);
export const code = ccc.hexFrom(
  fs.readFileSync(
    new URL("../../build/preflight-testnet3/mining-pool-race", import.meta.url),
  ),
);
assert.equal(ccc.hashCkb(code), inventory.codeHash);
assert.equal(inventory.codeHash, manifest0.deployment.codeHash);
assert.equal(maxFee, 1000000n);
export async function checkTx(tx, person, count, fee) {
  assert.ok(fee > 0n && fee <= maxFee, "fee bound");
  assert.ok(
    tx.outputs.length === count || tx.outputs.length === count + 1,
    "unexpected outputs",
  );
  if (tx.outputs.length === count + 1) {
    assert.ok(tx.outputs[count].lock.eq(lock(person)));
    assert.ok(!tx.outputs[count].type && tx.outputsData[count] === "0x");
  }
  for (const inp of tx.inputs) {
    const c = (await r.loadBorn(client, inp.previousOutput)).cell;
    if (!c.cellOutput.type) {
      assert.ok(
        c.cellOutput.lock.eq(lock(person)) && c.outputData === "0x",
        "only plain wallet cells",
      );
    } else {
      assert.equal(c.cellOutput.type.codeHash, inventory.codeHash);
      assert.equal(c.cellOutput.type.hashType, "data2");
      assert.equal(c.cellOutput.lock.args, c.cellOutput.type.hash());
    }
  }
}
export async function lookup(name, timeout = 75) {
  const file = name + ".json",
    item = read(file),
    start = now();
  while (true) {
    const res = await client.getTransactionNoCache(item.hash);
    if (res?.status === "committed") {
      const born = await r.loadBorn(
        client,
        { txHash: item.hash, index: 0 },
        false,
      );
      assert.equal(res.transaction.hash(), item.hash);
      const data = {
        ...item,
        blockNumber: Number(born.height),
        blockHash: born.blockHash,
        timestamp: Number(born.timestamp),
        status: "committed",
      };
      save(file, data);
      console.log(name, "committed", data.hash, data.blockNumber);
      return data;
    }
    if (res?.status === "rejected" || now() - start >= timeout)
      throw Error(name + " " + (res?.status ?? "unknown") + " " + item.hash);
    await sleep(4300);
  }
}
export async function issue(name, tx, person = 0, send = false) {
  const file = name + ".json";
  if (exists(file)) return lookup(name);
  if (person === 0 && /^r[0-9]+-(seal|settle|request|refund)$/.test(name)) {
    const feeCell = (await plain(0)).find(
      (c) => c.cellOutput.capacity > 1400n * unit,
    );
    assert.ok(feeCell);
    if (!tx.inputs.some((i) => i.previousOutput.eq(feeCell.outPoint))) {
      tx = tx.clone();
      tx.addInput(feeCell);
    }
  }
  const check = (fee) => {
    assert.equal(person, 0);
    assert.ok(!exists("PAUSE") && !exists("STOP-WORKER"));
    const next = (jobs().at(-1) ?? start - 1) + 1;
    authorize(policy, name, fee, next, !exists("STOP-OPEN"));
    const n = Number(name.match(/^r(\d+)-/)[1]),
      m = read("r" + n + "-open-terms.json");
    assert.equal(m.pool, feed0.watch.pools[m.letter.charCodeAt(0) - 65]);
    assert.ok(Object.hasOwn(policy.targets, m.letter));
    assert.ok(!exists("r" + n + "-result.json"));
    if (!name.endsWith("-open")) assert.ok(exists("r" + n + "-open.json"));
  };
  check(1n);
  const basecount = tx.outputs.length,
    signed = await r.signChecked(tx, await signer(person), maxFee);
  const fee = await signed.getFee(client);
  await checkTx(signed, person, basecount, fee);
  for (let i = 0; i < basecount; i++) {
    assert.ok(
      tx.outputs[i].eq(signed.outputs[i]) &&
        tx.outputsData[i] === signed.outputsData[i],
      "output mismatch",
    );
  }
  const data = {
    action: name,
    hash: signed.hash(),
    feeShannons: String(fee),
    bytes: signed.toBytes().length + 4,
    cycles: String(await client.estimateCycles(signed)),
    inputs: signed.inputs.map((x) => x.previousOutput),
    outputs: signed.outputs.map((o, i) => ({
      index: i,
      capacityShannons: o.capacity.toString(),
      lockHash: o.lock.hash(),
      type: o.type,
      dataBytes: ccc.bytesFrom(signed.outputsData[i]).length,
      dataHash: ccc.hashCkb(signed.outputsData[i]),
    })),
  };
  console.log(json(data));
  if (!send) return data;
  await genesis();
  check(fee);
  save(file, { ...data, submittedAt: now(), status: "submitting" });

  const sent = await client.sendTransaction(signed, "passthrough");
  assert.equal(sent, data.hash);
  console.log("broadcast", sent);
  return lookup(name, 120);
}
