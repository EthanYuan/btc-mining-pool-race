import { afterEach, expect, it, vi } from 'vitest'
import { loadSource, liveSearch } from './mode.ts'

afterEach(() => vi.unstubAllEnvs())

it('6.3: a production build cannot load a practice source, even via a replay link', async () => {
  vi.stubEnv('DEV', false)
  const source = await loadSource('?network=testnet3&mode=playground&replay=normal&step=settled')
  expect(source.kind).toBe('testnet')
  expect(source.demo).toBeNull()
})

it.each(['testnet', 'testnet3', 'mainnet'])('6.3: a retired link opens only the selected %s lobby', (network) => {
  const url = '?mode=playground&network=' + network + '&lang=zh-CN&view=bets&race=1048&replay=tie&step=sealed&pool=old&period=8'
  expect(liveSearch(url)).toBe('?network=' + network + '&lang=zh-CN')
})

it('6.3: an old practice URL without a network goes to Testnet3 and never carries an action', () => {
  expect(liveSearch('?mode=playground&race=1048&lang=en')).toBe('?network=testnet3&lang=en')
  expect(liveSearch('?mode=live&mode=playground&return=https://example.com')).toBe('?network=testnet3')
})

it('6.3: ordinary live links keep their pool and period untouched', () => {
  const search = '?network=testnet3&lang=en&pool=0xabc&period=3'
  expect(liveSearch(search)).toBe(search)
  expect(liveSearch('')).toBe('')
})
