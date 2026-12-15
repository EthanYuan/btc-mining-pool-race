import { describe, expect, it } from 'vitest'
import { lobby, SCENARIOS } from './scenarios.ts'
import { playRound } from './practice.ts'
import { FEE, UNIT } from './market.ts'

const race = lobby[0]
const stake = 600n * UNIT
describe('5.2, 6.3: Playground round', () => {
  it('R-128: commits to one target independently of the new bet and reveals it only at H', () => {
    const before = structuredClone(lobby)
    const game = playRound(race, 0, stake)!
    const other = playRound(race, 1, stake)!
    const frames = game.steps.map((s) => s.view)
    expect(frames.map((r) => r.stage)).toEqual([
      'betting_open',
      'collect',
      'seal',
      'commit',
      'watch',
      'depth',
      'spv',
      'settled',
    ])
    expect(frames[0].outside[0]).toMatchObject({ state: 'queued', stake: 600, choice: 0 })
    expect(frames[0].fresh).toBe(race.fresh)
    expect(frames[1].entries).toHaveLength(race.entries.length + 1)
    expect(frames[1].fresh).toBe(race.fresh + 600)
    expect(frames[1].sealedAt).toBeUndefined()
    expect(frames[2].sealedAt).toBeGreaterThanOrEqual(race.opens + 5400)
    for (const r of frames.slice(0, 5)) {
      expect(r.blocks).toEqual([])
      expect(r.payments).toEqual([])
      expect(r.outcome).toBe('waiting')
    }
    expect(frames[5].settlement).toBeUndefined()
    expect(frames[6].depth).toBe(5)
    expect(frames[7].blocks).toMatchObject([{ height: race.height, hit: 0 }])
    expect(frames[7].blocks).toEqual(other.steps.at(-1)!.view.blocks)
    expect(frames[7].settlement).toBeTruthy()
    expect(lobby).toEqual(before)
    expect(SCENARIOS).toHaveLength(13)
  })
  it('R-03, R-131: includes the prior pot, charges once and gives the earlier winner the spare shannon', () => {
    const wager = 300n * UNIT + 1n
    const game = playRound(race, 0, wager)!
    const pot = BigInt(race.carry + race.fresh) * UNIT + wager
    const fee = (pot * 200n) / 10000n
    const own = ((pot - fee) * wager) / (BigInt(race.stakes[0]) * UNIT + wager)
    const final = game.steps.at(-1)!.view
    expect(final.fee).toBe(Number(fee) / 1e8)
    expect(game.paid).toBe(own)
    expect(game.net).toBe(own - wager - FEE)
    expect(final.payments.map((p) => p.amount)).toEqual([Number(pot - fee - own) / 1e8, Number(own) / 1e8])
    expect(final.payments[1].bet).toBe(game.outpoint)
  })
  it('R-129: accounts for a lost stake or full current stake refund and the separate transaction fee', () => {
    const loss = playRound(race, 1, stake)!
    expect(loss.paid).toBe(0n)
    expect(loss.net).toBe(-stake - FEE)
    const refund = playRound(lobby[2], 1, stake)!
    expect(refund.steps.at(-1)!.view).toMatchObject({ outcome: 'refund', fee: 0, valid: false })
    expect(refund.paid).toBe(stake)
    expect(refund.net).toBe(-FEE)
    expect(playRound(lobby[1], 1, stake)!.net).toBeGreaterThan(0n)
  })
  it('4.2: rejects closed, full or invalid tickets and cannot play a scripted replay', () => {
    for (const r of [
      lobby[3],
      { ...race, now: race.opens + 3600 },
      { ...race, maxBets: race.entries.length },
      { ...race, checks: [false] },
      SCENARIOS[0].steps[0].view,
    ])
      expect(playRound(r, 0, stake)).toBeNull()
    for (const value of [0n, 299n * UNIT, 9999n * UNIT, 10000n * UNIT])
      expect(playRound(race, 0, value)).toBeNull()
    for (const pick of [-1, 0.5, race.groupIds.length]) expect(playRound(race, pick, stake)).toBeNull()
  })
})
