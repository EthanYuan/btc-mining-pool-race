import { available } from "./coins.mjs";
import { config, select, slotCount } from "./policy.mjs";
import { read, exists, fs, sats, assert, now } from "./core.mjs";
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
    receipts = jobs()
      .filter((n) => exists(prefix(n) + "commit.json"))
      .map((n) => get(n, "commit"));
  const coins = available(unspent, receipts);
  const slots = slotCount(
    coins.map((x) => x.value),
    0,
    policy,
  );
  const due = jobs().filter(
    (n) =>
      !["commit", "missed", "result"].some((k) =>
        exists(prefix(n) + k + ".json"),
      ),
  ).length;
  return { slots, due, coins, free: slots - due };
}
export function candidate(n) {
  const ids = jobs(),
    last = ids.at(-1);
  assert.equal(n, last ? last + 1 : start);
  if (last && !exists(prefix(last) + "ui-picks.json") && policy.npc) return;
  const choices = Object.entries(policy.targets)
    .map(([letter, num]) => ({
      letter,
      previous:
        ids.filter((i) => get(i, "open-terms").letter === letter).at(-1) ?? num,
    }))
    .sort((aa, bb) => aa.previous - bb.previous);
  return select(
    choices,
    (s) => exists(prefix(s) + "result.json"),
    ids.filter((id) => !exists(prefix(id) + "result.json")).length,
    last ? now() - get(last, "open-terms").created : Infinity,
    policy,
  );
}
