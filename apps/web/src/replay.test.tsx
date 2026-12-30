import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from './App.tsx'
import { restoreReplay, locateStep } from './lib/replay.ts'
import { copies, languages } from './copy/index.ts'
import { source, playback as p, reportFor, observerExample } from './demo-test.tsx'
import { SCENARIOS } from './data/sample/scenarios.ts'

const step = (id: string, key: string) =>
  SCENARIOS.find((s) => s.id === id)!.steps.find((x) => x.id === key)!.view
afterEach(() => {
  p.selectScenario('normal')
  vi.unstubAllGlobals()
})
describe.each(languages)('6.3: %s replay and lobby', (lang) => {
  const t = copies[lang]
  function render(replay = false) {
    vi.stubGlobal('location', { search: '?lang=' + lang + (replay ? '&replay=1' : '') })
    return renderToStaticMarkup(<App source={source} />)
  }
  it('6.3: shows a direct replay trigger and keeps scenario controls out of the lobby', () => {
    const html = render()
    expect(html).toContain('data-replay-trigger')
    expect(html).not.toContain('data-scenario=')
    expect(html).toContain(t.reportEmpty)
    expect(html).toContain(t.reportExample)
    expect(html).toContain(t.placesLeft)
    expect(html.indexOf(t.omissionRate)).toBeLessThan(html.indexOf(t.preview))
    expect(html).not.toContain('12.5%')
  })
  it('6.3: exposes each story, step, and its current selection', () => {
    for (const scenario of p.getPlayback().scenarios) {
      p.selectScenario(scenario.id)
      p.goTo(scenario.steps.length - 1)
      const html = render(true)
      expect(html.match(/data-scenario=/g)).toHaveLength(SCENARIOS.length)
      expect(html.match(/data-step=/g)).toHaveLength(scenario.steps.length)
      expect(html).toContain('aria-current="step"')
      for (const { id } of scenario.steps) {
        const label = t.stepNames[id as keyof typeof t.stepNames]
        expect(label).toBeTruthy()
        expect(html).toContain(label)
      }
    }
  })
  it('4.8, R-68, R-71, R-76: links the simulated operator to the scoped, read-only example only in replay', () => {
    const html = render(true)
    expect(html).toContain('12.5%')
    expect(html).toContain('1 / 8')
    expect(html).toContain(t.reportExample)
    expect(html).toContain(t.sealedPeriods)
    expect(html).not.toContain(t.reportEmpty)
  })
  it('4.3: shows the deadline while waiting for the actual seal', () => {
    const s = p.getPlayback().scenarios.find((s) => s.id === 'normal')!
    p.goTo(s.steps.findIndex((x) => x.id === 'seal-ready'))
    expect(p.getFeed().view.sealedAt).toBeUndefined()
    expect(render(true)).toContain(t.freezePending.text)
    p.next()
    expect(render(true)).toContain(t.frozen)
  })
})
it('4.3, 4.7: a late bet stays out, even if signed before cutoff', () => {
  const pending = step('late', 'reconcile')
  expect(pending.entries).toHaveLength(3)
  expect(pending.outside).toMatchObject([{ reason: 'late', state: 'excluded', stake: 300 }])
  expect(step('late', 'seal-ready').outside[0].state).toBe('returnable')
  const paid = step('late', 'paid')
  expect(paid.outside[0].state).toBe('returned')
  expect(paid.fresh).toBe(1800)
  expect(paid.fee).toBe(54)
})
it('R-68: five equally early bets competing for three places leave two refundable bets', () => {
  const r = step('tie', 'sealed')
  expect(r.entries.length).toBe(r.maxBets)
  expect(r.maxBets).toBe(3)
  expect(r.outside).toHaveLength(2)
  expect(r.outside.every((b) => b.reason === 'tie' && b.state === 'returnable')).toBe(true)
  expect(step('tie', 'paid').outside.every((b) => b.state === 'returned')).toBe(true)
})

it('4.8: a matching lock on a different network or a different operator has no report', () => {
  const { operator, genesis } = observerExample
  expect(reportFor({ observerIdentity: { operator: 'other', genesis } })).toBeNull()
  expect(reportFor({ observerIdentity: { operator, genesis: 'other' } })).toBeNull()
  expect(reportFor({})).toBeNull()
  expect(reportFor({ observerIdentity: { operator, genesis } })?.summary).toMatchObject({
    missed: 1,
    expected: 8,
    sealed: 2,
    unsealed: 1,
    tie_excess: 2,
    late: 1,
  })
})

it('6.3: shareable links select the exact named step and cannot address an unknown story', () => {
  restoreReplay('?replay=operator-offline&step=sealed', p)
  expect(p.getPlayback().scenarioId).toBe('operator-offline')
  expect(p.getFeed().view.outside[0].state).toBe('returnable')
  restoreReplay('?replay=not-a-scenario', p)
  expect(p.getPlayback().scenarioId).toBe('operator-offline')
  restoreReplay('?replay=late&step=made-up', p)
  expect(p.getPlayback().stepIndex).toBe(0)
  for (const s of p.getPlayback().scenarios) expect(locateStep(s)).toBeGreaterThan(0)
})
