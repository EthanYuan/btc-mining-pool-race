import { expect, it } from 'vitest'
import { actions, refundStage, checkRound, checkFunding, type Situation } from './assist.ts'

const base: Situation = {
  phase: 'open',
  count: 1,
  median: 1000,
  seal: 1000,
  request: 3000,
  refund: 4000,
  tip: 90,
  last: 94,
  depth: 105,
}
const plan = (patch: Partial<Situation>) => actions({ ...base, ...patch })
it('R-17 never freezes an empty or premature roster', () => {
  expect(plan({ count: 0 })).toEqual([])
  expect(plan({ median: 999 })).toEqual([])
  expect(plan({})).toEqual([{ kind: 'seal', highlight: false }])
  expect(plan({ median: 1300 })[0]?.highlight).toBe(true)
})
it('R-104 requires confirmed seal, a checked clear window and at least one block left', () => {
  const p = { phase: 'sealed', confirmedAt: 990, commitment: 'absent' } as const
  for (const patch of [
    { confirmedAt: undefined },
    { commitment: 'pending' as const },
    { commitment: 'confirmed' as const },
    { commitment: undefined },
    { tip: 94 },
  ]) {
    expect(plan({ ...p, ...patch })).toEqual([])
  }
  expect(plan(p)[0]?.highlight).toBe(false)
  expect(plan({ ...p, tip: 91 })[0]?.highlight).toBe(true)
  expect(plan({ ...p, median: 1290 })[0]?.highlight).toBe(true)
})
it('R-104 settlement needs both proofs, can race refund, and suppresses redundant requests', () => {
  const p = { phase: 'sealed', tip: 105, median: 3300 } as const
  expect(plan(p)).toEqual([{ kind: 'request', highlight: true }])
  expect(plan({ ...p, median: 2999 })).toEqual([])
  expect(plan({ ...p, proofAt: 3000 })).toEqual([{ kind: 'settle', highlight: false }])
  const w = { ...p, phase: 'refundPending', proofAt: 3000 } as const
  expect(plan({ ...w, median: 3999 })).toHaveLength(1)
  expect(plan({ ...w, median: 4300 })).toEqual([
    { kind: 'settle', highlight: true },
    { kind: 'refund', highlight: true },
  ])
  expect(plan({ ...w, median: 4000, tip: 104 })).toEqual([{ kind: 'refund', highlight: false }])
  expect(plan({ ...w, refund: null, tip: 104 })).toEqual([])
})
it('R-92 rejects a substituted round or wallet-funded changes beyond the fee', () => {
  const expected = { pool: 'p', period: '1', terms: 'h', phase: 2, count: 5 }
  checkRound(expected, expected)
  for (const patch of [{ pool: 'q' }, { period: '2' }, { terms: 'x' }, { phase: 1 }, { count: 4 }])
    expect(() => checkRound(expected, { ...expected, ...patch })).toThrow()
  checkFunding(1000n, 1000n, 1000n, true)
  for (const args of [
    [1n, 2n, 2n, true],
    [1000001n, 1000001n, 1000001n, true],
    [1n, 1n, 1n, false],
    [1n, 1n, 2n, true],
  ] as const)
    expect(() => checkFunding(args[0], args[1], args[2], args[3])).toThrow()
})
it('R-113 distinguishes waiting from executable refunds using CKB median time', () => {
  expect(refundStage(100, 20, 119999)).toBe('refundWaiting')
  expect(refundStage(100, 20, 120000)).toBe('refundDue')
  expect(refundStage(null, 20, 120000)).toBe('pending')
  expect(refundStage(100, 20)).toBe('pending')
})
