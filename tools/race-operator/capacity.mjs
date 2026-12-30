import { stillReserved } from "./recovery.mjs";
import { available } from "./coins.mjs";
import { config, select, slotCount } from "./policy.mjs";
import { read, exists, fs, sats, assert, bitcoin } from "./core.mjs";
export const policy = config(read("policy.json"));
export const start = policy.firstJob;
export const jobs = () =>
  fs
    .readdirSync(".")
    .map((f) => /^r([0-9]+)-open[.]json$/.exec(f))
    .filter(Boolean)
    .map((x) => Number(x[1]))
    .sort((a, b) => a - b);
export const prefix = (n) => "r" + n + "-";
export const path = () => "";
export const get = (n, k) => read(path(n) + prefix(n) + k + ".json");
export async function funding() {
  assert.equal(policy.feePerCommitSat, 160);
  assert.equal(policy.changeFloor, 295);
  const unspent = await sats(),
    receipts = [],
    ids = jobs();
  for (const n of ids) {
    if (!exists(prefix(n) + "commit.json")) continue;
    const row = get(n, "commit");
    const closed =
      exists(prefix(n) + "result.json") && exists(prefix(n) + "scan.json");
    if (await stillReserved(row, closed, unspent, bitcoin.absent))
      receipts.push(row);
  }
  const coins = available(unspent, receipts);
  const slots = slotCount(
    coins.map((x) => x.value),
    0,
    policy,
  );
  const due = ids.filter(
    (n) =>
      !["commit", "missed", "result"].some((k) =>
        exists(prefix(n) + k + ".json"),
      ),
  ).length;
  return { slots, due, coins, free: slots - due };
}
export function candidate(n, after = 0) {
  const ids = jobs(),
    last = ids.at(-1);
  assert.equal(n, last ? last + 1 : start);
  // Do not reuse the funding input or event number during submission.
  if (
    last &&
    (get(last, "open").status !== "committed" ||
      !exists(prefix(last) + "ui-picks.json"))
  )
    return;
  const latest = new Map(Object.entries(policy.targets));
  const active = [];
  const ready = (id) => exists(prefix(id) + "result.json");
  for (const id of ids) {
    const terms = get(id, "open-terms");
    if (latest.has(terms.letter)) latest.set(terms.letter, id);
    if (!ready(id)) active.push(terms.targetHeight);
  }
  const choices = Array.from(latest, ([letter, previous]) => ({
    letter,
    previous,
  }));
  const slot = select(choices, ready, active.length, policy, after);
  return slot && { ...slot, active };
}
