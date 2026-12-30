import { loadTickets, ownRunners } from '../lib/finish.ts'
import { time } from '../lib/names.ts'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from '../App.tsx'
import { copies, languages } from '../copy/index.ts'
import { checkNetwork } from './networks.ts'
import { createTestnet, connectNetwork } from './testnet.ts'
import { readBets, readRoster, readSnapshot, readTarget, roundId } from './feed.ts'
import { hash, at, pool, period, lockHash, point, round, page, base, live, bet } from './feedFixtures.ts'

const reply = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status })
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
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
  it('6.4: keeps the four live navigation entries separate from practice', () => {
    const view = html(live)
    for (const caption of [t.arena, t.trends, t.ranks, t.bets]) expect(view).toContain(caption)
    expect(view).not.toContain('mode=playground')
  })
  it('R-135: put operator history in global navigation, never on an individual race card', () => {
    const item = {...round,observerIdentity:{operator:hash('9'),genesis:live.genesis}}
    const view = html({...live,network:'Testnet3',lobby:[item],rounds:{...page,items:[item]}})
    const nav = view.indexOf('class="filters live-tabs"')
    const report = view.indexOf('href="/observer/testnet3/"')
    expect(report).toBeGreaterThan(nav)
    expect(report).toBeLessThan(view.indexOf('class="hero"'))
    expect(view).not.toContain('class="observed-cost"')
    expect(html(live)).not.toContain('/observer/testnet3/')
  })
  it('R-135: show a no-match explanation only for a refund with settled coinbase evidence', () => {
    const refunded = {...round,phase:'ready',outcome:'refund',fee:'0',settlement:hash('8'),settledChoice:null}
    const show=(extra:object)=>html({...live,lobby:[],rounds:{...page,items:[{...refunded,...extra}]}})
    const reason=t.zh?'没有参赛矿池命中目标区块':'No participating pool matched the target block'
    expect(show({settledCoinbase:'0x01000000' + '00'.repeat(96)})).toContain(reason)
    expect(show({})).not.toContain(reason)
    expect(show({settledChoice:1})).not.toContain(reason)
  })

  it.each([5, 12, 16, 30, 32])('R-94: shows every contender and camera option for %i groups', (n) => {
    const item = { ...round, groups: Array.from({length:n},(_,i)=>({
      name:'Group '+(i+1),members:[{script:'0x'+(i+32).toString(16)}],
    })), stakes: [round.fresh, ...Array<string>(n-1).fill('0')] }
    const view = html({...live, lobby:[item],rounds:{...page,items:[item]}})
    expect(view.match(/class="form-runner"/g)).toHaveLength(n)
    expect(view).toContain('data-field-size="'+n+'"')
    expect(view).toContain('value="horse-'+(n-1)+'"')
    expect(view).toContain('Group '+n)
    expect(view).not.toContain('class="pick-list"')
    expect(view).toContain('class="field-sort"')
    expect(view).not.toContain('class="field-shares"')
    const headings = view.split('class="field-labels"')[1].split('class="field-scroll"')[0]
    expect(headings).toContain(t.zh ? '命中率' : 'Hits')
    expect(headings).toContain(t.zh ? '本场下注占比' : 'Stake share')
    for (const card of view.split('class="form-runner"').slice(1)) {
      const body = card.split('</button>')[0]
      expect(body).not.toContain('<small>')
      expect(body).toContain(t.zh ? '本场下注占比' : 'Stake share')
    }
    expect(view).toContain(t.zh ? '按本场入围金额计算' : 'based on admitted stakes this round')
    expect(view).not.toContain("1 / 2</b>")
    expect(view).not.toContain('Horse 5')
  })
  it('R-94: a full field uses one sortable list on both desktop and phones', () => {
    const groups = Array.from({length:32}, (_,i) => ({
      name: 'Group '+(i+1), members: [{script:'0x'+(i+32).toString(16)}],
    }))
    const item = {...round, groups, stakes: [...Array<string>(31).fill('0'), round.fresh]}
    const input = {...live, lobby:[item], rounds:{...page,items:[item]}}
    for (const mobile of [false, true]) {
      vi.stubGlobal('matchMedia', () => ({matches:mobile}))
      const view = html(input)
      expect(view).not.toContain('class="open-field"')
      expect(view.match(/class="field-sort"/g)).toHaveLength(1)
      expect(view).toContain(t.zh ? '按马号' : 'By number')
      expect(view).toContain(t.zh ? '按下注占比' : 'By stake share')
      expect(view.match(/class="form-runner"/g)).toHaveLength(32)
      expect(view.split('class="form-runner"')[1]).toContain('Group 32')
      expect(view).not.toContain('class="runner-options"')
    }
    expect(html(live)).not.toContain('class="field-sort"')
  })
  it('R-94: one ticket board, plain opening status and a distinct CKB testnet label', () => {
    const view = html({ ...live, network:'Testnet3' })
    expect(view).toContain('CKB Testnet')
    expect(view).toContain('class="race-book')
    expect(view).toContain(t.zh ? '开局已确认' : 'Opening confirmed')
    expect(view).not.toContain('30 / 24')
    expect(view).not.toContain('本期输出')
    expect(view).not.toContain('收款组')
    const waiting = { ...round, openingConfirmed:false, openingConfirmations:20 }
    expect(html({ ...live, lobby:[waiting], rounds:{ ...page, items:[waiting] } }))
      .toContain(t.zh ? '还差 4 个 CKB 确认' : '4 more CKB confirmations')
  })
  it('R-94: renders the actual groups, opening depth, full period and integer shannons', () => {
    const view = html(live)
    for (const key of [
      'FixtureNet',
      period,
      'First',
      'Second',
      '90,072,292.54740994',
      '300.00000001',
      t.zh ? '开局已确认' : 'Opening confirmed',
      t.readOnly,
    ])
      expect(view).toContain(key)
    for (const key of ['12.5%', '#1048', 'data-replay-trigger', 'data-ticket', 'Testnet4', t.virtual, t.playground, 'mode=playground'])
      expect(view).not.toContain(key)
  })
  it('distinguishes chain observations without a deployment from an empty configured pool', () => {
    const view = html({ ...live, status: 'unconfigured', deployment: null, lobby: null, rounds: null })
    expect(view).toContain(t.feed.unconfigured)
    expect(view).toContain('839,999')
    expect(view).not.toContain(t.disconnected)
    expect(view).not.toContain(t.feed.lookup)
    const empty = html({ ...live, lobby: [], rounds: { ...page, items: [] } })
    expect(empty).toContain(t.feed.empty)
    for (const screen of [view, empty]) {
      expect(screen).not.toContain('mode=playground')
      expect(screen).not.toContain(t.playground)
    }
  })
  it('R-94: shares the race schedule and preserves display IDs beyond JS period precision', () => {
    const past = { ...round, phase: 'ready', outcome: 'refund', fee: '0', settlement: hash('8'), period: '1', event: 12 }
    const current = { ...round, event: 17 }
    const plan = { event: 18, pool: hash('9'), period: '1', opens: 2500, height: 101 }
    const snapshot = { ...live, deployment: { pools: [hash('9'), pool] }, lobby: [current], plans: [plan], rounds: { ...page, items: [past, current] } }
    const view = html(snapshot)
    for (const key of [t.all,t.live,t.future,t.past,t.search,'#12','#17','#18','>B</span>'])
      expect(view).toContain(key)
    expect(view.indexOf('data-id="' + pool + ':' + period + '"')).toBeLessThan(view.indexOf('data-id="' + pool + ':1"'))
    expect(view).not.toContain('past-periods')
    expect(() => readSnapshot({ ...live, deployment: { pools: [pool, pool] } })).toThrow()
    for(const patch of [{event:0},{event:12},{period:'0'},{pool},{height:-1}]){
      expect(() => readSnapshot({...snapshot,plans:[{...plan,...patch}]})).toThrow()
    }
    expect(() => readSnapshot({...snapshot,lobby:[{...current,event:13}]})).toThrow()
  })
  it('6.3: uses optional Bitcoin art inputs without allowing them to break the feed', () => {
    const hash = '0'.repeat(44)+'3e7c52a5e6a861e68c0d'
    const block = { height: 839999, hash, outputs: [{},{}], total: '1234567' }
    const read = (raw: unknown) => readSnapshot({ ...live, bitcoin: { ...live.bitcoin, block: raw } }).bitcoin
    expect(read(block).art).toEqual({ hash, outputs: 2, total: 1234567 })
    expect(read({ ...block, hash:'not-a-hash' }).art).toBeUndefined()
    expect(read({ ...block, total:'Infinity' }).art).toBeUndefined()
    expect(read(live.bitcoin.block).art).toBeUndefined()
  })
  it('R-94: each schedule card shows its own BTC target across periods, plans and pools', () => {
    const current = { ...round, event: 23, height: 5416576 }
    const second = { ...round, pool: hash('5'), event: 24, height: 5416591 }
    const past = { ...round, event: 12, period: '2', height: 5416440, phase: 'ready',
      outcome: 'refund', fee: '0', settlement: hash('8') }
    const plan = { event: 25, pool: hash('9'), period: '1', opens: 2500, height: 5416599 }
    const view = html({ ...live, deployment: { pools: [pool, second.pool, plan.pool] },
      lobby: [current, second], plans: [plan], rounds: { ...page, items: [past, current, second] } })
    for (const item of [current, second, past, plan]) {
      const card = view.split('data-id="' + roundId(item) + '"')[1]?.split('</button>')[0]
      expect(card).toContain(t.zh ? 'BTC 目标' : 'BTC target')
      expect(card).toContain('#' + item.height.toLocaleString('en-US'))
      expect(card).not.toContain('#839,999')
    }
  })
  it('R-94: keeps twelve concurrent events together and pages older results without a carousel', () => {
    const pools = Array.from('123456789abc', hash)
    const current = pools.map((pool, i) => ({ ...round, pool, event: i+2 }))
    const past = { ...round, phase: 'ready', outcome: 'refund', fee: '0', settlement: hash('8'), period: '1', event: 1 }
    const view = html({ ...live, deployment: { pools }, lobby: current, rounds: { ...page, items: [past,...current] } })
    expect(view).toContain('class="strip schedule-grid"')
    expect(view.match(/class="room"/g)).toHaveLength(12)
    for (const item of current) expect(view).toContain('data-id="' + item.pool + ':' + period + '"')
    expect(view).not.toContain('data-id="' + pool + ':1"')
    expect(view).toContain('1 / 2')
    for (const action of [t.prev, t.next]) expect(view).toContain('aria-label="' + action + '"')
  })
  it('R-94: a plan without an opening cannot show a ticket or confirmed pot', () => {
    const plan = { event: 9, pool, period: '1', opens: 2500, height: 101 }
    const view = html({...live, lobby:[], rounds:{...page,items:[]}, plans:[plan]})
    expect(view).toContain('#9')
    expect(view).toContain(t.starts)
    expect(view).not.toContain('live-ticket')
    expect(view).not.toContain(t.feed.active)
    expect(view).toContain('class="wind"')
  })
  it('R-96: separates the scheduled cutoff, CKB seal and confirmed refund request', () => {
    const pending = { ...round, phase: 'refundPending', sealedAt: 2300, requestAt: 11000 }
    const due = html({ ...live, ckb: { ...at, medianMs: 18200000 }, lobby: [pending], rounds: { ...page, items: [pending] } })
    expect(due).toContain(t.feed.refundDue)
    expect(due).toContain('data-scene="rest"')
    expect(due).not.toContain('data-scene="live"')
    const view = html({ ...live, lobby: [pending], rounds: { ...page, items: [pending] } })
    for (const key of [t.feed.refundWaiting, t.sealTx, t.resultAt, t.confirmedAt, time(2300, t.zh), time(11000, t.zh)])
      expect(view).toContain(key)
    expect(view).toContain(t.zh ? '等待期间无需操作' : 'No action needed')
    expect(due).not.toContain(t.zh ? '等待期间无需操作' : 'No action needed')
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
    expect(view).toContain('class="wind"')
    expect(view).not.toContain('live-ticket')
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

describe.each(languages)('R-94: deployed testnet entry (%s)', (lang) => {
  const t = copies[lang]
  function view(count: number, now: number, stale = false) {
    vi.stubGlobal('location', { search: '?lang=' + lang + '&network=testnet3' })
    vi.stubEnv('MODE', 'testnet3-v4')
    const source = connectNetwork('?network=testnet3')
    const item = {
      ...round,
      count,
      terms: { ...round.terms, leadBlocks: 6 },
      height: 840020,
      openingRef: point,
      mappingBytes: '0x51',
      termsHash: hash('c'),
    }
    const manifest = source.profile!.manifest
    const snapshot = {
      ...live, now, network: manifest.network, genesis: manifest.ckbGenesis,
      bitcoinGenesis: manifest.bitcoinGenesis, deployment: { ...manifest.deployment, pools: [pool] },
      lobby: [item], rounds: { ...page, items: [item] },
    }
    checkNetwork(source.profile!, snapshot)
    const data = readSnapshot(snapshot)
    return renderToStaticMarkup(
      <App
        source={{ ...source, getSnapshot: () => ({ data, status: stale ? 'stale' : data.status }) }}
      />,
    )
  }
  it('offers a labelled ticket without a conflicting read-only message', () => {
    const html = view(1, 100)
    expect(html).toContain('data-ckb="' + live.ckb.height + '"')
    expect(html).toContain('data-btc="' + live.bitcoin.block.height + '"')
    const delayed = view(1, 100, true)
    expect(delayed).toContain('class="wind"')
    expect(delayed).not.toContain('data-ckb="')
    expect(delayed).not.toContain('data-btc="')
    expect(html).not.toContain('open-field')
    expect(html).toContain('pick-arrow')
    expect(html).toContain('connect-wallet')
    expect(html).not.toContain('UniSat')
    expect(delayed).not.toContain('connect-wallet')
    expect(html).toContain(t.feed.active)
    expect(html).not.toContain(t.readOnly)
    expect(html).not.toContain(t.feed.outcome.waiting)
    expect(html).not.toContain('inputMode="decimal"')
    expect(html).toContain('300 CKB')
    expect(html).toContain('data-round="' + pool + ':' + period + '"')
  })
  it('explains full rosters and protects the final minute and stale snapshots', () => {
    expect(view(2, 200)).toContain(lang === 'zh-CN' ? '名额已满' : 'Roster full')
    for (const html of [view(2, 200), view(1, 940), view(1, 200, true)]) {
      expect(html).not.toContain('live-ticket')
      expect(html).not.toContain('pick-arrow')
      expect(html).not.toContain(t.readOnly)
    }
  })
})

it('R-94: rejects invalid counts, duplicated scripts and tickets outside the field', () => {
  for (const n of [1,33]) {
    const item = {...round,groups:Array.from({length:n},(_,i)=>({name:'',members:[{script:'0x'+(32+i).toString(16)}]})),stakes:[round.fresh,...Array<string>(n-1).fill('0')]}
    expect(()=>readSnapshot({...live,lobby:[item]})).toThrow()
  }
  expect(()=>readSnapshot({...live,lobby:[{...round,groups:[round.groups[0],round.groups[0]]}]})).toThrow()
  expect(()=>readBets({...base,at,nextCursor:null,items:[{...bet,choice:2}]},readSnapshot(live).lobby![0])).toThrow()
  expect(()=>readBets({...base,at,nextCursor:null,items:[{...bet,choice:32}]},{lockHash})).toThrow()
})

it('R-94: follow all my horses beyond the first page without sending my account to a lookup', async () => {
  const r=readSnapshot(live).lobby![0]
  const controller=new AbortController()
  const pageFor = (other:boolean) => ({
    ...base,at,items:[{...bet,state:'included',choice:other?0:1,lockHash:other?pool:lockHash}],
    nextCursor:other?'more':null,
  })
  const source={...createTestnet(),page:vi.fn(async (path:string,cursor:string|null) => {
    expect(path).not.toContain(lockHash)
    return {value:pageFor(!cursor),restarted:false}
  })}
  const rows=await loadTickets(r,source,controller.signal)
  expect(source.page).toHaveBeenCalledTimes(2)
  expect(ownRunners(rows,lockHash)).toEqual([1])
  expect(ownRunners(rows,pool)).toEqual([0])
  expect(ownRunners(rows,undefined)).toEqual([])
  expect(ownRunners([...rows,...rows],lockHash)).toEqual([1])
  expect(ownRunners(rows.map(row=>({...row,state:'displaced' as const})),lockHash)).toEqual([])
  source.page.mockImplementation(async (_path,cursor)=>({
    value:pageFor(!cursor),restarted:!!cursor,
  }))
  await expect(loadTickets(r,source,controller.signal)).rejects.toThrow()
})

it('6.3: shows the reason beside refresh and clears it on recovery', async () => {
  vi.useFakeTimers()
  vi.stubGlobal('location', { search: '?lang=zh-CN' })
  const request = vi.fn().mockResolvedValueOnce(reply(live))
  const s = createTestnet('', request)
  const off = s.subscribe(() => {})
  await vi.advanceTimersByTimeAsync(1)
  const html = () => renderToStaticMarkup(<App source={s} />)
  for (const [response, reason] of [
    [() => reply({ ...live, status: 'stale' }), 'CKB 同步失败'],
    [() => reply({ ...live, status: 'stale', now: 161 }), 'CKB 数据超过 90 秒未更新'],
    [() => reply({ status: 'syncing' }, 503), '正在同步 CKB 历史记录'],
    [() => reply({}, 502), 'HTTP 502'],
    [() => { throw new DOMException('request', 'TimeoutError') }, '请求超时（15 秒）'],
    [() => { throw new TypeError('internal address') }, '无法连接赛场'],
    [() => reply({}), '数据校验失败'],
  ] as const) {
    request.mockImplementationOnce(response)
    await s.refresh()
    const view = html()
    expect(view).toContain(reason)
    expect(view).toContain('自动重试')
    expect(view).not.toContain('internal address')
    expect(view).not.toContain('class="warning"')
    expect(view.indexOf(reason)).toBeGreaterThan(view.indexOf('chain-strip'))
    expect(view.indexOf(reason)).toBeLessThan(view.indexOf('live-tabs'))
    expect(s.getSnapshot()?.status).toBe('stale')
  }
  request.mockResolvedValueOnce(reply(live))
  await vi.advanceTimersByTimeAsync(20000)
  expect(html()).not.toContain('自动重试')
  expect(s.getSnapshot()?.status).toBe('ready')
  off()
})
