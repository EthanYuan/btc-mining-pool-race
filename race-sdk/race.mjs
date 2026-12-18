#!/usr/bin/env node
// Build unsigned Race transactions unless the operator explicitly opts in.
import { ccc } from "@ckb-ccc/core";
import { readFile } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import * as r from "./dist/index.js";
import {
  locate,
  auditPool,
  buildMap,
  opening,
  resolveResult,
} from "./runtime.mjs";

const json = async (file) => JSON.parse(await readFile(file, "utf8"));
const print = (x) =>
  console.log(
    JSON.stringify(x, (_, v) => (typeof v === "bigint" ? v.toString() : v)),
  );
const [verb, file, jobFile, ...flags] = process.argv.slice(2);
if (
  !file ||
  !jobFile ||
  ![
    "map",
    "open",
    "renew",
    "collect",
    "seal",
    "commit",
    "settle",
    "request",
    "refund",
    "cancel",
    "refund-bet",
    "close",
    "run",
  ].includes(verb) ||
  flags.some((f) => !["--send", "--follow"].includes(f))
)
  throw Error("race ACTION FEED.json JOB.json [--send] [--follow]");
const profile = await json(file),
  job = await json(jobFile),
  manifest = await json(resolve(dirname(file), profile.manifest));
// Load the expected chain identity from the bundled operator policy, never
// from the path supplied by the caller.
if (profile.network !== "Testnet3" && profile.network !== "Testnet4")
  throw Error("expected Testnet3 or Testnet4");
const policyUrl = new URL(
  profile.network === "Testnet3"
    ? "../config/operator.testnet3.example.json"
    : "../config/operator.example.json",
  import.meta.url,
);
const policy = await json(policyUrl);
const trusted = await json(new URL(policy.manifest, policyUrl));
if (
  profile.network !== policy.network ||
  profile.network !== trusted.network ||
  profile.network !== manifest.network
)
  throw Error("network mismatch");
if (manifest.schemaVersion !== 1 || manifest.protocolVersion !== 4)
  throw Error("expected Race v4 protocol and schema 1");
if (
  manifest.ckbGenesis !== trusted.ckbGenesis ||
  manifest.bitcoinGenesis !== trusted.bitcoinGenesis
)
  throw Error("unexpected genesis for " + profile.network);
const auto = flags.includes("--follow"),
  send = flags.includes("--send");
if (auto && (verb !== "run" || !send))
  throw Error("--follow requires run and --send");
const client = new ccc.ClientPublicTestnet({
    url: profile.ckbRpc,
    fallbacks: [],
  }),
  btc = new r.BitcoinSource(profile.bitcoinApi);
if (verb === "map") {
  if ((await btc.hash(0)) !== manifest.bitcoinGenesis)
    throw Error("wrong Bitcoin network");
  print(await buildMap(btc, job.start, job.count, job.groups));
} else {
  const d = await r.verifyNetwork(manifest, client, btc);
  const signer = send
    ? new ccc.SignerCkbPrivateKey(client, process.env.RACE_TESTNET_KEY ?? "")
    : null;
  const index = async () => {
    const res = await fetch(profile.ckbRpc, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        id: 1,
        jsonrpc: "2.0",
        method: "get_indexer_tip",
        params: [],
      }),
      redirect: "error",
      signal: AbortSignal.timeout(15000),
    });
    const body = await res.json();
    if (!res.ok || body.error || !body.result)
      throw Error("indexer unavailable");
    return body.result;
  };
  async function fund(j) {
    if (j.funding)
      return (await r.loadBorn(client, r.parsePoint(j.funding))).cell;
    if (!signer)
      throw Error("supply a plain funding outpoint for offline review");
    const lock = (await signer.getRecommendedAddressObj()).script;
    for await (const cell of client.findCellsByLock(lock, null, true, "desc")) {
      if (!cell.cellOutput.type && cell.outputData === "0x")
        return (await r.loadBorn(client, cell.outPoint)).cell;
    }
    throw Error("no operator input");
  }
  async function create(j, ready) {
    const input = await fund(j),
      prev = ready ? r.readRound(d, ready.cell) : null;
    const m = j.map ?? (await json(j.mapFile)).map;
    const p = { ...policy.roundDefaults, ...j.schedule };
    const tip = await btc.height(),
      now = Math.floor(Date.now() / 1000);
    const deadline = now + p.betWindowSeconds,
      seal = deadline + p.reviewWindowSeconds;
    const height =
      j.targetHeight ??
      Math.max(
        (prev?.config.targetHeight ?? 0) + 1,
        tip + Math.ceil((seal - now) / 600) + p.leadBlocks + 6,
      );
    if (height < tip + Math.ceil((seal - now) / 600) + p.leadBlocks + 1)
      throw Error("target too close");
    const c = {
      version: 4,
      spvTypeHash: d.spvTypeHash,
      targetHeight: height,
      leadBlocks: p.leadBlocks,
      resultDepth: p.resultDepth,
      poolMapHash: ccc.hashCkb(r.checkedPoolMap(m)),
      poolCount: m.length,
      minStake: BigInt(p.minStakeShannons),
      maxBets: p.maxBets,
      betDeadline: BigInt(deadline),
      sealDeadline: r.ABS | BigInt(seal),
      resultDeadline:
        r.ABS | BigInt(now + (height - tip) * 600 + p.resultGraceSeconds),
      refundWait: r.REL | BigInt(p.refundWaitSeconds),
      maxFee: BigInt(d.feeCeilingShannons),
      rakeBps: p.rakeBps,
      operatorLock: input.cellOutput.lock,
    };
    return r.open(
      d,
      c,
      m,
      input,
      BigInt(j.reserveShannons) + (prev?.carry ?? 0n),
      ready?.cell,
    );
  }
  async function run(j) {
    await r.verifyNetwork(manifest, client, btc);
    let action = verb,
      tx,
      current;
    if (verb === "refund-bet")
      tx = r.refundBet(d, (await r.loadBorn(client, r.parsePoint(j.bet))).cell);
    else if (verb === "open") tx = await create(j);
    else {
      current = await locate(d, client, j.pool);
      const a = r.readRound(d, current.cell),
        c = a.config;
      if (a.phase !== 3) await opening(d, client, current.cell.outPoint);
      const audit =
        a.phase === 0 ? await auditPool(d, client, current, index) : null;
      const tip = audit?.tip ?? (await client.getTipHeader());
      const times =
        audit?.times ??
        (await Promise.all(
          Array.from({ length: 37 }, async (_, i) =>
            Number(
              (await client.getHeaderByNumberNoCache(tip.number - BigInt(i)))
                .timestamp / 1000n,
            ),
          ),
        ));
      const median = [...times].sort((x, y) => x - y)[18];
      const observation = {
        phase: a.phase,
        count: a.bets.length,
        maxBets: c.maxBets,
        betDeadline: Number(c.betDeadline),
        sealDeadline: Number(c.sealDeadline & r.MASK),
        resultDeadline: Number(c.resultDeadline & r.MASK),
        median,
        times,
        tip: Number(tip.number),
        indexed: Number(tip.number),
        canonical: true,
        historyComplete: true,
        pending: false,
        eligible: audit?.eligible.length ?? 0,
        carry: a.carry,
        requestConfirmedAt: Number(current.timestamp / 1000n),
        refundWait: Number(c.refundWait & r.MASK),
      };
      const planned = r.nextAction(observation);
      if (verb === "run") {
        action = planned;
        if (
          [1, 2].includes(a.phase) &&
          j.proofRpc &&
          (await btc.height()) >= c.targetHeight + c.resultDepth
        ) {
          try {
            tx = await resolveResult(d, client, btc, current, j);
            action = "settle";
          } catch (error) {
            print({ pool: j.pool, proof: error.message });
            if (action === "wait") return;
          }
        }
        if (action === "wait")
          return print({
            pool: j.pool,
            action,
            phase: a.phase,
            period: a.period,
          });
      }
      if (["collect", "seal"].includes(action) && planned !== action)
        throw Error("history or median does not permit this action");
      if (action === "renew") tx = await create(j, current);
      else if (action === "collect")
        tx = r.collect(d, current, audit.eligible.slice(0, 64), await fund(j));
      else if (["seal", "request", "refund"].includes(action))
        tx = r.advance(d, current, action);
      else if (["cancel", "retain", "close"].includes(action))
        tx = r.close(
          d,
          current,
          action === "retain" ? undefined : await fund(j),
        );
      else if (action === "commit") {
        const psbt = r.sealPsbt(
          d,
          current,
          Number(tip.number - current.height + 1n),
          await btc.height(),
          j.inputs,
          j.outputs.map((x) => ({ ...x, amount: BigInt(x.amount) })),
          BigInt(j.fee),
        );
        return print({ pool: j.pool, action, psbt });
      } else if (action === "settle")
        tx ??= await resolveResult(d, client, btc, current, j);
    }
    if (!tx) throw Error("missing transaction");
    const pool = j.pool ?? tx.outputs[0]?.type?.args;
    if (!send)
      return print({
        pool,
        action,
        needsFunding: true,
        unsigned: ccc.hexFrom(tx.toBytes()),
      });
    const signed = await r.signChecked(
      tx,
      signer,
      BigInt(d.feeCeilingShannons),
    );
    await r.verifyNetwork(manifest, client, btc);
    if (current) await r.loadBorn(client, current.cell.outPoint);
    if (
      action === "seal" &&
      (await auditPool(d, client, current, index)).eligible.length
    )
      throw Error("new eligible bet");
    const txid = await client.sendTransaction(signed, "passthrough");
    if (txid !== signed.hash()) throw Error("wrong transaction id");
    print({ pool, action, txid });
    await client.waitTransaction(txid, 1);
  }
  const jobs = verb === "run" ? job.pools : [job];
  if (
    !Array.isArray(jobs) ||
    !jobs.length ||
    new Set(jobs.map((j) => j.pool)).size !== jobs.length
  )
    throw Error("invalid pool list");
  do {
    for (const j of jobs)
      try {
        await run(j);
      } catch (error) {
        print({ pool: j.pool, error: error.message });
        if (!auto) process.exitCode = 1;
      }
    if (auto) await sleep(30000);
  } while (auto);
}
