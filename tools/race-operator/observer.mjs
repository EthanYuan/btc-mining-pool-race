// Public history only. No operator wallet, signing process or player feed.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  readFileSync,
  writeFileSync,
  existsSync,
  renameSync,
  mkdirSync,
  mkdtempSync,
} from "node:fs";
import { resolve, dirname, join } from "node:path";
import { ccc } from "@ckb-ccc/core";
import { parseBitcoin } from "@ckb-ccc/bitcoin";
import {
  roundCodec,
  settlementCodec,
  judge,
  distribute,
} from "../../race-sdk/dist/index.js";

const sum = (xs) => xs.reduce((n, x) => n + x, 0n);
export function bitcoinFee(ins, outs) {
  assert(ins.length && outs.length);
  const fee = sum(ins) - sum(outs);
  assert(fee >= 0n);
  return fee;
}
export function fee(ins, outs) {
  const cap = (o) => BigInt(o.capacity);
  return bitcoinFee(ins.map(cap), outs.map(cap));
}
export function privateLedger(rows) {
  const latest = new Map(rows.map((r) => [r.pool, r]));
  const fees = rows.flatMap((r) => r.ckb);
  assert.equal(new Set(fees.map((x) => x.tx)).size, fees.length);
  const btc = rows.flatMap((r) => (r.btc ? [r.btc] : []));
  assert.equal(new Set(btc.map((x) => x.tx)).size, btc.length);
  return {
    ckbFees: String(sum(fees.map((x) => BigInt(x.fee)))),
    btcFeesSat: String(sum(btc.map((x) => BigInt(x.fee)))),
    pendingBitcoin: rows.length - btc.length,
    share: String(sum(rows.map((x) => BigInt(x.share)))),
    retainedShare: String(
      sum(
        [...latest.values()]
          .filter((x) => !x.closed)
          .map((x) => BigInt(x.share)),
      ),
    ),
    base: String(
      sum([...latest.values()].map((x) => (x.closed ? 0n : BigInt(x.base)))),
    ),
    rows,
  };
}
const read = (f) => JSON.parse(readFileSync(f, "utf8"));
const save = (f, x) => {
  writeFileSync(f + ".tmp", JSON.stringify(x));
  renameSync(f + ".tmp", f);
};
function curl(url, body) {
  const opts = [
    "-q",
    "-fsS",
    "--max-time",
    "25",
    "--retry",
    "2",
    "--proto",
    "=http,https",
  ];
  if (body)
    opts.push("-H", "Content-Type: application/json", "--data-binary", "@-");
  return execFileSync("curl", [...opts, "--url", url], {
    input: body && JSON.stringify(body),
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
  }).trim();
}
function rpc(feed, calls) {
  const result = JSON.parse(
    curl(
      feed.ckbRpc,
      calls.map(([method, params], id) => ({
        id,
        method,
        params,
        jsonrpc: "2.0",
      })),
    ),
  );
  assert.equal(result.length, calls.length);
  return result
    .sort((a, b) => a.id - b.id)
    .map((x, i) => {
      assert(x.id === i && x.result && !x.error);
      return x.result;
    });
}
function state(tx, pool) {
  const i = tx.outputs.findIndex(
    (o, i) => o.type?.args === pool && tx.outputs_data[i].startsWith("0x01"),
  );
  if (i === -1) return;
  return {
    data: roundCodec.decode(ccc.bytesFrom(tx.outputs_data[i]).slice(1)),
    capacity: BigInt(tx.outputs[i].capacity),
  };
}
function loadTransactions(feed, events, report, cache) {
  const ids = new Set();
  for (const row of report.periods)
    for (const h of row.transactions) {
      const tx = events.get(h).tx;
      // The hash of a CKB transaction excludes witnesses. Bind its input_type to the block.
      if (state(tx, row.pool)?.data.phase === 3) ids.add(h);
      for (const i of tx.inputs)
        if (!events.has(i.previous_output.tx_hash))
          ids.add(i.previous_output.tx_hash);
    }
  const missing = [...ids].filter(
    (h) =>
      !cache[h] ||
      (events.has(h) && cache[h].block !== events.get(h).block_hash),
  );
  for (let j = 0; j < missing.length; j += 12) {
    const batch = missing.slice(j, j + 12);
    const replies = rpc(
      feed,
      batch.map((h) => ["get_transaction", [h]]),
    );
    replies.forEach(({ transaction: t, tx_status: st }, i) => {
      const h = batch[i];
      assert(st.status === "committed" && t.hash === h);
      if (events.has(h)) assert.equal(st.block_hash, events.get(h).block_hash);
      cache[h] = {
        block: st.block_hash,
        outputs: t.outputs,
        witness: t.witnesses[0],
      };
    });
  }
}
function breakdown(row, events, cache) {
  const opening = state(events.get(row.open_tx).tx, row.pool);
  const entries = row.transactions.map((h) => {
    const tx = events.get(h).tx;
    const ins = tx.inputs.map(
      ({ previous_output: v }) =>
        (events.get(v.tx_hash)?.tx ?? cache[v.tx_hash]).outputs[
          Number(v.index)
        ],
    );
    return { tx: h, fee: fee(ins, tx.outputs).toString() };
  });
  const last = row.transactions
    .filter((h) => state(events.get(h).tx, row.pool))
    .at(-1);
  const ready = state(events.get(last).tx, row.pool);
  const closed = row.transactions.some((h) => {
    const tx = events.get(h).tx;
    return (
      !state(tx, row.pool) &&
      tx.inputs.some((i) => i.previous_output.tx_hash === last)
    );
  });
  const base = String(opening.capacity - opening.data.carry);
  const item = {
    pool: row.pool,
    period: String(row.period),
    open: row.open_tx,
    settlement: null,
    ckb: entries,
    btc: null,
    closed,
    base,
    share: "0",
  };
  if (ready.data.phase !== 3 || !row.seal_tx) return item;
  item.settlement = last;
  const witness = ccc.WitnessArgs.fromBytes(cache[last].witness).inputType;
  if (!witness?.startsWith("0x01000000")) return item;
  const proof = settlementCodec.decode(ccc.bytesFrom(witness).slice(4));
  const sealed = state(events.get(row.seal_tx).tx, row.pool).data;
  const result = distribute(
    sealed,
    judge(proof.poolMap, proof.target.coinbase),
  );
  assert.equal(result.carry, ready.data.carry);
  item.share = String(result.fee);
  item.commitment = parseBitcoin(proof.sealTx);
  return item;
}
function prices(rows, feed, cache) {
  const known = new Map(
    rows
      .filter((r) => r.commitment)
      .map((r) => [r.commitment.txid, r.commitment]),
  );
  for (const row of rows) {
    const tx = row.commitment;
    if (!tx) continue;
    delete row.commitment;
    try {
      const inputs = tx.inputs.map(({ txid, vout }) => {
        let parent = known.get(txid);
        if (!parent) {
          const raw =
            cache[txid] ??
            "0x" + curl(feed.bitcoinApi + "/tx/" + txid + "/hex");
          parent = parseBitcoin(raw);
          assert.equal(parent.txid, txid);
          cache[txid] = raw;
        }
        return parent.outputs[vout].amount;
      });
      row.btc = {
        tx: tx.txid,
        fee: String(
          bitcoinFee(
            inputs,
            tx.outputs.map((o) => o.amount),
          ),
        ),
      };
    } catch {
      console.warn("Bitcoin fee unavailable", tx.txid);
    }
  }
}
export function publish(profile, work, binary) {
  const feed = read(profile),
    manifest = read(join(dirname(profile), feed.manifest));
  assert.equal(feed.network, "Testnet3");
  assert.equal(manifest.network, feed.network);
  const d = manifest.deployment;
  mkdirSync(work, { recursive: true });
  const dir = mkdtempSync(join(resolve(work), "run-"));
  const config = join(dir, "config.json"),
    out = join(dir, "public");
  save(config, {
    rpc: feed.ckbRpc,
    genesis: manifest.ckbGenesis,
    confirmations: feed.confirmations,
    pools: feed.watch.pools.map((args) => ({
      args,
      code_hash: d.codeHash,
      hash_type: d.hashType,
    })),
  });
  execFileSync(binary, ["live", config, out], { stdio: "inherit" });
  const report = read(join(out, "report.json")),
    evidence = read(join(out, "evidence.json"));
  assert(
    !report.sample &&
      report.operator &&
      report.pools.length === feed.watch.pools.length,
  );
  const events = new Map(
    evidence.pools.flatMap((p) => p.events.map((e) => [e.tx.hash, e])),
  );
  const path = join(work, "transactions.json"),
    cache = existsSync(path) ? read(path) : { ckb: {}, btc: {} };
  loadTransactions(feed, events, report, cache.ckb);
  const rows = report.periods.map((r) => breakdown(r, events, cache.ckb));
  prices(rows, feed, cache.btc);
  const header = rpc(feed, [
    ["get_header_by_number", ["0x" + report.height.toString(16)]],
  ])[0];
  assert.equal(header.hash, report.block_hash);
  const timestamp = Math.floor(Number(header.timestamp) / 1000);
  const { sealed, unsealed, pending, missed, expected, lead } = report.summary;
  const meta = {
    schema: 1,
    sample: false,
    network: feed.network,
    genesis: report.genesis,
    operator: report.operator,
    pools: feed.watch.pools,
    height: report.height,
    anchor: report.block_hash,
    timestamp,
  };
  const ledger = privateLedger(rows);
  save(path, cache);
  save(join(out, "summary.json"), {
    ...meta,
    sealed,
    unsealed,
    pending,
    missed,
    expected,
    early: lead[0],
    periods: rows.map(
      ({ pool, period, open, settlement, ckb, btc, share }, i) => ({
        pool,
        period,
        open,
        settlement,
        ckb,
        btc,
        share,
        status: report.periods[i].status,
      }),
    ),
  });
  save(join(work, "ledger.json"), { ...meta, ...ledger });
  const html = join(out, "index.html");
  const link =
    '<a href="summary.json" download><span lang="zh-CN">逐期费用</span><span lang="en">Round fees</span><code>summary.json</code></a>';
  writeFileSync(
    html,
    readFileSync(html, "utf8").replace(
      '<a href="report.json"',
      link + '<a href="report.json"',
    ),
  );
  console.log(out);
}
