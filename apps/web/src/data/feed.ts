import { MAX_RUNNERS } from '../lib/runners.ts'
import { readTrail } from '../lib/form.ts'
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

function eventNumber(value: unknown) {
  const event = number(value)
  check(event > 0)
  return event
}
function plan(value: unknown) {
  const v = record(value)
  const period = decimal(v.period), height = number(v.height), opens = seconds(v.opens)
  check(period !== '0' && height > 0 && height <= 0xffffffff && opens > 0)
  return { event: eventNumber(v.event), pool: hash(v.pool), period, height, opens }
}
export type Plan = ReturnType<typeof plan>

function summary(value: unknown) {
  const r = record(value),
    terms = record(r.terms)
  const groups = list(r.groups).map((item) => {
    const group = record(item)
    const scripts = list(group.members).map((m) => text(record(m).script))
    check(scripts.length > 0 && scripts.every((s) => /^0x([0-9a-f]{2})+$/.test(s)))
    return { name: text(group.name), scripts }
  })
  const scripts = groups.flatMap(g => g.scripts)
  check(new Set(scripts).size === scripts.length)
  check(terms.poolCount === undefined || terms.poolCount === groups.length)
  const stakes = list(r.stakes).map(amount)
  const fresh = amount(r.fresh)
  check(
    groups.length >= 2 && groups.length <= MAX_RUNNERS && groups.length === stakes.length && stakes.reduce((sum, n) => sum + n, 0n) === fresh,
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
    event: r.event === undefined ? undefined : eventNumber(r.event),
    period,
    phase,
    outcome,
    // Only a proof-based settlement has a decoded coinbase. A timeout
    // refund with no choice cannot by itself establish a missed match.
    ...(outcome === 'refund' && r.settledChoice === null && typeof r.settledCoinbase === 'string' &&
      /^0x(?:[a-f0-9]{2})+$/.test(r.settledCoinbase) ? { noMatch: true } : {}),
    height: number(r.height),
    roundRef: point(r.roundRef),
    ...(r.observerIdentity ? { observer: { operator: hash(record(r.observerIdentity).operator), genesis: hash(record(r.observerIdentity).genesis) } } : {}),
    openingRef: r.openingRef === undefined ? undefined : point(r.openingRef),
    mappingHash: typeof r.mappingHash === 'string' && isHash(r.mappingHash) ? r.mappingHash : undefined,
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
      leadBlocks: terms.leadBlocks == null ? undefined : number(terms.leadBlocks),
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
// A height-only snapshot is still valid. Never depend on optional scenery data for a bet.
function blockArt(block: Record<string, unknown> | null) {
  if (!block || typeof block.hash !== 'string' || !/^[a-f0-9]{64}$/.test(block.hash)
    || !Array.isArray(block.outputs) || typeof block.total !== 'string' || !/^\d{1,16}$/.test(block.total)
    || !Number.isSafeInteger(Number(block.total))) return
  return { hash: block.hash, total: Number(block.total), outputs: block.outputs.length }
}
export function readSnapshot(value: unknown) {
  const v = record(value)
  check(v.readOnly === true && v.account === null)
  const status = oneOf(v.status, 'ready', 'unconfigured', 'stale')
  const median = record(v.ckb).medianMs
  const ckb = { ...anchor(v.ckb), ...(median == null ? {} : { medianMs: number(median) }) }
  const btc = record(v.bitcoin)
  const block = btc.block === null ? null : record(btc.block)
  const bitcoin = {
    art: blockArt(block),
    trail: btc.status === 'ready' ? readTrail(block,btc.recent) : [],
    status: oneOf(btc.status, 'ready', 'stale', 'unavailable'),
    height: block === null ? null : number(block.height),
    checkedAt: seconds(btc.checkedAt),
  }
  check((bitcoin.status === 'unavailable') === (bitcoin.height === null))
  const lobby = v.lobby === null ? null : list(v.lobby).map(summary)
  const rounds = v.rounds === null ? null : page(v.rounds, summary)
  const pools = v.deployment === null ? [] : list(record(v.deployment).pools).map(hash)
  const plans = v.plans === undefined ? [] : list(v.plans).map(plan)
  const reserved = new Map<string, number | undefined>()
  const numbers = new Map<number, string>()
  for (const item of [...(lobby ?? []), ...(rounds?.items ?? []), ...plans]) {
    const key = roundId(item)
    check(pools.includes(item.pool))
    if ('opens' in item) check(!reserved.has(key))
    if (reserved.has(key)) check(reserved.get(key) === item.event)
    if (item.event !== undefined) {
      check(!numbers.has(item.event) || numbers.get(item.event) === key)
      numbers.set(item.event, key)
    }
    reserved.set(key, item.event)
  }
  if (v.deployment === null) check(status !== 'ready' && lobby === null && rounds === null)
  else {
    check(
      status !== 'unconfigured' &&
        lobby &&
        rounds &&
        rounds.at.hash === ckb.hash &&
        rounds.at.height === ckb.height,
    )
    check(new Set(pools).size === pools.length)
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
    pools,
    plans,
    lobby,
    rounds,
  }
}
export type Snapshot = ReturnType<typeof readSnapshot>
// These optional public reads never authorize a wallet action.
function statistics(value: unknown, data: Snapshot) {
  const { v, status } = reply(value)
  check(status === 'ready' && data.status === 'ready' && v.network === data.network && v.genesis === data.genesis)
  return v
}
export function readTrends(value: unknown, data: Snapshot) {
  const btc = record(statistics(value, data).bitcoin)
  const head = record(btc.block)
  check(btc.status === 'ready' && data.bitcoin.status === 'ready' &&
    head.hash === data.bitcoin.trail[0]?.hash && head.height === data.bitcoin.height)
  return readTrail(head, btc.recent)
}
export function readRankings(value: unknown, data: Snapshot, days: number) {
  const v = statistics(value, data)
  const at = anchor(v.at)
  check(v.days === days && at.height >= data.ckb.height &&
    (at.height !== data.ckb.height || at.hash === data.ckb.hash))
  const periods = number(v.periods)
  function score(row: unknown) {
    const s = record(row)
    const hits = number(s.hits), total = number(s.total)
    check(total > 0 && hits <= total)
    return { id: hash(s.id), hits, total }
  }
  const groups = list(v.groups).map(row => {
    const base = score(row)
    check(base.total <= periods)
    const scripts = list(record(row).scripts).map(text)
    check(scripts.length && scripts.every(s => /^0x([0-9a-f]{2})+$/.test(s)))
    return { ...base, name: text(record(row).name), scripts }
  })
  const players = list(v.players).map(row => {
    const base = score(row)
    const s = record(row)
    const rounds = number(s.rounds), wins = number(s.wins)
    check(rounds > 0 && rounds <= periods && rounds <= base.total && wins <= rounds && wins <= base.hits)
    const paid = text(s.paid)
    check(/^(0|[1-9]\d{0,38})$/.test(paid))
    return { ...base, rounds, wins, paid: BigInt(paid) }
  })
  for (const rows of [groups,players]) check(new Set(rows.map(x=>x.id)).size === rows.length)
  check(groups.reduce((sum,g)=>sum+g.hits,0) === periods)
  return { at, periods, groups, players }
}
export type BetScope = (RoundKey & { groups?: RoundSummary['groups'] }) | { lockHash: string }
export function readBets(value: unknown, scope: BetScope) {
  const { v, status } = reply(value)
  const bets = page(v, (item) => {
    const b = record(item)
    const pool = hash(b.pool),
      period = decimal(b.period),
      lockHash = hash(b.lockHash)
    check('lockHash' in scope ? lockHash === scope.lockHash : pool === scope.pool && period === scope.period)
    const choice = number(b.choice)
    check(choice < ('lockHash' in scope ? MAX_RUNNERS : scope.groups?.length ?? MAX_RUNNERS))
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
      choice,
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
