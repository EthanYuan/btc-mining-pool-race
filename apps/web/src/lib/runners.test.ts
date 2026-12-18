import { expect, it } from 'vitest'
import { targetMargin } from './runners.ts'

it('R-101: explains the one-satoshi miss in Bitcoin Testnet3 block 5416499', () => {
  const observed = { total: 45731n, groupSats: [0n, 0n, 41157n, 0n], hit: null }
  expect(targetMargin(observed, true)).toBe('命中门槛 41,158 聪（总额的 90%） · 赤焰收到 41,157 聪，差 1 聪')
  expect(targetMargin(observed, false)).toBe('90% threshold 41,158 sat · Ember received 41,157 sat, short by 1 sat')
})

it('R-101: an exact hit, empty match or tie never suggests one losing leader', () => {
  expect(targetMargin({ total: 100n, groupSats: [90n, 0n], hit: 0 }, false)).toBe('90% threshold 90 sat')
  expect(targetMargin({ total: 45731n, groupSats: [0n, 41158n], hit: 1 }, true)).toBe('命中门槛 41,158 聪（总额的 90%）')
  expect(targetMargin({ total: 7n, groupSats: [1n, 1n], hit: null }, false)).toBe('90% threshold 7 sat')
  expect(targetMargin({ total: 5n, groupSats: [0n, 0n], hit: null }, true)).toContain('均未收到')
  expect(targetMargin({ total: 0n, groupSats: [0n, 0n], hit: null }, true)).toBe('本块奖励为零')
})
