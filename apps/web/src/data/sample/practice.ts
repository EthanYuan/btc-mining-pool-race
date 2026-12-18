// Isolated simulation of the three open lobby events. No block judging,
// network access, signing or settlement instructions.
import type { Entry, RoundView } from '../types.ts'
import { canEnter } from '../../lib/market.ts'
import { block, sampleHex } from './fixtures.ts'
import { FEE, stakeIssue, UNIT } from './market.ts'

// Fixed before a player picks a group. A miss is different from a lost bet.
const targets = new Map<number, number | null>([
  [1048, 0],
  [1049, 1],
  [1050, null],
])
const ckb = (amount: bigint) => Number(amount) / Number(UNIT)

export function playRound(base: RoundView, index: number, stake: bigint) {
  const hit = targets.get(base.event)
  if (
    hit === undefined ||
    !canEnter(base, true) ||
    base.entries.length >= base.maxBets ||
    !Number.isInteger(index) ||
    !base.groupIds[index] ||
    stakeIssue(stake)
  )
    return null

  const outpoint = sampleHex(['playground', base.event, index, stake].join('/')) + ':0'
  const ticket: Entry = { owner: 0, choice: index, stake: ckb(stake), outpoint, state: 'included' }
  const entries = [...base.entries, ticket]
  const stakes = base.stakes.map((amount, i) => amount + (i === index ? ticket.stake : 0))
  // The original fixture stakes are whole CKB. All arithmetic on the new
  // ticket, including fractions of a CKB, stays in integer shannons.
  const amounts = [...base.entries.map((e) => BigInt(e.stake) * UNIT), stake]
  const fresh = amounts.reduce((a, b) => a + b, 0n)
  const pot = BigInt(base.carry) * UNIT + fresh
  const recipients = entries.flatMap((b, i) => (hit === null || b.choice === hit ? [i] : []))
  const winning = recipients.reduce((n, i) => n + amounts[i], 0n)
  const outcome = hit === null ? 'refund' : winning ? 'prize' : 'carry'
  const rake = outcome === 'prize' ? (pot * 200n) / 10_000n : 0n
  const shares = recipients.map((i) => (hit === null ? amounts[i] : ((pot - rake) * amounts[i]) / winning))
  // 5.2, R-03. Credit one shannon to each earlier winner until the pot balances.
  if (outcome === 'prize') {
    const remainder = pot - rake - shares.reduce((a, b) => a + b, 0n)
    for (let i = 0; i < Number(remainder); i++) shares[i] += 1n
  }
  const payments = recipients.map((i, j) => ({
    owner: entries[i].owner,
    bet: entries[i].outpoint,
    amount: ckb(shares[j]),
    period: base.period,
  }))
  const paid = shares[recipients.indexOf(entries.length - 1)] ?? 0n
  const placed: RoundView = { ...base, outside: [{ ...ticket, state: 'queued' }] }
  const collected: RoundView = {
    ...base,
    now: base.opens + 3610,
    stage: 'collect',
    entries,
    stakes,
    fresh: ckb(fresh),
    checks: base.checks.map(() => false),
  }
  const sealed: RoundView = {
    ...collected,
    now: base.opens + 5500,
    stage: 'seal',
    sealedAt: base.opens + 5500,
  }
  const target: RoundView = {
    ...sealed,
    now: base.opens + 16350,
    stage: 'depth',
    blocks: [block(base.height, hit, 'playground')],
    fee: ckb(rake),
    outcome,
    payments,
  }
  const settled: RoundView = {
    ...target,
    now: base.opens + 19800,
    stage: 'settled',
    depth: 5,
    valid: outcome !== 'refund',
    settlement: sampleHex('playground/settled/' + outpoint),
    entries: entries.map((e) => ({
      ...e,
      state: hit === null ? 'returned' : e.choice === hit ? 'won' : 'lost',
    })),
  }
  const steps = [
    { id: 'placed', view: placed },
    { id: 'collected', view: collected },
    { id: 'sealed', view: sealed },
    { id: 'commitment', view: { ...sealed, stage: 'commit', now: base.opens + 9000 } },
    { id: 'await-target', view: { ...sealed, stage: 'watch', now: base.opens + 15600 } },
    { id: 'target-mined', view: target },
    { id: 'depth-reached', view: { ...target, stage: 'spv', depth: 5, now: base.opens + 19200 } },
    { id: 'settled', view: settled },
  ] as const
  return { index, steps, stake, outpoint, paid, net: paid - stake - FEE }
}
export type PracticeRound = NonNullable<ReturnType<typeof playRound>>
