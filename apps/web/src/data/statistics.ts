import type { Group, RoundView } from './types.ts'

export interface Rank {
  id: string
  index: number
  hits: number
  total: number
  rounds: number
  wins: number
  amount: number
}
const byRate = (a: Rank, b: Rank) =>
  b.hits * Math.max(1, a.total) - a.hits * Math.max(1, b.total) ||
  b.total - a.total ||
  a.id.localeCompare(b.id)
const distinct = (rows: RoundView[]) => [...new Map(rows.map((r) => [r.pool + '/' + r.period, r])).values()]
const valid = (rows: RoundView[]) =>
  distinct(rows).filter((r) => r.stage === 'settled' && r.valid && r.outcome !== 'refund')
export function optionRanks(rows: RoundView[], groups: Group[]) {
  const periods = valid(rows)
  return groups
    .map((g, index) => {
      const eligible = periods.filter((r) => r.groupIds.includes(g.id))
      const hits = eligible.filter((r) => r.groupIds[r.blocks.at(-1)?.hit ?? -1] === g.id).length
      return { id: g.id, index, hits, total: eligible.length, rounds: eligible.length, wins: hits, amount: 0 }
    })
    .sort(byRate)
}
export function playerRanks(rows: RoundView[], players: { lock: string }[], prizes = false) {
  const periods = valid(rows)
  return players
    .map((p, index) => {
      const bets = new Set<string>(),
        wins = new Set<string>()
      let amount = 0,
        rounds = 0,
        hits = 0
      for (const r of periods) {
        const mine = r.entries.filter((b) => players[b.owner].lock === p.lock && !bets.has(b.outpoint))
        if (!mine.length) continue
        rounds++
        for (const bet of mine) {
          if (bets.has(bet.outpoint)) continue
          bets.add(bet.outpoint)
          if (bet.choice === (r.original ?? r.blocks).at(-1)?.hit) {
            hits++
            wins.add(r.pool + '/' + r.period)
          }
          if (r.outcome === 'prize') amount += r.payments.find((o) => o.bet === bet.outpoint)?.amount ?? 0
        }
      }
      return { id: p.lock, index, hits, total: bets.size, rounds, wins: wins.size, amount }
    })
    .sort(prizes ? (a, b) => b.amount - a.amount || byRate(a, b) : byRate)
}
