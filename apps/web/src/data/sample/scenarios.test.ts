import { describe, expect, it } from 'vitest'
import { SCENARIOS, viewsOf, lobby } from './scenarios.ts'
import { optionRanks as rankGroups, playerRanks as rankPlayers, type RoundView } from '../index.ts'
import { createDemoSource } from './index.ts'
import { quote, tick } from './market.ts'
import { canEnter, percentage } from '../../lib/market.ts'

const { groups, history, players, series, account } = createDemoSource().getSnapshot()
const optionRanks = (rows: RoundView[]) => rankGroups(rows, groups)
const playerRanks = (rows: RoundView[]) => rankPlayers(rows, players)

const all = SCENARIOS.flatMap(viewsOf)
const story = (id: string) => viewsOf(SCENARIOS.find((s) => s.id === id)!)
describe('R-128 to R-135 • Testnet4 sample periods', () => {
  it('R-134: active periods are unique per pool, with independent event IDs', () => {
    expect(new Set(lobby.map((r) => r.event)).size).toBe(lobby.length)
    const active = lobby.filter((r) => !['settled', 'planned'].includes(r.stage))
    expect(new Set(active.map((r) => r.pool)).size).toBe(active.length)
    expect(active.filter((r) => r.stage === 'betting_open').length).toBeGreaterThan(1)
  })
  it.each([...all, ...lobby].map((r) => [r.event, r.stage, r] as const))(
    '6.3: #%i %s has consistent evidence',
    (_, __, r) => {
      expect(r.blocks.length).toBeLessThanOrEqual(1)
      r.blocks.forEach((b) => {
        expect(b.height).toBe(r.height)
        expect(b.outputs.reduce((n, o) => n + o.sats, 0)).toBe(b.total)
      })
      if (r.stage !== 'betting_open') expect(canEnter(r, true)).toBe(false)
      if (r.stage === 'watch') expect(r.outcome).toBe('waiting')
      expect(r.stakes.reduce((a, b) => a + b, 0)).toBe(r.fresh)
      expect(r.maxBets).toBeLessThanOrEqual(2000)
      expect(r.entries.length).toBeLessThanOrEqual(r.maxBets)
      expect(r.carry).toBeGreaterThanOrEqual(0)
      if (r.stage === 'settled') {
        const paid = r.payments.reduce((s, p) => s + p.amount, 0)
        const retained = r.outcome === 'prize' ? 0 : r.carry + (r.outcome === 'carry' ? r.fresh : 0)
        expect(paid + r.fee + retained).toBe(r.carry + r.fresh)
        expect(r.payments.every((p) => p.period === r.period)).toBe(true)
        if (r.outcome === 'refund') expect(paid).toBe(r.fresh)
      }
      expect(r.entries.reduce((sum, b) => sum + b.stake, 0)).toBe(r.fresh)
      expect(r.entries.every((b) => b.stake >= 300)).toBe(true)
    },
  )
  it('R-128: only the target block decides, later blocks only add depth', () => {
    const views = story('normal')
    expect(views.find((r) => r.stage === 'watch')!.blocks).toHaveLength(0)
    const paid = views.at(-1)!
    expect(paid.blocks.map((b) => b.hit)).toEqual([0])
    expect(paid.payments.map((p) => p.amount)).toEqual([882, 1764])
  })
  it('R-129: a single miss refunds current stakes and keeps the prize', () => {
    const end = story('no-result').at(-1)!
    expect(end.blocks.map((b) => b.hit)).toEqual([null])
    expect(end.outcome).toBe('refund')
    expect(end.carry).toBe(900)
    expect(end.payments.map((p) => p.amount)).toEqual([300, 600, 900])
    expect(story('empty').at(-1)!.payments).toEqual([])
  })
  it('R-131: only included stakes enter the pot when the operator goes offline', () => {
    const r = story('normal').at(-1)!
    expect(r.payments.reduce((s, p) => s + p.amount, 0)).toBe(2646)
    expect(r.fee).toBe(54)
    const missed = story('operator-offline').at(-1)!
    expect(missed.entries).toHaveLength(2)
    expect(missed.fee).toBe(36)
    expect(missed.payments.map((p) => p.amount)).toEqual([588, 1176])
    expect(missed.outside).toMatchObject([{ state: 'returned', stake: 900 }])
    expect(story('operator-offline').find((r) => r.stage === 'seal')!.outside[0].state).toBe('returnable')
  })
  it('R-132: awards keep accumulating with a fresh roster every period', () => {
    for (const id of ['carry', 'long-carry']) {
      const end = story(id).at(-1)!
      expect(end.outcome).toBe('carry')
      expect(end.carry).toBe(id === 'carry' ? 900 : 90000)
      expect(end.entries).toHaveLength(3)
      expect(end.payments).toEqual([])
      expect(end.fee).toBe(0)
    }
  })
  it('R-132: the previous event supplies an amount without moving bets into the new period', () => {
    const current = lobby.find((r) => r.event === 1048)!
    const previous = lobby.find((r) => r.event === current.previousEvent)!
    expect(previous.pool).toBe(current.pool)
    expect(previous.period + 1).toBe(current.period)
    expect(previous.outcome).toBe('carry')
    expect(current.carry).toBe(39600)
    expect(current.carry).toBe(previous.fresh + previous.carry)
    expect(current.entries).toHaveLength(8)
    expect(current.entries.some((b) => previous.entries.some((x) => x.outpoint === b.outpoint))).toBe(false)
  })
  it('R-135: Bitcoin reorg keeps confirmed CKB payments intact', () => {
    const views = story('reorg')
    expect(views.at(-1)!.blocks).not.toEqual(views.at(-2)!.blocks)
    expect(views.at(-1)!.payments).toEqual(views.at(-2)!.payments)
    expect(views.at(-1)!.original).toEqual(views.at(-2)!.blocks)
  })
  it('6.4: excludes refunds, deduplicates shared blocks and keeps no hits in the denominator', () => {
    expect(new Set(groups.map((g) => g.id)).size).toBe(groups.length)
    expect(series(144).length).toBe(144)
    expect(new Set(series(144).map((b) => b.height)).size).toBe(144)
    expect(series(144).some((b) => b.hit === null)).toBe(true)
    const ranked = optionRanks(history)
    expect(ranked.reduce((sum, g) => sum + g.hits, 0)).toBe(history.filter((r) => r.valid).length)
    expect(optionRanks([...history, ...history])).toEqual(ranked)
    expect(playerRanks([...history, ...history])).toEqual(playerRanks(history))
    expect(account!.bets.length).toBeGreaterThan(1)
    expect(percentage(1, 0)).toBe('—')
  })
  it('4.2: stops previews at cutoff and never opens a scheduled successor on a timer', () => {
    const open = lobby[0]
    expect(canEnter(tick(open, open.opens + 3599), true)).toBe(true)
    expect(canEnter(tick(open, open.opens + 3600), true)).toBe(false)
    const plan = lobby.find((r) => r.stage === 'planned')!
    expect(tick(plan, plan.opens + 3600).stage).toBe('planned')
  })
  it('6.4: excludes a withdrawn period, counts multiple bets but one period, and sorts ties', () => {
    const played = history.find((x) => x.valid && x.outcome === 'prize')!
    const b = played.entries[0]
    const dual = { ...played, entries: [b, { ...b, outpoint: 'synthetic:1', choice: (b.choice + 1) % 8 }] }
    expect(playerRanks([dual])[0]).toMatchObject({ total: 2, hits: 1, rounds: 1, wins: 1 })
    expect(optionRanks([played, { ...played, valid: false }]).every((x) => x.total === 0)).toBe(true)
    expect(playerRanks([played, { ...played, valid: false }]).every((x) => x.total === 0)).toBe(true)
  })
  it('6.3: distinguishes the final collection window, an empty roster and returned stakes', () => {
    for (const r of all.filter((x) => x.review !== 'clear')) {
      expect(r.outcome).toBe('waiting')
      expect(r.payments).toEqual([])
    }
    const empty = story('empty')
    expect(empty.every((r) => r.sealedAt === undefined)).toBe(true)
    expect(empty.find((r) => r.now - r.opens === 5500)!.outside).toHaveLength(3)
    expect(empty.at(-1)!.outside.every((b) => b.state === 'returned')).toBe(true)
    const audit = story('normal').find((r) => r.now - r.opens === 4520)!
    expect(audit.stage).toBe('collect')
    expect(audit.entries).toHaveLength(3)
    expect(audit.sealedAt).toBeUndefined()
    const full = story('displaced').find((r) => r.stage === 'collect')!
    expect(full.maxBets).toBe(2)
    expect(full.entries).toHaveLength(full.maxBets)
    expect(story('displaced').find((r) => r.stage === 'seal')!.outside[0].state).toBe('returned')
  })
  it('6.4: group history follows script IDs across renamed or reordered options', () => {
    const played = history.find((r) => r.valid && r.outcome === 'prize')!
    const winner = played.blocks.at(-1)!.hit!
    const ids = [...played.groupIds]
    const alternate = (winner + 1) % ids.length
    ;[ids[winner], ids[alternate]] = [ids[alternate], ids[winner]]
    const ranks = optionRanks([{ ...played, groupIds: ids }])
    expect(ranks[0].id).toBe(groups[alternate].id)
    ids[winner] = 'new-script-set'
    expect(optionRanks([{ ...played, groupIds: ids }]).find((x) => x.index === alternate)?.total).toBe(0)
  })
  it('6.4: a duplicate outpoint is counted only once even within one snapshot', () => {
    const played = history.find((r) => r.valid && r.outcome === 'prize')!
    const once = playerRanks([played])
    expect(playerRanks([{ ...played, entries: [...played.entries, ...played.entries] }])).toEqual(once)
  })
  it('6.3: reorg replay updates the provisional winner, not the payment reference', () => {
    const after = story('reorg').at(-1)!
    expect(after.original?.at(-1)?.hit).toBe(0)
    expect(after.blocks.at(-1)?.hit).toBe(1)
    expect(after.payments.map((p) => p.amount)).toEqual([882, 1764])
  })
  it('R-136: exact shannon units, no dust, network fee separate, no preview when stale', () => {
    expect(quote('299.99999999').issue).toBe('minimum')
    expect(quote('300').issue).toBeNull()
    expect(quote('300.00000001').stake).toBe(30000000001n)
    for (const v of ['300.000000001', '3e3', '-300', '', '500,000']) expect(quote(v).issue).toBe('invalid')
    expect(quote('10000').issue).toBe('balance')
    expect(quote('9999').issue).toBe('dust')
    expect(quote('9999.999').change).toBe(0n)
    expect(canEnter(lobby[0], false)).toBe(false)
    expect(canEnter({ ...lobby[0], checks: [false, ...lobby[0].checks.slice(1)] }, true)).toBe(false)
  })
})
