import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from './App.tsx'
import { copies, languages } from './copy/index.ts'
import { Schedule } from './components/RoundHeader.tsx'
import { withDemo, source as demoSource, lobby } from './demo-test.tsx'
import { createDemoSource } from './data/sample/index.ts'
import { connectNetwork, testnet } from './data/testnet.ts'
import { restoreReplay } from './lib/replay.ts'

afterEach(() => vi.unstubAllGlobals())

describe.each(languages)('6.3: player data isolation (%s)', (lang) => {
  const t = copies[lang]
  const search = '?lang=' + lang + '&race=1048&replay=normal&step=await-target&mode=demo'
  it('keeps the demo interactive without a wallet or backend', () => {
    const source = createDemoSource()
    vi.stubGlobal('location', { search })
    restoreReplay(search, source.demo.playback)
    const html = renderToStaticMarkup(<App source={source} />)
    expect(html).toContain(t.waiting.text)
    expect(html.match(/data-scenario=/g)).toHaveLength(13)
    expect(html).toContain('data-autoplay')
    expect(createDemoSource().demo.playback.getPlayback().stepIndex).toBe(0)
  })
  it('never restores a demo from query parameters when testnet is disconnected', () => {
    vi.stubGlobal('location', { search })
    expect(testnet.demo).toBeNull()
    const html = renderToStaticMarkup(
      <App source={{ ...testnet, getSnapshot: () => ({ status: 'offline', data: null }) }} />,
    )
    expect(html).toContain(t.disconnected)
    expect(html).not.toContain('#1048')
    expect(html).toContain(t.feed.retry)
    expect(html).not.toContain(t.playground)
    expect(html).not.toContain('mode=playground')
    expect(html).not.toContain('data-replay-trigger')
    expect(html).not.toContain('data-ticket')
    expect(html).not.toContain(t.reportExample)
  })
  it.each(['testnet', 'testnet3', 'mainnet'])('6.3: hides practice navigation on %s', (network) => {
    const search = '?lang=' + lang + '&network=' + network
    vi.stubGlobal('location', { search })
    const html = renderToStaticMarkup(<App source={connectNetwork(search)} />)
    expect(html).toContain(`<option value="${network}" selected=""`)
    expect(html).toContain(t.feed.retry)
    expect(html).not.toContain(t.playground)
    expect(html).not.toContain('mode=playground')
  })
  it('6.3: opens a direct practice link offline with a return to Testnet3', async () => {
    const search = '?mode=playground&network=testnet3&lang=' + lang
    vi.stubGlobal('location', { search })
    const request = vi.fn()
    vi.stubGlobal('fetch', request)
    const { loadSource } = await import('./lib/mode.ts')
    const source = await loadSource(search)
    const off = source.subscribe(() => {})
    const html = renderToStaticMarkup(<App source={source} />)
    expect(html).toContain(t.virtual)
    expect(html).toContain(t.leave)
    expect(html).toContain(`href="?lang=${lang}&amp;network=testnet3"`)
    off()
    expect(request).not.toHaveBeenCalled()
  })
})

it('6.3: the schedule follows the practice roster and resets without changing the original lobby', () => {
  const game = demoSource.demo.playRound(lobby[0], 0, 60000000000n)!
  const settled = game.steps.at(-1)!.view
  const show = (practice?: typeof settled) =>
    renderToStaticMarkup(
      withDemo(<Schedule r={practice ?? lobby[0]} now={lobby[0].now} pick={() => {}} practice={practice} />),
    )
      .split('class="room"')[1]
      .split('</button>')[0]
  expect(show(settled)).toContain('129,000 CKB')
  expect(show(settled)).toContain('status settled')
  expect(show()).toContain('128,400 CKB')
  expect(show()).toContain('status betting_open')
})
