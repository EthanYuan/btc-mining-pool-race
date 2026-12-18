import { expect, test } from 'vitest'
import { confirmedRefunds } from './observer.ts'

const receipt = {
  open: '0x' + '1'.repeat(64),
  refund: '0x' + '2'.repeat(64),
  close: '0x' + '3'.repeat(64),
  event: 17,
  count: 3,
}
const period = {
  status: 'unsealed' as const,
  open: receipt.open,
  ckb: [receipt.open, receipt.refund, receipt.close].map((tx) => ({ tx, fee: '123' })),
}
test('R-135 list only complete refund records for the same unsealed period', () => {
  expect(confirmedRefunds([period], [receipt])).toEqual([receipt])
  for (const patch of [
    { status: 'sealed' as const },
    { status: 'pending' as const },
    { open: receipt.close },
    { ckb: period.ckb.slice(0, 2) },
    { ckb: [period.ckb[0], period.ckb[2]] },
  ])
    expect(confirmedRefunds([{ ...period, ...patch }], [receipt])).toEqual([])
})
