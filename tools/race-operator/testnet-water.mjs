import {
  assert,
  read,
  save,
  exists,
  now,
  client,
  ccc,
  op,
  genesis,
  btc,
} from "./core.mjs";
import { policy, funding } from "./capacity.mjs";
const floor = 425n * 100000000n;
const threshold = 735n * 100000000n;
function water(ckb, free) {
  return {
    eligible: ckb.every((v) => v >= floor) && free > 0,
    ckb: ckb.map((v, i) => (v < threshold ? i + 1 : 0)).filter(Boolean),
    btc: free < 3,
  };
}
assert.equal(water([floor], 1).eligible, true);
assert.equal(water([threshold], 0).eligible, false);
assert.equal(water([floor - 1n], 3).eligible, false);
assert.equal(water([threshold], 3).btc, false);
assert.deepEqual(water([0n, threshold, threshold - 1n], 1).ckb, [1, 3]);
const mode = process.argv[2];
assert.ok(["--check", "--claim-low"].includes(mode));
assert.equal(read("testnet3.json").network, "Testnet3");
await genesis();
assert.equal(policy.network, "Testnet3");
if (mode === "--claim-low") assert.ok(policy.freeFaucet);
const users = policy.npc ? read("ui-address.json") : [];
if (policy.npc) assert.equal(users.length, 5);
const balance = await Promise.all(
  users.map(async (u, i) => {
    const addr = await ccc.Address.fromString(u.ckb, client);
    assert.equal(addr.script.hash(), u.lockHash);
    assert.equal(u.name, "player" + (i + 1));
    return await client.getBalanceSingle(addr.script);
  }),
);
const f = await funding(),
  plan = water(balance, f.free);
const state = {
  checked: now(),
  btcHeight: await btc.height(),
  btcSlots: f.slots,
  btcReserved: f.due,
  btcFree: f.free,
  shannons: balance.map(String),
  ...plan,
};
save("balance.json", state);
console.log(
  "Testnet3 commitments available:",
  state.btcFree,
  "reserved:",
  state.btcReserved,
  "CKB faucet needed by:",
  plan.ckb,
  "BTC faucet needed:",
  plan.btc,
);

// Testnet3 only. A response is never credited as spendable balance.
if (
  mode === "--claim-low" &&
  plan.btc &&
  !exists("PAUSE") &&
  !exists("STOP-OPEN") &&
  !exists("STOP-WORKER")
) {
  const file = "btc-water.json";
  if (!exists(file) || now() - read(file).checked >= 86400) {
    assert.equal(policy.network, "Testnet3");
    assert.ok(policy.freeFaucet && op.bitcoin.startsWith("tb1q"));
    const url = "https://coinfaucet.eu/en/btc-testnet/";
    const result = { checked: now(), status: "requested" };
    save(file, result);
    const a = await fetch(url, {
      redirect: "error",
      signal: AbortSignal.timeout(18000),
    });
    assert.ok(a.ok);
    const form = (await a.text())
      .split('id="coin_form"')[1]
      ?.split("</form>")[0];
    if (!form || /captcha/i.test(form)) {
      save(file, { ...result, status: "manual-required" });
    } else {
      const token = /name="_token" value="([^"]+)"/.exec(form)?.[1];
      const button = /name="submit_form" value="([^"]*)"/.exec(form)?.[1];
      assert.ok(token && button !== undefined);
      const cookie = a.headers
        .getSetCookie()
        .map((s) => s.split(";")[0])
        .join("; ");
      const res = await fetch(url, {
        method: "POST",
        redirect: "manual",
        signal: AbortSignal.timeout(25000),
        headers: { Cookie: cookie, Referer: url, Origin: new URL(url).origin },
        body: new URLSearchParams({
          address: op.bitcoin,
          _token: token,
          submit_form: button,
        }),
      });
      const html = await res.text();
      const txid = /\/tx\/([a-f0-9]{64})/.exec(html)?.[1];
      save(file, {
        ...result,
        status: txid ? "pending" : "unconfirmed",
        txid,
        http: res.status,
      });
    }
  }
}
if (
  mode === "--claim-low" &&
  plan.ckb.length &&
  !exists("PAUSE") &&
  !exists("STOP-OPEN")
) {
  const x = plan.ckb.find(
    (i) =>
      !exists("ckb-water-" + i + ".json") ||
      now() - read("ckb-water-" + i + ".json").checked >= 86400,
  );
  if (!x) process.exit(0);
  const u = users[x - 1],
    file = "ckb-water-" + x + ".json";
  if (exists(file) && now() - read(file).checked < 86400) process.exit(0);
  const url = new URL("https://faucet-api.nervos.org/claim_events");
  const query = new URL(url);
  query.searchParams.set("address_hash", u.ckb);
  const get = await fetch(query, {
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
  assert.ok(get.ok);
  const { userAccount: info } = await get.json();
  assert.equal(info.address_hash, u.ckb);
  assert.ok(Number(info.remaining) >= 10000, "faucet monthly allowance");
  const record = {
    checked: now(),
    player: x,
    amountCKB: 10000,
    status: "requested",
  };
  save(file, record);
  const req = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      claim_event: { address_hash: u.ckb, amount: "10000" },
    }),
    redirect: "error",
    signal: AbortSignal.timeout(22000),
  });
  const reply = await req.json();
  assert.ok(
    req.ok && reply.data?.type === "claimEvent",
    "Pudge faucet request failed",
  );
  const a = reply.data.attributes;
  assert.equal(a.addressHash, u.ckb);
  save(file, { ...record, id: reply.data.id, status: a.status });
  console.log("Faucet request recorded. Wait for actual chain balance.");
}
