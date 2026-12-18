import { readBets, roundQuery, type RoundSummary } from '../data/feed.ts'
import type { TestnetSource } from '../data/testnet.ts'

type Result = Pick<RoundSummary,'outcome'|'settlement'|'fresh'|'carry'|'remainingCarry'|'fee'|'stakes'|'count'>
type Ticket = Pick<ReturnType<typeof readBets>['items'][number], 'state'|'stake'|'choice'|'paid'|'transaction'|'outputIndex'|'outpoint'>
export type Finish = { winner:number; paid:bigint; tickets:number }

// Only settled roster entries are eligible. An earlier displacement or a
// separate refund of an uncollected bet must not be counted in the prize.
export function paidFinish(r:Result, items:Ticket[]): Finish | undefined {
  if (r.outcome !== 'prize' || !r.settlement || r.fee == null) return
  const roster = items.filter(b=>b.state==='won'||b.state==='lost')
  if (roster.length!==r.count || new Set(roster.map(b=>b.outpoint)).size!==r.count) return
  const totals = r.stakes.map(()=>0n)
  const outputs = new Set<number>()
  let winner: number | undefined
  let paid = 0n
  for (const bet of roster) {
    if (bet.transaction!==r.settlement || totals[bet.choice]===undefined) return
    totals[bet.choice]+=bet.stake
    if (bet.state==='lost') continue
    if (bet.paid===null || bet.paid<=0n || bet.outputIndex===null || outputs.has(bet.outputIndex)) return
    if (winner!==undefined && winner!==bet.choice) return
    winner=bet.choice
    paid+=bet.paid
    outputs.add(bet.outputIndex)
  }
  if (winner===undefined || paid+r.fee+r.remainingCarry!==r.fresh+r.carry) return
  if (totals.some((v,i)=>v!==r.stakes[i]) || roster.some(b=>b.state==='lost'&&b.choice===winner)) return
  return { winner,paid,tickets:outputs.size }
}

// Filter the selected period locally. This neither queries an address nor depends
// on which page of the ticket board the player happens to be reading.
type Row = ReturnType<typeof readBets>['items'][number]
export function ownRunners(rows: Row[], lock?: string) {
  if (!lock) return []
  return [...new Set(rows.filter(r => r.lockHash === lock &&
    ['included','won','lost','rolled'].includes(r.state)).map(r => r.choice))]
}

export async function loadTickets(r:RoundSummary,source:TestnetSource,signal:AbortSignal) {
  const rows: Row[]=[]
  const cursors=new Set<string>()
  let cursor:string|null=null
  let anchor:string|undefined
  do {
    const reply=await source.page('bets?'+roundQuery(r)+'&limit=100',cursor,signal)
    const page=readBets(reply.value,r)
    if (reply.restarted || page.status!=='ready' || (anchor && page.at.hash!==anchor)) throw Error('Snapshot changed')
    anchor=page.at.hash
    rows.push(...page.items)
    cursor=page.nextCursor
    if (cursor) {
      if (cursors.has(cursor)) throw Error('Repeated cursor')
      cursors.add(cursor)
    }
  } while (cursor)
  return rows
}
