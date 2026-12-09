import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from '../App.tsx'
import { copies, languages } from '../copy/index.ts'
import { createTestnet } from './testnet.ts'
import { readBets, readRoster, readSnapshot, readTarget, roundId } from './feed.ts'

const hash = (c: string) => '0x' + c.repeat(64)
const at = { height: 100, hash: hash('a'), medianMs: 52000, timeMs: 70000 }
const pool = hash('1')
const period = '18446744073709551615'
const lockHash = hash('2')
const point = hash('3') + ':0'
const round = {
  pool,
  period,
  phase: 'open',
  outcome: 'waiting',
  height: 840000,
  count: 1,
  groups: [
    { name: 'First', members: [{ script: '0x51' }] },
    { name: 'Second', members: [{ script: '0x52' }] },
  ],
  openingConfirmations: 30,
  openingConfirmed: true,
  roundRef: point,
  terms: {
    maxBets: 2,
    minStake: '30000000000',
    betDeadline: 1000,
    sealDeadline: 2200,
    resultDeadline: 10000,
    refundWait: 7200,
    rakeBps: 200,
    resultDepth: 5,
    currentSpv: true,
  },
  remainingCarry: '9007199254740993',
  carry: '9007199254740993',
  fresh: '30000000001',
  stakes: ['30000000001', '0'],
}
const page = { at, items: [round], nextCursor: null }
const base = { readOnly: true, status: 'ready', checkedAt: 70 }
const live = {
  ...base,
  ckb: at,
  account: null,
  network: 'FixtureNet',
  now: 70,
  genesis: hash('4'),
  bitcoin: { status: 'ready', block: { height: 839999 }, checkedAt: 70 },
  deployment: { pools: [pool] },
  lobby: [round],
  rounds: page,
  confirmations: 24,
}
const bet = {
  pool,
  period,
  lockHash,
  outpoint: point,
  choice: 0,
  stake: '30000000001',
  state: 'returnable',
  paid: null,
  transaction: null,
  outputIndex: null,
  refundAfter: 2200,
}
const reply = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status })
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe.each(languages)('6.3: read-only feed (%s)', (lang) => {
  const t = copies[lang]
  function html(input: unknown) {
    vi.stubGlobal('location', { search: '?lang=' + lang + '&race=1048&replay=normal' })
    const data = readSnapshot(input)
    return renderToStaticMarkup(
      <App source={{ ...createTestnet(), getSnapshot: () => ({ data, status: data.status }) }} />,
    )
  }
  it('R-94: renders the actual groups, opening depth, full period and integer shannons', () => {
    const view = html(live)
    for (const key of [
      'FixtureNet',
      period,
      '0x51',
      'Second',
      '90,072,292.54740994',
      '300.00000001',
      '30 / 24',
      t.playground,
      t.readOnly,
    ])
      expect(view).toContain(key)
    for (const key of ['12.5%', '#1048', 'data-replay-trigger', 'data-ticket', 'Testnet4', t.virtual])
      expect(view).not.toContain(key)
  })
  it('distinguishes chain observations without a deployment from an empty configured pool', () => {
    const view = html({ ...live, status: 'unconfigured', deployment: null, lobby: null, rounds: null })
    expect(view).toContain(t.feed.unconfigured)
    expect(view).toContain('839,999')
    expect(view).not.toContain(t.disconnected)
    expect(view).not.toContain(t.feed.lookup)
    expect(html({ ...live, lobby: [], rounds: { ...page, items: [] } })).toContain(t.feed.empty)
  })
  it('R-96: separates the scheduled cutoff, CKB seal and confirmed refund request', () => {
    const pending = { ...round, phase: 'refundPending', sealedAt: 2300, requestAt: 11000 }
    const view = html({ ...live, lobby: [pending], rounds: { ...page, items: [pending] } })
    for (const key of [t.feed.pending, t.sealTx, t.resultAt, t.confirmedAt, '00:38:20', '03:03:20'])
      expect(view).toContain(key)
    expect(view).not.toContain(t.feed.outcome.refund)
  })
  it('6.3: a closed pool still shows its last carry and settled transaction', () => {
    const item = {
      ...round,
      phase: 'closed',
      outcome: 'carry',
      settlement: hash('6'),
      fee: '0',
      remainingCarry: '9007229254740994',
    }
    const view = html({ ...live, lobby: [], rounds: { ...page, items: [item] } })
    expect(view).toContain(t.feed.outcome.carry)
    expect(view).toContain(t.feed.retained)
    expect(view).toContain(hash('6'))
  })
  it('shows a settled period even with an empty lobby and flags stale Bitcoin independently', () => {
    const view = html({
      ...live,
      bitcoin: { ...live.bitcoin, status: 'stale' },
      lobby: [],
      rounds: {
        ...page,
        items: [{ ...round, phase: 'ready', outcome: 'refund', settlement: hash('5'), fee: '0' }],
      },
    })
    expect(view).toContain(t.feed.outcome.refund)
    expect(view).toContain(t.feed.btcStale)
    expect(view).toContain(hash('5'))
  })
})

it('6.3: rejects a broken feed instead of showing defaults or unsafe amounts', () => {
  for (const patch of [
    { readOnly: false },
    { account: {} },
    { lobby: null },
    { ckb: null },
    { checkedAt: Number.MAX_SAFE_INTEGER },
    { rounds: { ...page, at: { ...at, hash: hash('b') } } },
    { lobby: [{ ...round, phase: 'sealed', sealedAt: null }] },
    { lobby: [{ ...round, fresh: 1.2 }] },
    { lobby: [{ ...round, stakes: ['1'] }] },
    { lobby: [{ ...round, period: 42 }] },
  ])
    expect(() => readSnapshot({ ...live, ...patch })).toThrow()
})
it('R-96: keeps expiry distinct from an actual payment to the requested lock', () => {
  const bets = (b: unknown) => readBets({ ...base, at, items: [b], nextCursor: null }, { lockHash })
  expect(bets(bet).items[0].paid).toBeNull()
  const refund = { ...bet, state: 'returned', transaction: hash('6'), outputIndex: 0, paid: bet.stake }
  expect(bets(refund).items[0].paid).toBe(30000000001n)
  for (const patch of [
    { lockHash: pool },
    { paid: null },
    { paid: null, outputIndex: null },
    { state: 'returnable' },
    { transaction: null },
    { outputIndex: null },
    { paid: '3.5' },
  ])
    expect(() => bets({ ...refund, ...patch })).toThrow()
  expect(() => readBets({ ...base, at, items: [bet], nextCursor: null }, { pool, period: '2' })).toThrow()
})
it('R-101: binds provisional Bitcoin observations and roster to the selected round', () => {
  const selected = readSnapshot(live).lobby![0]
  expect(roundId(selected)).toBe(pool + ':' + period)
  const observed = {
    ...base,
    at,
    height: 840000,
    depth: 3,
    target: {
      provisional: true,
      proofStatus: 'unverified',
      height: 840000,
      hit: 0,
      hash: 'a'.repeat(64),
      groupSats: ['100', '0'],
      total: '100',
    },
  }
  expect(readTarget(observed, selected)?.groupSats).toEqual([100n, 0n])
  expect(readTarget({ ...observed, target: null, depth: 0 }, selected)).toBeNull()
  for (const patch of [{ height: 840001 }, { hit: 2 }, { provisional: false }, { groupSats: ['0'] }])
    expect(() => readTarget({ ...observed, target: { ...observed.target, ...patch } }, selected)).toThrow()
  const roster = { ...round, roster: [point] }
  expect(readRoster({ ...base, at, round: roster }, selected)).toEqual([point])
  expect(() =>
    readRoster({ ...base, at, round: { ...roster, roundRef: hash('7') + ':0' } }, selected),
  ).toThrow()
})
it('R-56: retries from page one on an expired cursor and never appends a different fork', async () => {
  const request = vi
    .fn()
    .mockResolvedValueOnce(reply({}, 409))
    .mockResolvedValueOnce(reply({ ...base, ...page }))
  const source = createTestnet('', request)
  const result = await source.page('rounds', 'old', new AbortController().signal)
  expect(request.mock.calls.map((c) => c[0])).toEqual(['/v1/rounds?cursor=old', '/v1/rounds'])
  expect(result.restarted).toBe(true)
})
it('6.3: subscribes once, keeps the last anchor offline and replaces it after recovery', async () => {
  vi.useFakeTimers()
  const request = vi
    .fn()
    .mockResolvedValueOnce(reply({ status: 'syncing' }, 503))
    .mockResolvedValueOnce(reply(live))
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(
      reply({ ...live, ckb: { ...at, height: 99 }, rounds: { ...page, at: { ...at, height: 99 } } }),
    )
  const s = createTestnet('http://localhost:8787/', request)
  expect(request).not.toHaveBeenCalled()
  const off = s.subscribe(() => {})
  const other = s.subscribe(() => {})
  await vi.advanceTimersByTimeAsync(1)
  expect(s.getSnapshot()?.status).toBe('syncing')
  await vi.advanceTimersByTimeAsync(20000)
  expect(s.getSnapshot()?.status).toBe('ready')
  await vi.advanceTimersByTimeAsync(20000)
  expect(s.getSnapshot()?.status).toBe('stale')
  expect(s.getSnapshot()?.data?.ckb.height).toBe(100)
  other()
  await vi.advanceTimersByTimeAsync(20000)
  expect(s.getSnapshot()?.data?.ckb.height).toBe(99)
  expect(request.mock.calls[0][0]).toBe('http://localhost:8787/v1/snapshot')
  off()
  await vi.advanceTimersByTimeAsync(60000)
  expect(request).toHaveBeenCalledTimes(4)
})
it('6.3: ignores a late response after leaving testnet', async () => {
  let resolve!: (r: Response) => void
  const request = vi.fn(
    () =>
      new Promise<Response>((done) => {
        resolve = done
      }),
  )
  const s = createTestnet('', request)
  const off = s.subscribe(() => {})
  off()
  resolve(reply(live))
  await new Promise((done) => setTimeout(done, 0))
  expect(s.getSnapshot()?.data).toBeFalsy()
})

it('6.3: separates a stale feed with no deployment from unavailable Bitcoin', () => {
  const data = readSnapshot({
    ...live,
    status: 'stale',
    deployment: null,
    rounds: null,
    lobby: null,
    bitcoin: { block: null, checkedAt: 0, status: 'unavailable' },
  })
  expect(data.status).toBe('stale')
  expect(data.bitcoin.height).toBeNull()
  expect(data.lobby).toBeNull()
})
it('6.3: ignores cached browser credentials and accepts only the configured feed origin', async () => {
  vi.stubGlobal('location', { search: '?feed=https://example.org&lockHash=' + lockHash })
  const request = vi.fn().mockResolvedValue(reply(live))
  const s = createTestnet('', request)
  await s.get('snapshot', new AbortController().signal)
  expect(request).toHaveBeenCalledWith(
    '/v1/snapshot',
    expect.objectContaining({ credentials: 'omit', cache: 'no-store', redirect: 'error' }),
  )
})
