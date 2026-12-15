import { sampleIdentity } from './observer.ts'
import type { StepActor, StepChain } from '../source.ts'
import type { Block, Entry, RoundView, Stage } from '../types.ts'
import { block, entry, NOW, TIP, observed, roster, round } from './fixtures.ts'

const prior = roster(1041, [14400, 10800, 6300, 3900, 2700, 1500, 0, 0])
const historyA = prior.reduce((s, b) => s + b.stake, 0)
const a = round(
  1048,
  'A',
  8,
  TIP + 23,
  'betting_open',
  roster(1048, [27600, 19800, 14700, 9600, 7200, 5100, 3000, 1800]),
  {
    carry: historyA,
    previousEvent: 1041,
    opens: NOW - 2194,
  },
)
const b = round(
  1049,
  'B',
  4,
  TIP + 26,
  'betting_open',
  roster(1049, [7200, 12300, 3600, 3000, 2100, 3900, 1500, 900]),
  { opens: NOW - 1530 },
)
const c = round(
  1050,
  'C',
  1,
  TIP + 30,
  'betting_open',
  roster(1050, [3600, 2400, 6300, 2100, 900, 1800, 1200, 300]),
  { opens: NOW - 611 },
)
const d = round(
  1047,
  'D',
  3,
  TIP + 1,
  'watch',
  roster(1047, [9600, 15600, 4200, 3600, 1500, 1200, 900, 600]),
  {
    opens: NOW - 15840,
    blocks: [],
  },
)
const e = round(1046, 'E', 2, TIP - 5, 'spv', roster(1046, [900, 900, 0, 0, 0, 0, 0, 0]), {
  opens: NOW - 18200,
  blocks: [observed(TIP - 5)],
  depth: 5,
  outcome: 'prize',
  fee: 36,
  payments: [{ owner: 3, amount: 1764, period: 2, bet: entry(1046, 1, 1, 900, 3).outpoint }],
})
const upcoming = [
  round(1051, 'F', 1, TIP + 36, 'planned', [], { opens: NOW + 1200 }),
  round(1052, 'G', 1, TIP + 42, 'planned', [], { opens: NOW + 4800 }),
]
const priorRound = round(1041, 'A', 7, TIP - 38, 'settled', prior, {
  outcome: 'carry',
  blocks: [observed(TIP - 38)],
  next: 1048,
  valid: true,
  opens: NOW - 37800,
  now: NOW - 19500,
})
const voidRound = round(1044, 'J', 1, TIP - 27, 'settled', roster(1044, [1200, 600, 900]), {
  opens: NOW - 32400,
  now: NOW - 9300,
  blocks: [observed(TIP - 27)],
  outcome: 'refund',
  payments: roster(1044, [1200, 600, 900]).map((x) => ({
    owner: x.owner,
    period: 1,
    amount: x.stake,
    bet: x.outpoint,
  })),
})
// Offline archive of settled examples. The recorded payouts come from fixed payout schedules.
const schedules = [
  { amounts: [3600, 2400, 900, 600], paid: 7350 },
  { amounts: [2100, 4200, 1800, 900], paid: 8820 },
  { amounts: [900, 2700, 1800, 600], paid: 5880 },
  { amounts: [6000, 1500, 3600, 900], paid: 11760 },
]
function archived(event: number, offset: number, index: number) {
  const height = TIP - offset
  const blocks = [
    offset > 143 ? block(height, [0, 0, 3, 1, 0, 5, 3, 7, 0, 2, 1, 0][index - 18]) : observed(height),
  ]
  if (blocks[0].hit === null) throw new Error('Archive prize requires a qualifying target')
  const win = blocks[0].hit
  const schedule = schedules[index % 4]
  const entries = schedule.amounts.map((stake, i) =>
    entry(event, i, (win + i * 3) % 8, stake, (index * 5 + i * 2 + Math.floor(index / 3)) % 12),
  )
  const pool = 'HIKLMNOPQRSTUVWXYZ'[index] ?? 'P' + (index - 17)
  return round(event, pool, 1, height, 'settled', entries, {
    opens: NOW - offset * 600 - 16200,
    now: NOW - offset * 600 + 4200,
    blocks,
    fee: [150, 180, 120, 240][index % 4],
    payments: [{ owner: entries[0].owner, bet: entries[0].outpoint, period: 1, amount: schedule.paid }],
    valid: true,
    outcome: 'prize',
  })
}
const past = [
  1045, 1043, 1042, 1040, 1039, 1038, 1037, 1036, 1035, 1034, 1033, 1032, 1031, 1030, 1029, 1028, 1027, 1026,
].map((n, i) =>
  archived(n, [11, 30, 34, 43, 48, 57, 62, 66, 72, 79, 81, 86, 94, 103, 109, 113, 118, 132][i], i),
)
const older = [2, 3, 5, 6, 8, 11, 13, 17, 21, 24, 28, 32].map((days, i) =>
  archived(1025 - i, days * 144, 18 + i),
)
export const history = [...past, ...older, voidRound, priorRound].sort((x, y) => y.event - x.event)
export const lobby = [a, b, c, d, e, ...upcoming, ...history]

type Step = { id: string; chain: StepChain; actor: StepActor; view: RoundView }
export interface SampleScenario {
  id: string
  steps: Step[]
}
export const viewsOf = (s: SampleScenario) => s.steps.map((step) => step.view)
const titles = [
  'normal',
  'no-result',
  'operator-offline',
  'reorg',
  'carry',
  'long-carry',
  'refund',
  'size',
  'empty',
  'displaced',
  'oversize',
  'late',
  'tie',
] as const
type Story = (typeof titles)[number]
function scenario(id: Story, n: number): SampleScenario {
  const event = 2000 + n,
    pool = 'R',
    period = id === 'long-carry' ? 101 : 4,
    height = TIP - 36,
    opens = NOW - 86400
  const steps: Step[] = []
  const add = (
    key: string,
    stage: Stage,
    seconds: number,
    entries: Entry[],
    extra: Partial<RoundView> = {},
    chain: StepChain = 'ckb',
    actor: StepActor = 'operator',
  ) => {
    const view = round(event, pool, period, height, stage, entries, {
      opens,
      now: opens + seconds,
      maxBets: id === 'displaced' ? 2 : id === 'tie' ? 3 : 2000,
      observerIdentity: sampleIdentity,
      carry,
      ...extra,
    })
    steps.push({ id: key, view, chain, actor })
  }
  const carry = id === 'long-carry' ? 90000 : 900
  const list = [entry(event, 0, 0, 300, 0), entry(event, 1, 0, 600, 1), entry(event, 2, 1, 900, 2)]
  const outside = (state: Entry['state']): Entry[] => [
    { ...list[2], state, reason: id === 'operator-offline' ? 'uncollected' : undefined },
  ]
  const partial = list.slice(0, 2)
  const missed = id === 'operator-offline'
  const allOutside = (state: Entry['state']) => list.map((x) => ({ ...x, state }))
  const empty = id === 'empty',
    displaced = id === 'displaced'
  add('opened', 'betting_open', 360, [])
  if (id === 'late' || id === 'tie') {
    const late = id === 'late'
    const extras = late
      ? [entry(event, 3, 0, 300, 3)]
      : [entry(event, 3, 2, 300, 3), entry(event, 4, 3, 600, 4)]
    const excluded = (state: Entry['state']): Entry[] =>
      extras.map((x) => ({ ...x, state, reason: late ? 'late' : 'tie' }))
    const queued = (late ? list.slice(0, 2) : [...list, ...extras]).map((x) => ({
      ...x,
      state: 'queued' as const,
    }))
    add('placed', 'betting_open', 1200, [], { outside: queued }, 'ckb', 'players')
    if (late)
      add('late-observed', 'collect', 3660, partial, { outside: excluded('excluded') }, 'ckb', 'players')
    add('reconcile', 'collect', 4200, list, { outside: excluded('excluded') })
    add('seal-ready', 'collect', 5410, list, { outside: excluded('returnable') }, 'clock', 'clock')
    add('sealed', 'seal', 5500, list, { outside: excluded('returnable') })
    add('returned', 'seal', 5600, list, { outside: excluded('returned') }, 'ckb', 'bystander')
    add('commitment', 'commit', 9000, list, { outside: excluded('returned') }, 'bitcoin', 'miner')
    add('paid', 'settled', 20800, list, {
      outside: excluded('returned'),
      outcome: 'prize',
      valid: true,
      fee: 54,
      blocks: [block(height, 0, id)],
      payments: partial.map((x, i) => ({ period, owner: x.owner, bet: x.outpoint, amount: [882, 1764][i] })),
    })
    return { id, steps }
  }
  add(
    'placed',
    'betting_open',
    1200,
    [],
    { outside: list.map((x, i) => ({ ...x, state: i ? 'queued' : 'locked' })) },
    'ckb',
    'players',
  )
  add('collected', 'collect', 3610, empty ? [] : displaced ? [list[0], list[2]] : partial, {
    outside: empty ? allOutside('queued') : displaced ? [{ ...list[1], state: 'queued' }] : outside('queued'),
  })
  const roster = empty ? [] : missed || displaced ? partial : list
  add(
    'reconcile',
    'collect',
    4520,
    roster,
    {
      outside: empty
        ? allOutside('queued')
        : displaced
          ? outside('displaced')
          : missed
            ? outside('queued')
            : [],
    },
    empty || missed ? 'clock' : 'ckb',
    empty || missed ? 'clock' : 'operator',
  )
  if (empty) {
    add('expired', 'collect', 5500, [], { outside: allOutside('returnable') }, 'clock', 'clock')
    add(
      'stop',
      'settled',
      62000,
      [],
      {
        outside: allOutside('returned'),
        sealedAt: undefined,
        outcome: 'refund',
        payments: [],
      },
      'ckb',
      'bystander',
    )
    return { id, steps }
  }
  if (missed || displaced) {
    add(
      'sealed',
      'seal',
      5500,
      partial,
      { outside: outside(missed ? 'returnable' : 'returned') },
      'ckb',
      missed ? 'bystander' : 'operator',
    )
    if (missed) add('returned', 'seal', 5600, partial, { outside: outside('returned') }, 'ckb', 'bystander')
    add('commitment', 'commit', 9000, partial, { outside: outside('returned') }, 'bitcoin', 'miner')
    add(
      'paid',
      'settled',
      20800,
      partial,
      {
        outside: outside('returned'),
        outcome: 'prize',
        valid: true,
        fee: 36,
        blocks: [block(height, 0, id)],
        payments: partial.map((x, i) => ({ period, owner: i, bet: x.outpoint, amount: [588, 1176][i] })),
      },
      'ckb',
      missed ? 'bystander' : 'operator',
    )
    return { id, steps }
  }
  if (id === 'normal') add('seal-ready', 'collect', 5410, list, {}, 'clock', 'clock')
  add('sealed', 'seal', 5500, list)
  if (id !== 'refund') add('commitment', 'commit', 9000, list, {}, 'bitcoin', 'miner')
  if (id === 'normal' || id === 'no-result') add('await-target', 'watch', 15600, list, {}, 'clock', 'clock')
  const unbacked = id === 'carry' || id === 'long-carry'
  const hit = id === 'no-result' ? null : unbacked ? 2 : 0
  const blocks: Block[] = [block(height, hit, id)]
  const outcome =
    id === 'no-result' || id === 'refund' || id === 'oversize' ? 'refund' : unbacked ? 'carry' : 'prize'
  const payments =
    outcome === 'refund'
      ? list.map((b) => ({ owner: b.owner, period, amount: b.stake, bet: b.outpoint }))
      : outcome === 'carry'
        ? []
        : list.slice(0, 2).map((x, i) => ({
            owner: i,
            period,
            amount: [882, 1764][i],
            bet: x.outpoint,
          }))
  const facts = { blocks, outcome, payments, fee: outcome === 'prize' ? 54 : 0 } as const
  const tail = 16200
  if (id === 'refund' || id === 'oversize') {
    const reason = id === 'refund' ? 'missing' : 'oversize'
    if (id === 'refund') add('search', 'proof', tail, list, { blocks, review: 'search' })
    add('unavailable', 'proof', tail + 1800, list, { blocks, review: reason })
    add('request', 'request', 59500, list, { blocks, review: reason })
    add('waiting', 'wait', 60000, list, { blocks, requestAt: 60000 + opens })
    add('return', 'returnable', 67200, list, { blocks, requestAt: 60000 + opens })
    add('refunded', 'settled', 67320, list, { ...facts, requestAt: 60000 + opens })
    return { id, steps }
  }
  if (id === 'size') {
    add('uncertain', 'proof', tail, list, { blocks, review: 'unknown' })
    add('failed', 'proof', tail + 100, list, { blocks, review: 'failed' })
  }
  add('target-mined', 'depth', tail + 150, list, facts, 'bitcoin', 'miner')
  add('depth-reached', 'spv', tail + 3000, list, { ...facts, depth: 5 }, 'bitcoin', 'spv')
  add('settling', 'pending', tail + 3300, list, { ...facts, depth: 5 })
  const end = { ...facts, valid: outcome !== 'refund', depth: 5 }
  add('settled', 'settled', tail + 3600, list, end)
  if (id === 'reorg')
    add(
      'reorg',
      'settled',
      tail + 3700,
      list,
      { ...end, blocks: [block(height, 1, 'replacement')], original: blocks },
      'bitcoin',
      'miner',
    )
  return { id, steps }
}
export const SCENARIOS = titles.map(scenario)
