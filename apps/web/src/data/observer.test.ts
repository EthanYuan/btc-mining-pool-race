import { expect, test } from 'vitest'
import { ratio, readObserver } from './observer.ts'
const h = '0x' + '1'.repeat(64),
  pool = '0x' + '2'.repeat(64)
const scope = { genesis: h, operator: h, pools: [pool], network: 'Testnet3', now: 2000 }
const good = {
  ...scope,
  schema: 1,
  anchor: h,
  sample: false,
  height: 12,
  timestamp: 1800,
  sealed: 1,
  unsealed: 0,
  pending: 0,
  missed: 0,
  expected: 3,
  early: { missed: 0, expected: 2 },
  periods: [
    {
      pool,
      period: '1',
      share: '0',
      open: h,
      ckb: [{ tx: h, fee: '1123' }],
      btc: null,
      settlement: null,
      status: 'sealed',
    },
  ],
}
test('R-135 missing samples and tiny non-zero rates stay distinct', () => {
  expect(ratio(0, 0)).toBe('—')
  expect(ratio(1, 200000)).toBe('<0.01%')
})
test('R-135 never accept sample, stale, partial or unrelated reports', () => {
  expect(readObserver(good, scope).expected).toBe(3)
  for (const patch of [
    { sample: true },
    { periods: [] },
    { periods: [{ ...good.periods[0], btc: { tx: h, fee: '-5' } }] },
    { periods: [{ ...good.periods[0], ckb: [{ tx: h, fee: '0.12' }] }] },
    { timestamp: 1 },
    { operator: pool },
    { network: 'Testnet' },
    { pools: [] },
    { missed: 4 },
    { early: { missed: 1, expected: 2 } },
  ])
    expect(() => readObserver({ ...good, ...patch }, scope)).toThrow()
})
