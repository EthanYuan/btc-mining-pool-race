// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { Races } from '../components/LiveRounds.tsx'
import { Wallet, type SelectedWallet } from '../walletContext.ts'
import { readSnapshot } from './feed.ts'
import { connectNetwork } from './testnet.ts'
import { at, base, bet, hash, live, lockHash, page, point, pool, round } from './feedFixtures.ts'

function race(id: string, size: number, event: number) {
  return {
    ...round, pool: id, event, height: 840020, openingRef: point, termsHash: hash('c'), mappingBytes: '0x51',
    terms: { ...round.terms, leadBlocks: 6, poolCount: size, maxBets: 2000 },
    groups: Array.from({ length: size }, (_, i) => ({
      name: 'Group ' + (i + 1), members: [{ script: '0x' + (i + 32).toString(16) }],
    })),
    stakes: [...Array<string>(size - 1).fill('0'), round.fresh],
  }
}

it('R-94: the camera follows the current period and wallet without editing the ticket', async () => {
  const second = hash('d')
  const items = [race(pool, 32, 1), race(second, 4, 2)]
  const data = readSnapshot({ ...live, now: 100, deployment: { pools: [pool, second] },
    lobby: items, rounds: { ...page, items } })
  const raw = connectNetwork('?network=testnet3')
  const source = {
    ...raw,
    profile: { ...raw.profile!, manifest: { ...raw.profile!.manifest, deployment: {} as never } },
    page: vi.fn(async (path: string, cursor: string | null) => {
      const id = path.includes(second) ? second : pool
      const ticket = { ...bet, pool: id, outpoint: hash(cursor ? '9' : '8') + ':0', state: 'included',
        choice: !cursor ? 1 : id === pool ? 31 : 3, lockHash: cursor ? lockHash : hash('7') }
      return { restarted: false, value: { ...base, at, nextCursor: cursor ? null : 'more', items: [ticket] } }
    }),
  }
  const host = document.createElement('div')
  const root = createRoot(host)
  const picks = () => host.querySelectorAll<HTMLButtonElement>('.form-runner')
  const label = () => host.querySelector('.track-camera span')?.textContent
  async function render(lock?: string) {
    const current = lock ? { lockHash: lock, name: 'Fixture', address: 'ckt1test' } as SelectedWallet : undefined
    await act(async () => root.render(
      <Wallet value={{ current, connect: vi.fn() }}>
        <Races data={{...data}} source={source} stale={false} />
      </Wallet>,
    ))
  }
  async function camera(value: string) {
    const select = host.querySelector<HTMLSelectElement>('.track-camera select')!
    await act(async () => {
      select.value = value
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })
  }
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(Error('offline')))
  try {
    await render()
    expect(source.page.mock.calls[0][0]).toContain('&limit=20')
    expect(picks()).toHaveLength(32)
    expect(host.querySelector('.form-runner')?.textContent).toContain('32')
    const toggle = host.querySelector<HTMLButtonElement>('.slip-toggle')!
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    expect(host.querySelectorAll('.book-slip')).toHaveLength(1)
    const pager = () => host.querySelector<HTMLButtonElement>('.round-tickets .feed-pager button')!
    await act(async () => pager().click())
    expect(source.page.mock.calls.at(-1)?.[1]).toBe('more')
    expect(host.querySelector('.ticket-rows .silk')?.textContent).toBe('32')
    await act(async () => pager().click())
    expect(host.querySelector('.ticket-rows .silk')?.textContent).toBe('2')
    await act(async () => toggle.click())
    expect(host.querySelector('.book-slip')).toBeNull()
    await render(lockHash)
    const sort = host.querySelectorAll<HTMLButtonElement>('.field-sort button')
    expect(sort).toHaveLength(2)
    expect(sort[0].getAttribute('aria-pressed')).toBe('true')
    await act(async () => sort[1].click())
    expect(picks()[0].textContent).toContain('#1 ')
    expect(picks()[31].textContent).toContain('#32 ')
    expect(label()).toContain('Mine #32')
    await act(async () => picks()[28].click())
    expect(label()).toContain('Follow #29')
    expect(picks()).toHaveLength(32)
    expect(host.querySelector('.field-choice')?.textContent).toContain('#29')
    expect(host.querySelector('.field-choice code')?.textContent).toBe('0x3c')
    expect(host.querySelector('.live-ticket input')?.getAttribute('inputMode')).toBe('decimal')
    await act(async () => host.querySelector<HTMLButtonElement>('.ticket-min button')!.click())
    const amount = () => host.querySelector<HTMLInputElement>('.live-ticket input')!.value
    const entered = amount()
    expect(entered).not.toBe('')
    await act(async () => sort[0].click())
    expect(picks()[0].textContent).toContain('#32 ')
    expect(picks()[1].textContent).toContain('#1 ')
    expect(host.querySelector('.form-runner[aria-pressed=true]')?.textContent).toContain('#29 ')
    expect(label()).toContain('Follow #29')
    expect(amount()).toBe(entered)
    await camera('wide')
    expect(label()).toBe('Wide')
    await camera('horse-31')
    expect(label()).toContain('#32')
    expect(host.querySelector('.field-choice')?.textContent).toContain('#29')
    await camera('wide')
    await act(async () => host.querySelector<HTMLButtonElement>('.form-runner')!.click())
    expect(label()).toContain('Mine #32')
    expect(host.querySelector('.field-choice')?.textContent).toContain('#32')
    expect(host.querySelector('.form-runner[aria-pressed=true]')?.textContent).toContain('Selected')
    await act(async () => host.querySelector<HTMLButtonElement>('.form-runner')!.click())
    expect(host.querySelector('.live-ticket')).toBeNull()
    expect(host.querySelector<HTMLSelectElement>('.track-camera select')!.value).toBe('auto')
    const reads = source.page.mock.calls.length
    await render(hash('7'))
    expect(source.page).toHaveBeenCalledTimes(reads)
    expect(label()).toContain('Mine #2 ')
    await render()
    expect(label()).not.toContain('Mine')
    await render(lockHash)
    await act(async () => host.querySelectorAll('.pool-letter')[1].closest('button')!.click())
    expect(host.querySelector('.live-ticket')).toBeNull()
    expect(host.querySelector('.field-sort')).toBeNull()
    expect(host.querySelectorAll('.form-runner')).toHaveLength(4)
    expect(host.querySelectorAll('.pick-arrow')).toHaveLength(4)
    expect(host.querySelectorAll('.track-camera')).toHaveLength(1)
    expect(label()).toContain('Mine #4 ')
    for (const [path] of source.page.mock.calls) {
      expect(path).not.toContain(lockHash)
      expect(path).not.toContain(hash('7'))
    }
  } finally {
    await act(async () => root.unmount())
    vi.unstubAllGlobals()
  }
})
