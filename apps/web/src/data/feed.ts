import type { BetState } from './types.ts'

// Decode only the fields used by the read-only player. A bad reply must never
// replace the last usable snapshot or turn a missing payment into a zero.
function check(condition: unknown): asserts condition {
  if (!condition) throw new Error('Invalid Race feed')
}
function record(value: unknown) {
  check(value && typeof value === 'object' && !Array.isArray(value))
  return value as Record<string, unknown>
}
function list(value: unknown) {
  check(Array.isArray(value))
  return value as unknown[]
}
function text(value: unknown) {
  check(typeof value === 'string')
  return value
}
function oneOf<const T extends string>(value: unknown, ...allowed: T[]) {
  check(allowed.some((item) => item === value))
  return value as T
}
function number(value: unknown) {
  check(typeof value === 'number' && Number.isSafeInteger(value) && value >= 0)
  return value
}
function seconds(value: unknown) {
  const n = number(value)
  check(n <= 8640000000000)
  return n
}
function flag(value: unknown) {
  check(typeof value === 'boolean')
  return value
}
function decimal(value: unknown) {
  const s = text(value)
  check(/^(0|[1-9]\d{0,19})$/.test(s) && BigInt(s) <= 0xffffffffffffffffn)
  return s
}
const amount = (value: unknown) => BigInt(decimal(value))
export const isHash = (value: string) => /^0x[0-9a-f]{64}$/.test(value)
function hash(value: unknown) {
  const s = text(value)
  check(isHash(s))
  return s
}
function point(value: unknown) {
  const s = text(value)
  check(/^0x[0-9a-f]{64}:(0|[1-9]\d*)$/.test(s))
  return s
}
function anchor(value: unknown) {
  const a = record(value)
  return { height: number(a.height), hash: hash(a.hash), timeMs: number(a.timeMs) }
}
export type RoundKey = { pool: string; period: string }
export const roundId = (r: RoundKey) => r.pool + ':' + r.period
export const roundQuery = (r: RoundKey) => 'pool=' + r.pool + '&period=' + r.period

function summary(value: unknown) {
  const r = record(value),
    terms = record(r.terms)
  const groups = list(r.groups).map((item) => {
    const group = record(item)
    const scripts = list(group.members).map((m) => text(record(m).script))
    check(scripts.length > 0 && scripts.every((s) => /^0x([0-9a-f]{2})+$/.test(s)))
    return { name: text(group.name), scripts }
  })
  const stakes = list(r.stakes).map(amount)
  const fresh = amount(r.fresh)
  check(
    groups.length > 0 && groups.length === stakes.length && stakes.reduce((sum, n) => sum + n, 0n) === fresh,
  )
  const phase = oneOf(r.phase, 'open', 'sealed', 'refundPending', 'ready', 'closed')
  const outcome = oneOf(r.outcome, 'waiting', 'prize', 'refund', 'carry', 'cancelled')
  check((phase === 'ready' || phase === 'closed') === (outcome !== 'waiting'))
  const completed = outcome !== 'waiting' && outcome !== 'cancelled'
  if (phase === 'sealed' || phase === 'refundPending') check(r.sealedAt != null)
  if (phase === 'refundPending') check(r.requestAt != null)
  const period = decimal(r.period)
  check(period !== '0')
  return {
    pool: hash(r.pool),
    period,
    phase,
    outcome,
    height: number(r.height),
    roundRef: point(r.roundRef),
    openingRef: r.openingRef === undefined ? undefined : point(r.openingRef),
    mappingBytes: r.mappingBytes === undefined ? undefined : text(r.mappingBytes),
    termsHash: r.termsHash === undefined ? undefined : hash(r.termsHash),
    count: number(r.count),
    groups,
    stakes,
    fresh,
    carry: amount(r.carry),
    remainingCarry: amount(r.remainingCarry),
    sealedAt: r.sealedAt == null ? null : seconds(r.sealedAt),
    requestAt: r.requestAt == null ? null : seconds(r.requestAt),
    openingConfirmed: flag(r.openingConfirmed),
    openingConfirmations: number(r.openingConfirmations),
    settlement: completed ? hash(r.settlement) : null,
    fee: completed ? amount(r.fee) : null,
    terms: {
      maxBets: number(terms.maxBets),
      minStake: amount(terms.minStake),
      betDeadline: seconds(terms.betDeadline),
      sealDeadline: seconds(terms.sealDeadline),
      resultDeadline: seconds(terms.resultDeadline),
      refundWait: seconds(terms.refundWait),
      rakeBps: number(terms.rakeBps),
      resultDepth: number(terms.resultDepth),
      currentSpv: flag(terms.currentSpv),
    },
  }
}
export type RoundSummary = ReturnType<typeof summary>
function page<T>(value: unknown, decode: (v: unknown) => T) {
  const p = record(value)
  return {
    at: anchor(p.at),
    items: list(p.items).map(decode),
    nextCursor: p.nextCursor === null ? null : text(p.nextCursor),
  }
}
function reply(value: unknown) {
  const v = record(value)
  check(v.readOnly === true)
  return { v, status: oneOf(v.status, 'ready', 'stale') }
}
export function readRounds(value: unknown) {
  const { v, status } = reply(value)
  return { ...page(v, summary), status }
}
export function readSnapshot(value: unknown) {
  const v = record(value)
  check(v.readOnly === true && v.account === null)
  const status = oneOf(v.status, 'ready', 'unconfigured', 'stale')
  const ckb = anchor(v.ckb)
  const btc = record(v.bitcoin)
  const bitcoin = {
    status: oneOf(btc.status, 'ready', 'stale', 'unavailable'),
    height: btc.block === null ? null : number(record(btc.block).height),
    checkedAt: seconds(btc.checkedAt),
  }
  check((bitcoin.status === 'unavailable') === (bitcoin.height === null))
  const lobby = v.lobby === null ? null : list(v.lobby).map(summary)
  const rounds = v.rounds === null ? null : page(v.rounds, summary)
  if (v.deployment === null) check(status !== 'ready' && lobby === null && rounds === null)
  else {
    check(
      status !== 'unconfigured' &&
        lobby &&
        rounds &&
        rounds.at.hash === ckb.hash &&
        rounds.at.height === ckb.height,
    )
    const pools = list(record(v.deployment).pools).map(hash)
    check([...lobby, ...rounds.items].every((r) => pools.includes(r.pool)))
  }
  return {
    status,
    network: text(v.network),
    genesis: hash(v.genesis),
    ckb,
    bitcoin,
    checkedAt: seconds(v.checkedAt),
    now: seconds(v.now),
    confirmations: number(v.confirmations),
    lobby,
    rounds,
  }
}
export type Snapshot = ReturnType<typeof readSnapshot>
export type BetScope = RoundKey | { lockHash: string }
export function readBets(value: unknown, scope: BetScope) {
  const { v, status } = reply(value)
  const bets = page(v, (item) => {
    const b = record(item)
    const pool = hash(b.pool),
      period = decimal(b.period),
      lockHash = hash(b.lockHash)
    check('lockHash' in scope ? lockHash === scope.lockHash : pool === scope.pool && period === scope.period)
    const state: BetState = oneOf(
      b.state,
      'locked',
      'queued',
      'excluded',
      'included',
      'displaced',
      'returnable',
      'returned',
      'won',
      'lost',
      'rolled',
    )
    const paid = b.paid === null ? null : amount(b.paid)
    const transaction = b.transaction === null ? null : hash(b.transaction)
    const outputIndex = b.outputIndex === null ? null : number(b.outputIndex)
    check((paid !== null) === ['returned', 'won', 'displaced'].includes(state))
    check(paid === null ? outputIndex === null : transaction !== null && outputIndex !== null)
    return {
      pool,
      period,
      lockHash,
      state,
      paid,
      transaction,
      outputIndex,
      stake: amount(b.stake),
      choice: number(b.choice),
      outpoint: point(b.outpoint),
      refundAfter: seconds(b.refundAfter),
    }
  })
  return { ...bets, status }
}
export function readRoster(value: unknown, r: RoundSummary) {
  const { v, status } = reply(value)
  const detail = record(v.round)
  check(
    status === 'ready' &&
      detail.pool === r.pool &&
      detail.period === r.period &&
      detail.roundRef === r.roundRef,
  )
  const roster = list(detail.roster).map(point)
  check(roster.length === r.count)
  return roster
}
export function readTarget(value: unknown, r: RoundSummary) {
  const { v, status } = reply(value)
  check(status === 'ready' && v.height === r.height)
  if (v.target === null) return null
  const t = record(v.target)
  check(t.height === r.height && t.provisional === true && t.proofStatus === 'unverified')
  const groupSats = list(t.groupSats).map(amount),
    hit = t.hit === null ? null : number(t.hit)
  check(groupSats.length === r.groups.length && (hit === null || hit < groupSats.length))
  const block = text(t.hash)
  check(/^[a-f0-9]{64}$/.test(block))
  return { hit, hash: block, groupSats, total: amount(t.total), depth: number(v.depth) }
}
