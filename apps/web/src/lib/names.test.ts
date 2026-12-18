import { expect, it } from 'vitest'
import { time } from './names.ts'
import { timeFormats } from './format.ts'

const t = Date.parse('2026-12-16T03:54:06Z') / 1000
it('R-92: keeps the deadline instant and follows the browser time zone, not the language', () => {
  for (const zh of [true, false]) {
    expect(time(t, zh, true, 'Asia/Shanghai')).toMatch(/^(?=.*11:54:06)(?=.*GMT\+8)/)
    expect(time(t, zh, true, 'UTC')).toMatch(/^(?=.*03:54:06)(?=.*GMT(?![+-]))/)
    expect(time(t, zh, false, 'Asia/Kathmandu')).toMatch(/^(?=.*09:39)(?=.*GMT\+5:45)/)
  }
  expect(time(t, true, true, 'America/Los_Angeles')).toMatch(/^(?=.*12月15日.*19:54:06)(?=.*GMT-8)/)
  expect(timeFormats('en-GB', 'Asia/Shanghai').time(t)).toMatch(/11:54.*GMT\+8/)
  expect(time(t, false)).toBe(time(t, false, true, Intl.DateTimeFormat().resolvedOptions().timeZone))
})
