import { describe, expect, it } from 'vitest'
import { copies, languages } from './index.ts'
import { SCENARIOS } from '../data/sample/scenarios.ts'
import type { RuleText } from './rule.ts'
function rules(node: unknown): RuleText[] {
  if (!node || typeof node !== 'object') return []
  if ('src' in node && 'text' in node) return [node as RuleText]
  return Object.values(node).flatMap(rules)
}
describe.each(languages)('copy (%s)', (lang) => {
  const t = copies[lang]
  it('names every scenario and step', () => {
    for (const s of SCENARIOS) {
      expect(t.scenarios[s.id as keyof typeof t.scenarios]).toBeTruthy()
      for (const r of s.steps) expect(t.stage[r.view.stage]).toBeTruthy()
    }
  })
  it('6.3: rules are bilingual and carry matching sources', () => {
    const list = rules(t)
    expect(list.length).toBeGreaterThan(25)
    expect(list.map((r) => r.src)).toEqual(rules(copies.en).map((r) => r.src))
    for (const r of list) {
      expect(r.src).toMatch(/^\d+/)
      expect(r.text.trim()).not.toBe('')
      if (lang === 'zh-CN') expect(r.text).toMatch(/\p{Script=Han}/u)
    }
  })
})
