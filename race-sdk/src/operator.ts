import type { Output } from "@ckb-ccc/bitcoin";
export type Observation = {
  phase: 0 | 1 | 2 | 3 | "new";
  count: number;
  maxBets: number;
  betDeadline: number;
  sealDeadline: number;
  resultDeadline: number;
  median: number;
  times: number[];
  tip: number;
  indexed: number;
  canonical: boolean;
  historyComplete: boolean;
  pending: boolean;
  eligible: number;
  carry: bigint;
  requestConfirmedAt: number;
  refundWait: number;
  proofsReady?: boolean;
  sealConfirmations?: number;
  commitmentMissing?: boolean;
  bitcoinHeight?: number;
  lastCommitHeight?: number;
};
export function nextAction(s: Observation) {
  if (!s.canonical || s.pending || s.indexed !== s.tip || !s.historyComplete)
    return "wait";
  if (s.phase === "new") return "open";
  if (s.phase === 3) return "renew";
  if (s.phase === 0) {
    if (s.eligible > 0) return "collect";
    if (!s.count)
      return s.median >= s.resultDeadline
        ? s.carry
          ? "retain"
          : "cancel"
        : "wait";
    if (s.times.length !== 37 || s.times.some((t) => !Number.isSafeInteger(t)))
      return "wait";
    const median = [...s.times].sort((a, b) => a - b)[18]!;
    return s.median >= s.sealDeadline &&
      median > s.betDeadline &&
      median >= s.sealDeadline
      ? "seal"
      : "wait";
  }
  if (s.proofsReady) return "settle";
  if (s.phase === 1) {
    if (s.median >= s.resultDeadline) return "request";
    if (
      s.commitmentMissing &&
      (s.sealConfirmations ?? 0) >= 24 &&
      s.bitcoinHeight !== undefined &&
      s.lastCommitHeight !== undefined &&
      s.bitcoinHeight < s.lastCommitHeight
    )
      return "commit";
  }
  if (
    s.phase === 2 &&
    s.requestConfirmedAt > 0 &&
    s.median >= s.requestConfirmedAt + s.refundWait
  )
    return "refund";
  return "wait";
}
export interface OperatorPort {
  observe(id: string): Promise<Observation>;
  execute(
    id: string,
    action: Exclude<ReturnType<typeof nextAction>, "wait">,
    snapshot: Observation,
  ): Promise<string>;
}
/** One action at most per pool per pass. Serialize use of the funding wallet. */
export async function processPools(ids: string[], port: OperatorPort) {
  if (new Set(ids).size !== ids.length) throw Error("duplicate pool");
  const result = [];
  for (const id of ids) {
    try {
      const state = await port.observe(id),
        action = nextAction(state);
      const txid =
        action === "wait" ? undefined : await port.execute(id, action, state);
      result.push({ id, action, txid });
    } catch (error) {
      result.push({
        id,
        error: error instanceof Error ? error.message : "operation failed",
      });
    }
  }
  return result;
}
export async function scanStart(
  sealedAt: number,
  first: number,
  updates: { ckb: number; btc: number; hash: string }[],
  hash: (n: number) => Promise<string>,
) {
  for (const row of [...updates].sort((a, b) => b.ckb - a.ckb))
    if (
      row.ckb < sealedAt &&
      row.btc >= first &&
      (await hash(row.btc)) === row.hash
    )
      return row.btc + 1;
  return first;
}
export function groupScripts(blocks: Output[][], limit: number) {
  if (!Number.isInteger(limit) || limit < 2 || limit > 32)
    throw Error("invalid option limit");
  const scores = new Map<Output["script"], number>();
  for (const outputs of blocks) {
    const paid = new Map<Output["script"], bigint>();
    let total = 0n;
    for (const o of outputs)
      if (o.amount > 0n) {
        total += o.amount;
        paid.set(o.script, (paid.get(o.script) ?? 0n) + o.amount);
      }
    for (const [script, amount] of paid)
      if (amount * 10n >= total * 9n)
        scores.set(script, (scores.get(script) ?? 0) + 1);
  }
  const result = Array.from(scores)
    .sort(([a, x], [b, y]) => y - x || (a < b ? -1 : a > b ? 1 : 0))
    .slice(0, limit)
    .map(([script]) => ({ name: "0x" as const, tags: [], scripts: [script] }));
  if (result.length < 2) throw Error("insufficient payout groups");
  return result;
}
