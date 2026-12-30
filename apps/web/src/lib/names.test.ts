import { expect, it } from 'vitest'
import { time } from './names.ts'
import { timeFormats } from './format.ts'

const t = Date.parse('2026-12-16T03:54:06Z') / 1000
// ICU versions differ on whether shortOffset spells out the UTC offset.
const utc = /^(?=.*03:54:06)(?=.*GMT(?:[+-]0{1,2}(?::00)?)?(?![+\d:-]))/
it('R-92: accepts only zero offsets for the UTC deadline', () => {
  for (const zone of ['GMT', 'GMT+0', 'GMT+00:00'])
    expect(zone + ' 03:54:06').toMatch(utc)
  for (const zone of ['GMT-8', 'GMT+8', 'GMT+01', 'GMT+0:30'])
    expect(zone + ' 03:54:06').not.toMatch(utc)
})
it('R-92: keeps the deadline instant and follows the browser time zone, not the language', () => {
  for (const zh of [true, false]) {
    expect(time(t, zh, true, 'Asia/Shanghai')).toMatch(/^(?=.*11:54:06)(?=.*GMT\+8)/)
    expect(time(t, zh, true, 'UTC')).toMatch(utc)
    expect(time(t, zh, false, 'Asia/Kathmandu')).toMatch(/^(?=.*09:39)(?=.*GMT\+5:45)/)
  }
  expect(time(t, true, true, 'America/Los_Angeles')).toMatch(/^(?=.*12月15日.*19:54:06)(?=.*GMT-8)/)
  expect(timeFormats('en-GB', 'Asia/Shanghai').time(t)).toMatch(/11:54.*GMT\+8/)
  expect(time(t, false)).toBe(time(t, false, true, Intl.DateTimeFormat().resolvedOptions().timeZone))
})
