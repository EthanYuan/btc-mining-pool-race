// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { Assistance } from './Assistance.tsx'
import { selectNetwork } from '../data/networks.ts'
import { Wallet } from '../walletContext.ts'
import type { RoundSummary, Snapshot } from '../data/feed.ts'
import manifest from '../../../../deployments/testnet3-v4/testnet3.json'
import config from '../../../../deployments/testnet3-v4/assistance.json'

const observe = vi.hoisted(() => vi.fn())
vi.mock('../assistTransactions.ts', () => ({ observe }))
vi.mock('../copy/index.ts', () => ({ useCopy: () => ({ zh: true }) }))
afterEach(() => { vi.unstubAllGlobals(); observe.mockReset() })

async function panel(median: number, state: string) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  if (state === 'error') observe.mockRejectedValue(new Error('offline'))
  else observe.mockResolvedValue({
    unknown: state === 'unknown',
    state: { tip: 200, proofAt: state === 'proof' ? 100 : undefined, commitment: state },
  })
  const profile = { ...selectNetwork('?network=testnet3'), manifest: { ...manifest, deployment: manifest.deployment as never } }
  const genesis = profile.manifest.ckbGenesis
  const data = { network: 'Testnet3', genesis, status: 'ready', bitcoin: { status: 'ready', height: 200 }, ckb: { medianMs: median * 1000 } } as Snapshot
  const r = {
    phase: 'refundPending', requestAt: 100, count: 5, height: 120, outcome: 'waiting',
    termsHash: 'hash', fresh: 151800000000n, observer: { operator: config.operator, genesis },
    terms: { refundWait: 7200, leadBlocks: 6, resultDepth: 5 },
  } as RoundSummary
  const div = document.createElement('div')
  const root = createRoot(div)
  try {
    await act(async () => {
      root.render(<Wallet value={{ connect: vi.fn() }}><Assistance data={data} r={r} profile={profile} stale={false} /></Wallet>)
    })
    if (median < 7300) {
      await act(async () => { await vi.dynamicImportSettled() })
      expect(observe).toHaveBeenCalled()
    }
    return div.textContent
  } finally {
    await act(async () => root.unmount())
  }
}

it.each(['error', 'unknown', 'pending', 'absent'])('R-113 | no false action during refund wait (%s)', async state => {
  expect(await panel(7299, state)).toBe('')
})
it('R-113 | verified proofs still allow settlement while waiting', async () => {
  expect(await panel(7299, 'proof')).toContain('按证明结算')
})
it('R-113 | the refund becomes actionable at CKB median time without waiting on a proof query', async () => {
  expect(await panel(7300, 'error')).toContain('执行整局退款')
  expect(observe).not.toHaveBeenCalled()
})
