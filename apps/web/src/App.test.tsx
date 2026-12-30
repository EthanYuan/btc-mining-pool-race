import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi, afterEach } from 'vitest'
import App from './App.tsx'
import { GroupInfo } from './components/ui.tsx'
import { copies, languages } from './copy/index.ts'
import { source, playback as control, groups, lobby, withDemo } from './demo-test.tsx'

describe.each(languages)('6.3: player page %s', (lang) => {
  afterEach(() => {
    control.restart()
    vi.unstubAllGlobals()
  })
  it('R-94: the Playground schedule labels every visible Bitcoin target', () => {
    vi.stubGlobal('location', { search: '?lang=' + lang })
    const view = renderToStaticMarkup(<App source={source} />)
    const cards = view.split('class="room"').slice(1)
    expect(cards.length).toBeGreaterThan(0)
    for (const part of cards) {
      const card = part.split('</button>')[0]
      const item = lobby.find((x) => card.includes('data-id="' + x.event + '"'))
      expect(item).toBeDefined()
      expect(card).toContain(copies[lang].zh ? 'BTC 目标' : 'BTC target')
      expect(card).toContain('#' + item!.height.toLocaleString('en-US'))
    }
  })
  it('starts in the lobby with a labelled, address-first ticket', () => {
    vi.stubGlobal('location', { search: '?lang=' + lang })
    const page = renderToStaticMarkup(<App source={source} />)
    expect(page).toContain(copies[lang].preview)
    const address = groups[0].members[0].address.slice(0, 8)
    const ticket = page.split('data-ticket=')[1].split('</button>')[0]
    for (const section of [page, ticket]) {
      expect(section).toContain(address)
      expect(section).toContain(groups[0].name)
      expect(section.indexOf(address)).toBeLessThan(section.indexOf(groups[0].name))
    }
    expect(page).toContain('Testnet4')
    expect(page).not.toContain('<select')
  })
  it.each(
    control.getPlayback().scenarios.flatMap((s) => s.steps.map((step, i) => [s.id, step.id, i] as const)),
  )('replays %s / %s without losing the selected language', (id, _, i) => {
    control.selectScenario(id)
    control.goTo(i)
    vi.stubGlobal('location', { search: '?replay=1&lang=' + lang })
    const { view } = control.getFeed()
    const html = renderToStaticMarkup(<App source={source} />)
    expect(html).toContain(copies[lang].stage[view.stage])
    expect(html).toContain(copies[lang].sample)
    expect(html.includes('data-ticket=')).toBe(view.stage === 'betting_open')
    if (view.stage === 'watch') expect(html).toContain(copies[lang].waiting.text)
    if (view.stage === 'settled') expect(html).toContain(copies[lang].confirmed)
  })
})

it('3.1: shows every payout address before the reference label in the details and review', () => {
  const index = groups.findIndex((group) => group.members.length > 1)
  const group = groups[index]
  const details = renderToStaticMarkup(withDemo(<GroupInfo index={index} />))
  expect(details).toContain(group.name)
  for (const member of group.members) {
    expect(details).toContain(member.address)
    expect(details.indexOf(member.address)).toBeLessThan(details.indexOf(group.name))
  }
})
