import type { RoundView } from '../types.ts'

export const UNIT = 100_000_000n
export const BALANCE = 10000n * UNIT
export const FEE = 100000n
export const MINIMUM = 300n * UNIT
// The sample wallet spends one 10,000 CKB input and uses a standard 61 CKB change cell.
export function stakeIssue(stake: bigint) {
  const change = BALANCE - stake - FEE
  if (stake < MINIMUM) return 'minimum'
  if (change < 0n) return 'balance'
  if (change > 0n && change < 61n * UNIT) return 'dust'
  return null
}

export function quote(raw: string) {
  const valid = /^\d{1,10}(?:\.\d{1,8})?$/.test(raw)
  const [whole, part = ''] = valid ? raw.split('.') : ['0']
  const stake = BigInt(whole) * UNIT + BigInt(part.padEnd(8, '0'))
  const change = BALANCE - stake - FEE
  const issue = valid ? stakeIssue(stake) : 'invalid'
  return { stake, change, issue } as const
}

// The sample clock can close an open window. It cannot confirm a planned round.
export function tick(r: RoundView, now: number): RoundView {
  if (r.stage !== 'betting_open') return r
  if (now < r.opens + 3600) return { ...r, now }
  return { ...r, now, stage: 'collect', checks: r.checks.map(() => false) }
}
