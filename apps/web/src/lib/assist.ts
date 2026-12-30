import v4 from '../../../../deployments/testnet3-v4/testnet3.json'
import type { SourceConfig } from '../data/networks.ts'
import type { RoundSummary, Snapshot } from '../data/feed.ts'

export type Kind = 'seal' | 'commit' | 'settle' | 'request' | 'refund'
export type Situation = {
  phase: RoundSummary['phase']
  count: number
  median: number
  seal: number
  request: number
  refund: number | null
  tip: number | null
  last: number
  depth: number
  confirmedAt?: number
  proofAt?: number
  commitment?: 'absent' | 'confirmed' | 'pending'
}
export function actions(s: Situation) {
  const available: { kind: Kind; highlight: boolean }[] = []
  if (!s.count) return available
  if (s.phase === 'open' && s.median >= s.seal)
    available.push({ kind: 'seal', highlight: s.median >= s.seal + 300 })
  if (s.phase === 'sealed' || s.phase === 'refundPending') {
    const proven = s.tip !== null && s.tip >= s.depth && s.proofAt !== undefined
    if (proven) available.push({ kind: 'settle', highlight: s.median >= s.proofAt! + 600 })
    if (s.phase === 'sealed') {
      if (s.median >= s.request && !proven)
        available.push({ kind: 'request', highlight: s.median >= s.request + 300 })
      else if (
        s.median < s.request &&
        s.confirmedAt !== undefined &&
        s.commitment === 'absent' &&
        s.tip !== null &&
        s.tip < s.last
      )
        available.push({ kind: 'commit', highlight: s.last - s.tip <= 3 || s.median >= s.confirmedAt + 300 })
    }
    if (s.phase === 'refundPending' && s.refund !== null && s.median >= s.refund)
      available.push({ kind: 'refund', highlight: s.median >= s.refund + 300 })
  }
  return available
}

type Identity = { pool: string; period: string; terms: string; phase: number; count: number }
export function checkRound(expected: Identity, actual: Identity) {
  if (
    expected.pool !== actual.pool ||
    expected.period !== actual.period ||
    expected.terms !== actual.terms ||
    expected.phase !== actual.phase ||
    expected.count !== actual.count
  )
    throw Error('Round changed')
}
export function checkFunding(fee: bigint, budget: bigint, debit: bigint, own: boolean) {
  if (!own || fee <= 0n || fee > budget || fee > 1000000n || debit !== fee) throw Error('Unexpected wallet debit')
}
export function situation(r: RoundSummary, median: number, tip: number | null): Situation {
  return {
    phase: r.phase,
    count: r.count,
    median,
    tip,
    seal: r.terms.sealDeadline,
    request: r.terms.resultDeadline,
    refund: r.requestAt === null ? null : r.requestAt + r.terms.refundWait,
    last: r.height - (r.terms.leadBlocks ?? r.height),
    depth: r.height + r.terms.resultDepth,
  }
}

export function isPublicRace(source: SourceConfig | undefined, data: Snapshot) {
  return (
    source?.key === 'testnet3' &&
    data.network === v4.network &&
    data.genesis === v4.ckbGenesis &&
    (source.manifest.deployment as { codeHash: string } | null)?.codeHash === v4.deployment.codeHash
  )
}

export function refundStage(at: number | null, wait: number, medianMs?: number) {
  if (at === null || medianMs === undefined) return 'pending'
  return medianMs >= (at + wait) * 1000 ? 'refundDue' : 'refundWaiting'
}
