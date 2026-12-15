import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from './App.tsx'
import { RoundHeader } from './components/RoundHeader.tsx'
import { Notice } from './components/Notice.tsx'
import type { RoundView } from './data/index.ts'
import { source, lobby, groups, playback, withDemo } from './demo-test.tsx'
import { SCENARIOS } from './data/sample/scenarios.ts'
import { tick } from './data/sample/market.ts'
import { left, num, pot } from './lib/market.ts'

const noop = () => {}
const render = (r: RoundView) => renderToStaticMarkup(withDemo(<RoundHeader r={r} details={noop} />))
const normal = SCENARIOS.find((s) => s.id === 'normal')!.steps
const view = (id: string) => normal.find((s) => s.id === id)!.view
const open = lobby.find((r) => r.stage === 'betting_open')!
afterEach(() => {
  playback.selectScenario('normal')
  vi.unstubAllGlobals()
})

describe('6.3: movement follows the selected snapshot', () => {
  it('shows the exact pool and remaining window without inventing intermediate amounts', () => {
    const r = tick(open, open.opens + 2700)
    const html = render(r)
    expect(html).toContain('data-stage="betting_open"')
    expect(html).toContain('aria-label="' + left(900) + '"')
    expect(html).toContain('scaleX(0.25)')
    expect(html).toContain(num(pot(r)))
    expect(html).toContain('class="wind"')
    const closed = render(tick(open, open.opens + 3600))
    expect(closed).not.toContain('class="time-rail"')
    expect(closed).toContain('data-stage="collect"')
  })
  it('6.3: uses the same color for the chosen payout group and its ticket', () => {
    const html = renderToStaticMarkup(<App source={source} />)
    const color = '--group:' + groups[0].color
    expect(html.split('class="option-row selected"')[1].split('</button>')[0]).toContain(color)
    expect(html.split('data-ticket=')[1].split('</button>')[0]).toContain(color)
  })
  it('4.3: does not mark a roster frozen when it is only eligible for sealing', () => {
    expect(render(view('seal-ready'))).not.toContain('data-stage="seal"')
    expect(render(view('sealed'))).toContain('data-stage="seal"')
  })
  it('6.3: shows received confirmations only and reserves the finish accent for a settled prize', () => {
    for (const step of ['target-mined', 'depth-reached']) {
      const r = view(step)
      const html = renderToStaticMarkup(withDemo(<Notice r={r} details={noop} open={noop} />))
      expect(html.match(/data-confirmed="true"/g) ?? []).toHaveLength(r.depth)
      expect(html.match(/data-confirmed=/g)).toHaveLength(5)
      expect(render(r)).not.toContain('data-awarded="true"')
    }
    const finals = SCENARIOS.flatMap((s) => s.steps).map((s) => s.view).filter((r) => r.stage === 'settled')
    expect(finals.some((r) => r.outcome === 'prize')).toBe(true)
    for (const r of finals) {
      const page = render(r)
      expect(page.includes('data-awarded="true"')).toBe(r.outcome === 'prize' && r.blocks.at(-1)?.hit != null)
      expect(page).not.toContain('class="wind"')
    }
  })
  it('6.3: offers opt-in playback only inside replay, never on the player page', () => {
    expect(renderToStaticMarkup(<App source={source} />)).not.toContain('data-autoplay=')
    vi.stubGlobal('location', { search: '?replay=normal&lang=zh-CN' })
    const html = renderToStaticMarkup(<App source={source} />)
    expect(html).toContain('data-autoplay="paused"')
    expect(html).toContain('连续播放')
  })
})
