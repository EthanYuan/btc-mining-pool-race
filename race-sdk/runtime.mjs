import { ccc } from "@ckb-ccc/core";
import { parseBitcoin, decodeClient } from "@ckb-ccc/bitcoin";
import * as r from "./dist/index.js";

function requireThat(ok, reason) {
  if (!ok) throw Error(reason);
}
const key = (p) => p.txHash + ":" + p.index;
export async function opening(d, client, point) {
  return r.recoverOpening(d, point, async (p, live) => {
    const born = await r.loadBorn(client, p, live);
    const tx = await client.getTransactionNoCache(p.txHash);
    requireThat(tx?.blockHash === born.blockHash, "replaced predecessor");
    return { ...born, tx: tx.transaction };
  });
}
export async function locate(d, client, pool) {
  requireThat(/^0x[0-9a-f]{64}$/.test(pool), "invalid pool id");
  const type = ccc.Script.from({
    codeHash: d.codeHash,
    hashType: d.hashType,
    args: pool,
  });
  let current;
  for await (const cell of client.findCellsByType(type, true, "desc", 100)) {
    if (!cell.outputData.startsWith("0x01")) continue;
    requireThat(!current, "multiple rounds");
    current = await r.loadBorn(client, cell.outPoint);
    requireThat(current.cell.cellOutput.type?.eq(type), "wrong pool");
  }
  requireThat(current, "no live round");
  return current;
}
export async function auditPool(d, client, current, index) {
  const state = r.readRound(d, current.cell);
  const since = state.openedAt || current.height;
  const type = current.cell.cellOutput.type;
  const tip = await client.getTipHeader();
  async function checkpoint() {
    const idx = await index();
    requireThat(
      BigInt(idx.block_number) === tip.number &&
        idx.block_hash === tip.hash &&
        (await client.getHeaderByNumberNoCache(tip.number))?.hash === tip.hash,
      "indexer behind or chain reorganized",
    );
  }
  await checkpoint();
  const unspent = new Map(),
    seen = new Set();
  for await (const row of client.findTransactionsByType(
    type,
    true,
    "desc",
    100,
  )) {
    if (row.blockNumber < since) break;
    requireThat(
      !seen.has(row.txHash) && row.blockNumber <= tip.number,
      "ambiguous history",
    );
    seen.add(row.txHash);
    const res = await client.getTransactionNoCache(row.txHash);
    requireThat(
      res?.status === "committed" &&
        res.transaction.hash() === row.txHash &&
        res.blockNumber === row.blockNumber &&
        (await client.getHeaderByNumberNoCache(row.blockNumber))?.hash ===
          res.blockHash,
      "noncanonical history",
    );
    for (const item of row.cells) {
      const i = Number(item.cellIndex);
      if (item.isInput)
        unspent.set(key(res.transaction.inputs[i].previousOutput), null);
      else {
        const point = ccc.OutPoint.from({ txHash: row.txHash, index: i });
        requireThat(
          res.transaction.outputs[i].type?.eq(type),
          "unexpected script",
        );
        if (!unspent.has(key(point))) unspent.set(key(point), point);
      }
    }
  }
  const live = [...unspent.values()].filter(Boolean);
  requireThat(
    live.some((p) => p.eq(current.cell.outPoint)) &&
      seen.has(current.cell.outPoint.txHash),
    "incomplete history",
  );
  const outstanding = new Set(live.map(key));
  for await (const cell of client.findCellsByType(type, true, "desc", 100)) {
    const point = cell.outPoint;
    if (!outstanding.delete(key(point))) {
      const item = await r.loadBorn(client, point);
      requireThat(item.height < since, "missing live output in replay");
    }
  }
  requireThat(!outstanding.size, "incomplete live set");
  const candidates = [];
  for (const p of live) {
    const born = await r.loadBorn(client, p);
    if (!p.eq(current.cell.outPoint)) candidates.push(born);
  }
  const eligible = r.admit(d, current, candidates.reverse());
  const times = [];
  for (let i = 0n; i < 37n; i++) {
    const header = await client.getHeaderByNumberNoCache(tip.number - i);
    requireThat(header?.number === tip.number - i, "missing header");
    times.push(Number(header.timestamp / 1000n));
  }
  await checkpoint();
  return { eligible, times, tip, median: [...times].sort((a, b) => a - b)[18] };
}

export async function resolveResult(d, client, btc, current, options) {
  const a = r.readRound(d, current.cell),
    c = a.config;
  requireThat([1, 2].includes(a.phase), "seal required");
  const { map } = await opening(d, client, current.cell.outPoint);
  const ref = a.sealRef ?? {
    outPoint: current.cell.outPoint,
    blockHash: current.blockHash,
  };
  const seal = await r.loadBorn(client, ref.outPoint, false);
  requireThat(
    seal.blockHash === ref.blockHash && r.readRound(d, seal.cell).phase === 1,
    "invalid seal reference",
  );
  requireThat(
    (await btc.height()) >= c.targetHeight + c.resultDepth,
    "waiting for target depth",
  );
  const target = await btc.at(c.targetHeight, 0);
  const last = c.targetHeight - c.leadBlocks;
  const service = r.proofRpc(options.proofRpc);
  async function match(tx) {
    return r.settle(d, current, map, tx, target, client, service);
  }
  if (options.commitment) {
    const { height, index, txid } = options.commitment;
    return match(await btc.at(height, index, txid));
  }
  const spv = ccc.Script.from(options.spvScript);
  requireThat(spv.hash() === c.spvTypeHash, "SPV script mismatch");
  let first;
  for await (const row of client.findTransactionsByType(
    spv,
    false,
    "desc",
    50,
  )) {
    if (row.isInput || row.blockNumber >= seal.height) continue;
    const p = await r.loadBorn(
      client,
      { txHash: row.txHash, index: row.cellIndex },
      false,
    );
    requireThat(p.cell.cellOutput.type?.eq(spv), "wrong SPV update");
    if (ccc.bytesFrom(p.cell.outputData).length !== 113) continue;
    const update = decodeClient(p.cell.outputData);
    first = Math.min(first ?? update.first, update.first);
    if ((await btc.hash(update.height)) === update.hash) {
      first = update.height + 1;
      break;
    }
  }
  requireThat(first !== undefined, "SPV history unavailable");
  const checkpoint = await btc.hash(last);
  let failed;
  for (let h = last; h >= first; h--) {
    const candidates = await r.scanCommitments(btc, h, h, ref);
    for (const candidate of candidates) {
      try {
        const tx = await match({ ...candidate, raw: candidate.stripped });
        requireThat((await btc.hash(last)) === checkpoint, "Bitcoin reorg");
        return tx;
      } catch (e) {
        failed = e;
      }
    }
  }
  throw failed ?? Error("no usable commitment in the observed range");
}
export async function buildMap(btc, start, count, groups) {
  requireThat(
    Number.isSafeInteger(start) &&
      start >= 0 &&
      Number.isSafeInteger(count) &&
      count > 0,
    "invalid sample window",
  );
  const last = start + count - 1;
  const hash = await btc.hash(last),
    outputs = [];
  for (let height = start; height <= last; height++) {
    const tx = parseBitcoin((await btc.at(height, 0)).raw);
    requireThat(
      tx.inputs.length === 1 &&
        tx.inputs[0].txid === "0".repeat(64) &&
        tx.inputs[0].vout === 0xffffffff,
      "not coinbase",
    );
    outputs.push(tx.outputs);
  }
  requireThat((await btc.hash(last)) === hash, "Bitcoin reorg");
  const map = r.groupScripts(outputs, groups);
  const encoded = r.checkedPoolMap(map);
  return {
    map,
    poolMapHash: ccc.hashCkb(encoded),
    mapBytes: encoded.length,
    remainingBytes: r.MAX_POOL_MAP_BYTES - encoded.length,
    start,
    last,
    hash,
  };
}
