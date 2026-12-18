import { expect, it } from 'vitest'
import { resolveLanguage, copies } from './index.ts'
it('keeps the language priority URL, stored preference, browser', () => {
  expect(resolveLanguage('?lang=zh-CN', 'en', 'en')).toBe('zh-CN')
  expect(resolveLanguage('?lang=en', 'zh-CN', 'zh')).toBe('en')
  expect(resolveLanguage('?lang=invalid', 'zh-CN', 'en')).toBe('zh-CN')
  expect(resolveLanguage('', null, 'zh-TW')).toBe('zh-CN')
  expect(resolveLanguage('', null, 'fr')).toBe('en')
})
it('3.2, 5.2 and 6.4: explain the game without chain notation on the player surface', () => {
  const t = copies['zh-CN']
  expect(t.tagNote.text).toBe('标签可能变化，以收款地址为准。')
  expect(t.window.text).toContain('只看')
  expect(t.window.text).toContain('本金')
  expect(t.blockExample.text).toMatch(/80%.*92%/)
  expect(t.collectionRule.text).toMatch(/只有主办方.*停止下注.*最早可封盘.*本期.*确认/)
  expect(copies.en.collectionRule.text).toMatch(/cutoff.*earliest seal time.*your round/)
  expect(t.operatorRule.text).toMatch(/主办方.*本池公示费率.*历史奖金.*退款.*免收/)
  expect(t.splitExample.text).toMatch(/2%.*54 CKB/)
  for (const copy of [t, copies.en]) {
    expect(copy.collectionRule.text).not.toMatch(/\d+\s*(minutes|分钟)/)
    expect(copy.operatorRule.text).not.toMatch(/\d+%/)
  }
  expect(t.feeShort.text).toMatch(/未入池.*全额/)
  expect(copies.en.operatorRule.text).toContain('no fee on a rollover or refund')
  expect(t.independent.text).toMatch(/任何人.*交易.*全额.*手续费/)
  expect(copies.en.independent.text).toMatch(/anyone.*transaction.*full.*fee/)
  expect(t.payRule.text).toMatch(/300 CKB.*600 CKB.*三分之一/)
  expect([t.window, t.question, t.payRule, t.tagNote, t.rankRule].map((x) => x.text).join(' ')).not.toMatch(
    /coinbase|脚本|承接|分母|H[ +]|单块|首命中/,
  )
})
it('6.3: both languages explain the same nine checks and fixed target block', () => {
  expect(copies.en.checks).toHaveLength(9)
  expect(copies['zh-CN'].checks.map((r) => r.src)).toEqual(copies.en.checks.map((r) => r.src))
  expect(copies['zh-CN'].window.text).toContain('本期')
  expect(copies.en.window.text).toContain('target block')
  expect(copies['zh-CN'].readyRule.text).toContain('永久')
  expect(copies.en.readyRule.text).toContain('indefinitely')
})

it('R-68, R-73: distinguish same-height exclusions and public omission counts', () => {
  expect(copies['zh-CN'].missRule.text).toMatch(/同一区块.*漏单率.*退款/)
  expect(copies.en.missRule.text).toMatch(/same block.*omission rate.*refund/)
  expect(copies['zh-CN'].reportEmpty).toContain('暂无')
})
