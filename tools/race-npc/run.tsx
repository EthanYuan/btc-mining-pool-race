import { parseArgs } from "node:util";
import { dirname, join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import fs from "node:fs";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { act } from "react";
import { CopyContext, copies } from "../../apps/web/src/copy/index.ts";
import { Wallet } from "../../apps/web/src/walletContext.ts";
import { Races } from "../../apps/web/src/components/LiveRounds.tsx";
import {
  selectNetwork,
  checkNetwork,
} from "../../apps/web/src/data/networks.ts";
import { readSnapshot, roundId } from "../../apps/web/src/data/feed.ts";
import { createTestnet } from "../../apps/web/src/data/testnet.ts";
import { account, protect } from "./signer.ts";
import { choices, eligible, validate, limit, receipt } from "./policy.mjs";

const { values: args } = parseArgs({
  options: {
    config: { type: "string" },
    event: { type: "string" },
    send: { type: "boolean" },
    watch: { type: "boolean" },
    addresses: { type: "boolean" },
  },
});
const read = (file) => JSON.parse(fs.readFileSync(file, "utf8"));
const unix = () => Math.floor(Date.now() / 1000);
assert.ok(args.config, "Pass --config /path/to/config.json");
const cfg = read(args.config);
validate(cfg);
const local = (p) => resolve(dirname(args.config), p);
const state = local(cfg.state);
const credentials =
  process.env.CREDENTIALS_DIRECTORY || process.env.RACE_NPC_CREDENTIALS;
const stopped = () =>
  ["PAUSE", "STOP-OPEN", "STOP-WORKER"].some(
    (file) => fs.existsSync(join(state, file)) || fs.existsSync(local(file)),
  );
assert.ok(!args.event || /^[1-9][0-9]*$/.test(args.event));
assert.ok(!args.addresses || (!args.send && !args.watch));
process.umask(0o077);

async function checkAccounts() {
  assert.ok(credentials, "Set RACE_NPC_CREDENTIALS or CREDENTIALS_DIRECTORY");
  const owners = new Set();
  for (const name of cfg.accounts) {
    const a = await account(name, credentials);
    a.disconnect();
    if (args.addresses) console.log(name, a.address, a.lockHash);
    else
      assert.equal(
        cfg.lockHashes?.[name],
        a.lockHash,
        "Check the account lock hash",
      );
    owners.add(a.lockHash);
  }
  assert.equal(owners.size, cfg.accounts.length, "Duplicate account");
}

async function run() {
  const manifest = read(local(cfg.manifest));
  const test = selectNetwork("?network=testnet3");
  assert.ok(
    manifest.deployment &&
      manifest.network === test.manifest.network &&
      manifest.ckbGenesis === test.manifest.ckbGenesis &&
      manifest.bitcoinGenesis === test.manifest.bitcoinGenesis,
  );
  const profile = { ...test, manifest };
  const source = createTestnet(cfg.feed, fetch, profile);
  const raw = await source.get("snapshot", new AbortController().signal);
  checkNetwork(profile, raw);
  for (const key of ["codeHash", "hashType", "spvTypeHash"])
    assert.equal(raw.deployment[key], manifest.deployment[key]);
  const data = readSnapshot(raw);
  assert.ok(
    data.status === "ready" && data.bitcoin.status === "ready",
    "Stale feed",
  );
  for (const r of data.lobby || []) {
    if (args.event && r.event !== Number(args.event)) continue;
    if (!r.openingRef || !cfg.pools.includes(r.pool)) continue;
    const pending = cfg.accounts.filter(
      (id) => !fs.existsSync(receipt(state, r, id)),
    );
    if (!eligible(cfg, r, unix(), data.bitcoin.height, pending.length))
      continue;
    assert.ok(r.termsHash && r.mappingBytes);
    const file = receipt(state, r, cfg.accounts[0]).replace(
      /\.[^.]+\.bet\.json$/,
      ".plan.json",
    );
    if (!fs.existsSync(file))
      fs.writeFileSync(file, JSON.stringify(choices(cfg, r)), {
        flag: "wx",
        mode: 0o600,
        flush: true,
      });
    const picks = read(file);
    assert.deepEqual(
      picks.map((p) => p.account),
      cfg.accounts,
      "Account list changed during the round",
    );
    for (const p of picks) {
      if (!pending.includes(p.account)) continue;
      assert.ok(
        Number.isSafeInteger(p.stakeCKB) &&
          p.stakeCKB >= cfg.stake[0] &&
          p.stakeCKB <= cfg.stake[1],
      );
      assert.ok(
        Number.isSafeInteger(p.choice) &&
          p.choice >= 0 &&
          p.choice < r.groups.length,
      );
      if (stopped()) return;
      const guard = () => {
        assert.ok(
          args.send &&
            !stopped() &&
            unix() + cfg.marginSeconds < r.terms.betDeadline,
          "Stopped",
        );
        assert.ok(!fs.existsSync(receipt(state, r, p.account)));
        limit(cfg, state, p.stakeCKB);
      };
      const current = args.send
        ? await account(p.account, credentials, guard)
        : { name: p.account, address: "Preview" };
      try {
        if (args.send) {
          guard();
          assert.equal(current.lockHash, cfg.lockHashes[p.account]);
          protect(current, cfg, state, r, p, guard);
        }
        await ticket(data, source, current, r, p);
      } finally {
        current.disconnect?.();
      }
    }
  }
}

async function ticket(data, source, current, r, p) {
  const url = new URL(cfg.feed);
  url.search = new URLSearchParams({
    network: "testnet3",
    pool: r.pool,
    period: r.period,
  }).toString();
  const dom = new JSDOM('<div id="root"></div>', {
    url: url.href,
    pretendToBeVisual: true,
  });
  const window = dom.window,
    document = window.document;
  Object.assign(globalThis, {
    window,
    document,
    location: window.location,
    HTMLElement: window.HTMLElement,
    HTMLInputElement: window.HTMLInputElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { createRoot } = await import("react-dom/client");
  const root = createRoot(document.getElementById("root"));
  const el = (s) => document.querySelector(s);
  const all = (s) => Array.from(document.querySelectorAll(s));
  const click = async (button) => {
    assert.ok(button && !button.disabled);
    await act(async () => button.click());
  };
  try {
    await act(async () =>
      root.render(
        <CopyContext.Provider value={copies.en}>
          <Wallet.Provider
            value={{
              current,
              connect: () => {
                throw Error("Disconnected");
              },
            }}
          >
            <Races source={source} data={data} stale={false} />
          </Wallet.Provider>
        </CopyContext.Provider>,
      ),
    );
    const room = all("button.room").find((b) => b.dataset.id === roundId(r));
    await click(room);
    assert.equal(room.getAttribute("aria-pressed"), "true");
    assert.equal(el("[data-round]")?.dataset.round, roundId(r));
    const horse = all(".pick-list button")[p.choice];
    await click(horse);
    assert.equal(horse.getAttribute("aria-pressed"), "true");
    const input = el(".live-ticket input");
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype,
        "value",
      ).set.call(input, String(p.stakeCKB));
      input.dispatchEvent(new window.Event("input", { bubbles: true }));
    });
    const submit = el(".live-ticket .feed-action");
    assert.equal(submit?.disabled, false);
    console.log(
      args.send ? "Submit" : "Preview",
      r.event,
      p.account,
      "horse",
      p.choice + 1,
      p.stakeCKB,
      "CKB",
    );
    if (!args.send) return;
    await click(submit);
    for (
      let i = 0;
      i < 300 && !el(".sent-bets a[title],.live-ticket code[role=status]");
      i++
    )
      await act(async () => sleep(400));
    const hash = el(".sent-bets a[title]")?.title;
    assert.ok(
      hash,
      "No broadcast confirmation. Check the receipt and the chain before retrying.",
    );
    assert.equal(read(receipt(state, r, p.account)).hash, hash);
    console.log("Submitted", r.event, p.account, hash);
  } finally {
    await act(async () => root.unmount());
    window.close();
  }
}

async function main() {
  if (args.send || args.addresses) await checkAccounts();
  if (args.addresses) return;
  fs.mkdirSync(state, { recursive: true, mode: 0o700 });
  const { DatabaseSync } = await import("node:sqlite");
  const lock = new DatabaseSync(join(state, "worker.sqlite"));
  try {
    lock.exec("BEGIN IMMEDIATE");
    do {
      if (stopped()) return;
      try {
        await run();
      } catch (e) {
        if (!args.watch) throw e;
        console.error("Round check failed", e.name);
      }
      if (args.watch) await sleep((cfg.pollSeconds ?? 45) * 1000);
    } while (args.watch);
  } finally {
    lock.close();
  }
}
// Close the CLI after React's scheduler has released the page. No broadcast is pending here.
main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(
      e.name,
      args.send || args.addresses
        ? "Check test accounts, config and receipts"
        : e.message,
    );
    process.exit(1);
  });
