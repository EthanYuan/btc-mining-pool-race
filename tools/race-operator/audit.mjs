import { rt, ccc, assert, rpc, client, tip } from "./core.mjs";
export async function rr(method, params = []) {
  const x = await fetch(rpc, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ id: 1, jsonrpc: "2.0", method, params }),
    signal: AbortSignal.timeout(17000),
  });
  const y = await x.json();
  if (!x.ok || !y.result)
    throw Error("rpc " + method + " " + JSON.stringify(y.error)?.slice(0, 100));
  return y.result;
}
export async function median() {
  const h = await tip();
  return Math.floor(
    Number(BigInt(await rr("get_block_median_time", [h.hash]))) / 1000,
  );
}
export async function fastHistory(d, cur) {
  const txs = new Map(),
    headers = new Map();
  const hashes = [];
  for await (const row of client.findTransactionsByType(
    cur.cell.cellOutput.type,
    true,
    "desc",
    100,
  )) {
    if (row.blockNumber < cur.height - 3000n) break;
    hashes.push(row.txHash);
  }
  await Promise.all(
    hashes.map(async (id) => {
      const t = await client.getTransactionNoCache(id);
      if (!t || t.status !== "committed")
        throw Error("unconfirmed typed input");
      txs.set(id, t);
      headers.set(
        t.blockNumber,
        await client.getHeaderByNumberNoCache(t.blockNumber),
      );
    }),
  );
  const t = await tip(),
    cache = new Map();
  const calls = Array.from({ length: 37 }, (_, i) => ({
    id: i + 1,
    method: "get_header_by_number",
    params: [ccc.numToHex(t.number - BigInt(i))],
    jsonrpc: "2.0",
  }));
  const x = await fetch(rpc, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(calls),
    signal: AbortSignal.timeout(22000),
  });
  const a = await x.json();
  assert.ok(Array.isArray(a) && a.length === 37, "header batch unavailable");
  for (const i of a) {
    const h = i.result;
    assert.equal(BigInt(h.number), t.number - BigInt(i.id - 1));
    cache.set(BigInt(h.number), {
      hash: h.hash,
      number: BigInt(h.number),
      timestamp: BigInt(h.timestamp),
      parentHash: h.parent_hash,
    });
  }
  assert.equal(cache.get(t.number).hash, t.hash);
  for (let i = 1n; i < 37n; i++)
    assert.equal(
      cache.get(t.number - i).hash,
      cache.get(t.number - i + 1n).parentHash,
    );
  const scoped = {
    getTipHeader: async () => t,
    getTransactionNoCache: async (h) =>
      txs.get(h) ?? client.getTransactionNoCache(h),
    getHeaderByNumberNoCache: async (n) =>
      BigInt(n) === t.number
        ? client.getHeaderByNumberNoCache(n)
        : (cache.get(BigInt(n)) ??
          headers.get(BigInt(n)) ??
          client.getHeaderByNumberNoCache(n)),
  };
  for (const k of [
    "getCellLiveNoCache",
    "findCellsByType",
    "findTransactionsByType",
  ])
    scoped[k] = client[k].bind(client);
  const out = await rt.auditPool(d, scoped, cur, () => rr("get_indexer_tip"));
  const med = Number(
    BigInt(await rr("get_block_median_time", [t.hash])) / 1000n,
  );
  assert.equal(med, out.median);
  const fresh = await Promise.all(
    [...headers].map(([n, h]) =>
      client.getHeaderByNumberNoCache(n).then((v) => v?.hash === h.hash),
    ),
  );
  assert.ok(fresh.every(Boolean), "header replaced");
  assert.equal((await client.getHeaderByNumberNoCache(t.number)).hash, t.hash);
  return out;
}
