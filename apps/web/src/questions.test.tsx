import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from './App.tsx'
import { RaceQuestions } from './components/RaceQuestions.tsx'
import { copies, CopyContext, languages } from './copy/index.ts'
import { source as practice } from './demo-test.tsx'
import { testnet } from './data/testnet.ts'

afterEach(() => vi.unstubAllGlobals())

describe.each(languages)('race questions in %s', (lang) => {
  it.each(['playground', 'testnet', 'mainnet'])('has one labelled entry and starts closed on %s', (mode) => {
    vi.stubGlobal('location', { search: '?lang=' + lang + '&network=' + mode })
    const source = mode === 'playground' ? practice : {
      ...testnet, profile: { ...testnet.profile!, mainnet: mode === 'mainnet' },
      getSnapshot: () => ({ status: 'offline' as const, data: null }),
    }
    const html = renderToStaticMarkup(<App source={source} />)
    expect(html.match(/class="questions-trigger"/g)).toHaveLength(1)
    expect(html).toContain(lang === 'en' ? 'Q&amp;A' : '玩法问答')
    expect(html).not.toContain('<dialog')
  })
  it('can read the rules without a player source or a connected network', () => {
    const t = copies[lang]
    const html = renderToStaticMarkup(<CopyContext value={t}><RaceQuestions close={() => {}} /></CopyContext>)
    expect(html.match(/<details/g)?.length).toBeGreaterThanOrEqual(7)
    expect(html).not.toContain('<details open')
    expect(html).not.toContain(t.playground)
    for (const rule of [t.window, t.payRule, t.carryRule, t.collectionRule, t.independent, t.waitRule]) {
      expect(html).toContain(rule.text)
    }
    expect(html).toContain(lang === 'en' ? 'lock hash' : 'lock 哈希')
  })
})
