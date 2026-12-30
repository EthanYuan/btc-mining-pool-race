import { expect, it, vi } from 'vitest'
import { enterPlayground, leavePlayground, loadSource } from './mode.ts'

it('6.3: only an explicit Playground link loads examples, even if the operator is offline', async () => {
  const load = vi.fn(() => import('../data/sample/index.ts'))
  for (const url of [
    '',
    '?replay=normal&step=settled',
    '?race=1048',
    '?mode=demo',
    '?mode=testnet&replay=tie',
  ]) {
    const source = await loadSource(url, load)
    expect(source.demo).toBeNull()
    expect(source.getSnapshot()).toBeNull()
  }
  expect(load).not.toHaveBeenCalled()
  const connect = vi.fn(() => import('../data/testnet.ts'))
  const source = await loadSource('?mode=playground&replay=normal&step=await-target', load, connect)
  expect(connect).not.toHaveBeenCalled()
  expect(source.demo?.playback.getFeed().view.stage).toBe('watch')
  expect(load).toHaveBeenCalledOnce()
})
it('keeps the live page and event, discards sample selections and never accepts an external return URL', () => {
  const url = enterPlayground('zh-CN', 'bets', 810)
  expect(new URLSearchParams(url).get('race')).toBeNull()
  const result = leavePlayground(url + '&replay=normal&race=1048&step=paid', 'en')
  expect(result).toBe('?lang=en&view=bets&race=810')
  expect(leavePlayground('?return=https://example.com&fromView=//example.com&fromRace=-1', 'zh-CN')).toBe(
    '?lang=zh-CN',
  )
})
