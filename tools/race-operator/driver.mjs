import {
  read,
  save,
  assert,
  exists,
  fs,
  now,
  btc,
  sleep,
  genesis,
  client,
  ccc,
  signer,
  r,
  manifest0,
  feed0,
} from "./core.mjs";
import {
  jobs,
  policy,
  candidate,
  get,
  prefix,
  start,
  funding,
} from "./capacity.mjs";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const check = process.argv[2] === "--check";
assert.ok(check || process.argv[2] === "--run-testnet3");
assert.equal(policy.network, "Testnet3");
process.umask(0o077);
const paused = () => exists("PAUSE") || exists("STOP-WORKER");
const canOpen = () => !paused() && !exists("STOP-OPEN");
const ready = (n, k) => exists(prefix(n) + k + ".json");
const log = (...m) => console.log(new Date().toISOString(), ...m);
function run(name, script, ...args) {
  const file = name + ".log";
  if (exists(file) && fs.statSync(file).size > 1000000)
    fs.renameSync(file, file + ".previous");
  const fd = fs.openSync(file, "a", 0o600);
  return new Promise((resolve) => {
    const proc = spawn(process.execPath, [here(script), ...args], {
      stdio: ["ignore", fd, fd],
      env: { ...process.env, NODE_NO_WARNINGS: "1" },
      timeout: script.endsWith("run.mjs") ? 720000 : 300000,
    });
    fs.closeSync(fd);
    proc.on("error", () => resolve(false));
    proc.on("exit", (code) => {
      if (code !== 0) log("deferred", name, code);
      resolve(code === 0);
    });
  });
}
const tx = (n, script, ...args) =>
  !paused() &&
  run(prefix(n) + script, script + ".mjs", "--send", String(n), ...args);
async function bots(n) {
  if (!policy.npc || !canOpen() || ready(n, "verified") || n < start) return;
  const ref = get(n, "open").hash + "-0",
    list = read("ui-address.json");
  const records = () =>
    list.map((u) => "npc/" + ref + "." + u.name + ".bet.json");
  if (!records().every(exists)) {
    const a = await client.getTipHeader();
    if (Number(a.number) + 1 - get(n, "open").blockNumber < 24) return;
    await run(
      prefix(n) + "npc",
      "../race-npc/dist/run.mjs",
      "--config",
      "npc.json",
      "--event",
      String(n),
      "--send",
    );
  }
  const verified = [];
  for (const [i, file] of records().entries()) {
    if (!exists(file)) return;
    const bet = read(file);
    assert.equal(bet.lockHash, list[i].lockHash);
    assert.equal(bet.pool, get(n, "open-terms").pool);
    assert.equal(bet.openingRef, get(n, "open").hash + ":0");
    const a = await client.getTransactionNoCache(bet.hash);
    if (a?.status !== "committed") return;
    const t = a.transaction;
    assert.equal(t.hash(), bet.hash);
    assert.equal(t.outputs[0].type.args, bet.pool);
    assert.equal(t.outputs[0].capacity, BigInt(bet.stakeCKB) * 100000000n);
    const data = r.betCodec.decode(ccc.bytesFrom(t.outputsData[0]).slice(1));
    assert.equal(data.payoutLock.hash(), bet.lockHash);
    assert.equal(data.terms.choice, bet.choice);
    assert.equal(Number(data.terms.period), get(n, "open-terms").period);
    verified.push(bet);
  }
  assert.equal(new Set(verified.map((b) => b.hash)).size, 5);
  save(prefix(n) + "verified.json", verified);
  log("NPC bets confirmed", n, verified.length);
}
async function maintain(n, height) {
  if (ready(n, "result") || paused()) return;
  const terms = get(n, "open-terms");
  if (!ready(n, "ui-picks")) return tx(n, "open");
  if (ready(n, "seal")) {
    if (get(n, "seal").status !== "committed") await tx(n, "phases", "seal");
    else await tx(n, "advance");
    return;
  }
  if (
    now() + 180 < terms.betDeadline &&
    height !== null &&
    height < terms.lastCommit
  ) {
    try {
      await bots(n);
    } catch (e) {
      log("NPC deferred", n, e.name);
    }
  }
  if ((await tx(n, "collect-live")) && now() >= terms.sealDeadline)
    await tx(n, "phases", "seal");
}
let deferred = 0;
async function tick() {
  const ids = jobs(),
    next = (ids.at(-1) ?? start - 1) + 1;
  const active = ids.filter((n) => !ready(n, "result"));
  const height = await btc.height().catch(() => null);
  const slot =
    canOpen() && height !== null ? candidate(next, deferred) : undefined;
  const state = {
    checked: now(),
    height,
    active,
    events: active.map((n) => {
      const t = get(n, "open-terms");
      return {
        n,
        letter: t.letter,
        period: t.period,
        deadline: t.betDeadline,
        target: t.targetHeight,
        verified: ready(n, "verified"),
        sealed: ready(n, "seal"),
        committedBTC: ready(n, "commit-status"),
        missed: ready(n, "missed"),
        pendingRefund: ready(n, "request"),
        submission: ready(n, "commit") ? get(n, "commit").status : undefined,
        scanNext:
          ready(n, "scan") && !get(n, "scan").complete
            ? get(n, "scan").next
            : undefined,
        overdue:
          now() >= t.resultDeadline &&
          !ready(n, "request") &&
          !ready(n, "settle"),
      };
    }),
    next,
    available: slot?.letter,
    stopOpening: !canOpen(),
  };
  if (check) {
    const f = await funding();
    log(
      "check",
      JSON.stringify({
        active,
        next,
        height,
        free: f.free,
        reserved: f.due,
        available: state.available,
      }),
    );
    return;
  }
  const overdue = state.events.filter((e) => e.overdue).map((e) => e.n);
  if (overdue.length) log("past result deadline", overdue.join(","));
  save("status.json", state);
  if (paused()) return;
  for (const n of active)
    try {
      await maintain(n, height);
    } catch (e) {
      log("period deferred", n, e.name);
    }
  if (
    canOpen() &&
    (!exists("balance.json") || now() - read("balance.json").checked >= 1200)
  ) {
    await run(
      "balance",
      "testnet-water.mjs",
      policy.freeFaucet ? "--claim-low" : "--check",
    );
  }
  // A settlement or refund above can have released a pool this tick.
  const renewal =
    canOpen() && height !== null ? candidate(next, deferred) : undefined;
  if (renewal) {
    const f = await funding();
    if (f.free < 1) {
      log(
        "awaiting test sats",
        "slots",
        f.slots,
        "reserved",
        f.due,
        "free",
        f.free,
      );
      return;
    }
    const opened = await tx(next, "open", String(deferred));
    if (ready(next, "open")) {
      deferred = 0;
      if (opened)
        log(
          "renewal",
          get(next, "open-terms").letter,
          next,
          get(next, "open").hash,
        );
    } else {
      deferred = renewal.previous;
      log("renewal deferred", renewal.letter, next);
    }
  }
}
assert.equal(feed0.network, policy.network);
await genesis();
await r.verifyNetwork(manifest0, client, btc);
if (policy.npc) {
  const cfg = read("npc.json"),
    users = read("ui-address.json");
  assert.equal(users.length, 5);
  assert.deepEqual(
    cfg.accounts,
    users.map((u) => u.name),
  );
  assert.ok(users.every((u) => cfg.lockHashes[u.name] === u.lockHash));
  assert.equal(cfg.state, "npc");
  assert.deepEqual(cfg.stake, [policy.minimumCKB, policy.maximumCKB]);
  assert.equal(cfg.maxFeeShannons, 1000000);
}
if (process.env.CREDENTIALS_DIRECTORY || !check) await signer(0);
if (check) {
  await tick();
  if (process.env.CREDENTIALS_DIRECTORY && policy.npc)
    assert.ok(
      await run(
        "account-check",
        "../race-npc/dist/run.mjs",
        "--config",
        "npc.json",
        "--addresses",
      ),
    );
} else {
  const db = new DatabaseSync("operator.sqlite");
  db.exec("BEGIN IMMEDIATE");
  log("Testnet3 operator started");
  try {
    while (!exists("STOP-WORKER")) {
      try {
        await tick();
      } catch (e) {
        log("deferred", e.name);
      }
      await sleep(35000);
    }
  } finally {
    db.close();
  }
}
