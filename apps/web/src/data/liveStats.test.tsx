// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import App from '../App.tsx'
import { createTestnet } from './testnet.ts'
import { readSnapshot, readRankings, readTrends } from './feed.ts'
import { live, hash, base, at, pool, round, page } from './feedFixtures.ts'
import { copies } from '../copy/index.ts'

const chain = Array.from({ length: 144 }, (_, i) => ({
  height: 900 - i,
  hash: String(900 - i).padStart(64, '0'),
  parent: String(899 - i).padStart(64, '0'),
  outputs: [{ script: i % 3 === 0 ? '0x51' : '0x58', sats: '100' }],
  total: '100',
}))
const bitcoin = { ...live.bitcoin, block: chain[0], recent: chain }
const header = { ...base, network: live.network, genesis: live.genesis }
const ranking = {
  ...header,
  at,
  periods: 3,
  days: 0,
  groups: [
    { id: hash('a'), name: 'First', scripts: ['0x51'], total: 3, hits: 1 },
    { id: hash('b'), name: 'Second', scripts: ['0x52'], total: 3, hits: 2 },
  ],
  players: [
    { id: hash('3'), total: 4, hits: 2, rounds: 3, wins: 1, paid: '10000000001' },
    { id: hash('4'), total: 2, hits: 1, rounds: 2, wins: 1, paid: '20000000002' },
  ],
}
const item = { ...round, mappingHash: hash('f') }
const data = readSnapshot({
  ...live,
  lobby: [item],
  rounds: { ...page, items: [item] },
  bitcoin: { ...bitcoin, recent: chain.slice(0, 12) },
})
it('6.4: rejects stale, foreign and inconsistent ranking or history responses', () => {
  for (const patch of [{ status: 'stale' }, { genesis: hash('c') }, { network: 'Other' }]) {
    expect(() => readRankings({ ...ranking, ...patch }, data, 0)).toThrow()
    expect(() => readTrends({ ...header, bitcoin, ...patch }, data)).toThrow()
  }
  for (const patch of [
    { days: 1 },
    { periods: 2 },
    { players: [ranking.players[0], ranking.players[0]] },
    { at: { ...at, hash: hash('e') } },
  ])
    expect(() => readRankings({ ...ranking, ...patch }, data, 0)).toThrow()
  expect(() => readTrends({ ...header, bitcoin: { ...bitcoin, block: chain[1] } }, data)).toThrow()
})

it.each(['en', 'zh-CN'] as const)(
  '6.4: switches live windows and boards without querying a wallet (%s)',
  async (lang) => {
    const t = copies[lang]
    const host = document.createElement('div')
    const root = createRoot(host)
    const snapshot = { data, status: data.status }
    const get = vi.fn(async (path: string) => {
      if (path === 'trends') return { ...header, bitcoin }
      if (path.startsWith('rankings')) return { ...ranking, days: Number(path.split('=')[1] ?? 0) }
      throw Error('unexpected request')
    })
    const source = { ...createTestnet(), get, getSnapshot: () => snapshot, subscribe: () => () => {} }
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    window.history.replaceState(
      null,
      '',
      '?lang=' + lang + '&pool=' + pool + '&period=' + round.period + '&view=trends',
    )
    const click = async (selector: string, i: number) =>
      act(async () => host.querySelectorAll<HTMLButtonElement>(selector)[i].click())
    try {
      await act(async () => root.render(<App source={source} />))
      expect(host.querySelector('.live-navigation .active')?.textContent).toBe(t.trends)
      expect(host.querySelector('.analysis .subline')?.textContent).toContain('#757')
      expect(host.querySelectorAll('.plot svg path')).toHaveLength(2)
      await click('.analysis .tabs button', 0)
      expect(host.querySelector('.analysis .subline')?.textContent).toContain('#877')
      expect(host.querySelector('.analysis .spread-row:not(.labels)')?.textContent).toContain('8/24')
      await click('.analysis .tabs button', 1)
      expect(host.querySelector('.analysis .subline')?.textContent).toContain('#829')
      await click('.analysis .legend button', 1)
      expect(host.querySelectorAll('.plot svg path')).toHaveLength(1)
      await click('.live-navigation button', 2)
      expect(host.querySelector('.score')?.textContent).toContain('Second')
      await click('.standings .inside button', 1)
      expect(host.querySelector('.score code')?.textContent).toBe(hash('3'))
      await click('.standings .inside button', 2)
      expect(host.querySelector('.score')?.textContent).toContain('200.00000002 CKB')
      await click('.standings .tabs button', 1)
      expect(get.mock.calls.map(([p]) => p)).toContain('rankings?days=7')
      await click('.live-navigation button', 3)
      expect(host.querySelector('.feed-lookup')).toBeTruthy()
      expect(location.search).toContain('view=bets')
      expect(get.mock.calls.some(([p]) => p.includes('lockHash'))).toBe(false)
      await click('.live-navigation button', 0)
      expect(location.search).not.toContain('view=')
      expect(location.search).toContain('pool=' + pool)
      expect(host.querySelector('.hero')?.getAttribute('data-round')).toBe(pool + ':' + round.period)
    } finally {
      await act(async () => root.unmount())
      window.history.replaceState(null, '', '/')
      vi.unstubAllGlobals()
    }
  },
)
