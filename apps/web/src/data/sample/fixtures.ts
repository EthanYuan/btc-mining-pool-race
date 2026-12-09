// These are prearranged examples, never chain data. No proof verification or prize calculation here.
import type { Block, Entry, RoundView, Stage } from '../types.ts'
import { groups } from './mapping.ts'

export const NOW = Date.UTC(2026, 11, 7, 12, 0) / 1000
export const TIP = 1284920
export function sampleHex(label: string) {
  let h = 0x811c9dc5
  for (const ch of label) h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193) >>> 0
  return (
    '0x' +
    Array.from({ length: 8 }, (_, i) => {
      h = Math.imul(h ^ i, 0x01000193) >>> 0
      return h.toString(16).padStart(8, '0')
    }).join('')
  )
}
export const players = [
  'Aster',
  'Nori',
  'Rio',
  'Atlas',
  'Echo',
  'Blaze',
  'Mira',
  'Polar',
  'Jade',
  'Solar',
  'Vega',
  'Lyra',
].map((name, i) => ({ name, lock: sampleHex('Testnet4/lock/' + i) }))
export function block(height: number, hit: number | null, branch = ''): Block {
  const total = 320000000
  const recipients = hit === null ? [null] : groups[hit].members.map(() => hit)
  const outputs = recipients.map((group, i) => ({
    group,
    script: group === null ? '0x0014' + sampleHex('unlisted').slice(2, 42) : groups[group].members[i].script,
    sats: total / recipients.length,
  }))
  outputs.push({
    group: null,
    script: '0x6a24aa21a9ed' + sampleHex('commitment/' + height + branch).slice(2),
    sats: 0,
  })
  return {
    height,
    hit,
    total,
    outputs,
    hash: sampleHex('block/' + height + branch),
    tx: sampleHex('coinbase/' + height + branch),
    shares: groups.map((_, i) => (i === hit ? total : 0)),
  }
}
export function entry(event: number, i: number, choice: number, stake: number, owner: number): Entry {
  return { owner, stake, choice, outpoint: sampleHex('bet/' + event + '/' + i) + ':0', state: 'included' }
}
export function roster(event: number, stakes: number[]) {
  return stakes.flatMap((amount, choice) =>
    amount ? [entry(event, choice, choice, amount, (event + choice) % players.length)] : [],
  )
}
export function round(
  event: number,
  pool: string,
  period: number,
  height: number,
  stage: Stage,
  entries: Entry[],
  overrides: Partial<RoundView> = {},
): RoundView {
  const stakes = groups.map((_, i) => entries.filter((b) => b.choice === i).reduce((s, b) => s + b.stake, 0))
  const opens = overrides.opens ?? NOW - 2220
  const planned = stage === 'planned'
  const settled = stage === 'settled'
  const sealed = !['planned', 'betting_open', 'collect'].includes(stage)
  return {
    event,
    pool,
    period,
    height,
    stage,
    maxBets: 2000,
    entries,
    opens,
    now: NOW,
    groupIds: groups.map((g) => g.id),
    fresh: stakes.reduce((a, b) => a + b, 0),
    stakes,
    carry: 0,
    outside: [],
    fee: 0,
    outcome: 'waiting',
    review: 'clear',
    blocks: [],
    payments: [],
    checks: Array<boolean>(9).fill(stage === 'betting_open'),
    depth: settled ? 5 : 0,
    valid: false,
    roundRef: planned ? '' : sampleHex('round/' + event + '/' + stage) + ':0',
    sealedAt: sealed ? opens + 5472 : undefined,
    settlement: settled ? sampleHex('ckb/' + event) : undefined,
    ...overrides,
  }
}

// Each height appears once, even when events share a target.
const hits =
  '001223010410215031016001024130201703210002514032012603041125004201532004310201713240102103503204100212042011453602010220414302010125061220002341'
const chain = Array.from({ length: 144 }, (_, i) => block(TIP - 143 + i, Number(hits[i])))
const setHit = (height: number, hit: number | null) => {
  chain[height - TIP + 143] = block(height, hit)
}
for (const d of [0, 1, 22, 27]) setHit(TIP - d, null)
setHit(TIP - 5, 1)
setHit(TIP - 38, 6)
export const series = (count: number) => chain.slice(-count)
export const observed = (h: number) => chain[h - TIP + 143]
