import { describe, expect, it } from 'vitest'
import { poolCode, splitPeriods } from './poolLabels.ts'

const keys = ['a','f','d','e'].map(x => '0x'+x.repeat(64))

describe('R-94: pool identity and period navigation', () => {
  it('keeps the registration order across periods, sorting and additions', () => {
    expect(poolCode(keys[1], keys)).toBe('B')
    expect(poolCode(keys[1], [...keys, 'new'])).toBe('B')
    expect(poolCode(keys[2], keys)).toBe('C')
    const many = Array.from({length: 53},(_,i) => String(i))
    expect(poolCode('25',many)).toBe('Z')
    expect(poolCode('26',many)).toBe('AA')
    expect(poolCode('52',many)).toBe('BA')
    expect(poolCode(keys[3],keys.slice(0,2))).toContain('0x')
  })
  it('keeps an active pool and the same pool with a settled period in different lists', () => {
    const history = {pool:keys[0],period:'1',outcome:'carry'}
    const live = {...history,period:'2',outcome:'waiting'}
    const cancelled = {pool:keys[1],period:'1',outcome:'cancelled'}
    expect(splitPeriods([history,live,cancelled])).toEqual({current:[live],past:[history,cancelled]})
  })
})
