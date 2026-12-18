import type { Output } from "@ckb-ccc/bitcoin";
export function groupScripts(blocks: Output[][], limit = 32) {
  if (!Number.isInteger(limit) || limit < 2 || limit > 32)
    throw Error("invalid option limit");
  const scores = new Map<Output["script"], number>();
  const receipts = new Map<Output["script"], number[]>();
  for (const [index, outputs] of blocks.entries()) {
    const paid = new Map<Output["script"], bigint>();
    let total = 0n;
    for (const o of outputs)
      if (o.amount > 0n) {
        total += o.amount;
        const key = o.script.toLowerCase() as Output["script"];
        paid.set(key, (paid.get(key) ?? 0n) + o.amount);
      }
    for (const [script, amount] of paid) {
      // Include minority payments and blocks with no winning script.
      const rows = receipts.get(script) ?? [];
      rows.push(index);
      receipts.set(script, rows);
      if (amount * 10n >= total * 9n)
        scores.set(script, (scores.get(script) ?? 0) + 1);
    }
  }
  const ranked = Array.from(scores).sort(
    ([a, x], [b, y]) => y - x || (a < b ? -1 : a > b ? 1 : 0),
  );
  const occupied = new Set<number>();
  const result = [];
  for (const [script] of ranked) {
    const rows = receipts.get(script)!;
    if (rows.some((i) => occupied.has(i))) continue;
    for (const i of rows) occupied.add(i);
    result.push({ name: "0x" as const, tags: [], scripts: [script] });
    if (result.length === limit) break;
  }
  if (result.length < 2) throw Error("insufficient payout groups");
  return result;
}
