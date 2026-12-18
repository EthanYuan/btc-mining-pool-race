import { afterEach, expect, it, vi } from 'vitest'
import { ccc } from '@ckb-ccc/core'
import { commitmentScript } from '../../../race-sdk/dist/index.js'
import { pending } from './assistBitcoin.ts'

const ref = {
  outPoint: { txHash: ccc.hexFrom(new Uint8Array(32)), index: 0 },
  blockHash: ccc.hexFrom(new Uint8Array(32)),
}
afterEach(() => vi.unstubAllGlobals())
it('R-104 a pending commitment suppresses duplicate payment even if it is not the first output', async () => {
  const txid = 'a'.repeat(64)
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json([txid]))
    .mockResolvedValueOnce(
      Response.json({ txid, vout: [{ scriptpubkey: '00' }, { scriptpubkey: commitmentScript(ref).slice(2) }] }),
    )
  vi.stubGlobal('fetch', fetch)
  expect(await pending(ref)).toBe(true)
})
it('R-104 never treats unavailable or incomplete mempool replies as clearance', async () => {
  for (const data of [null, ['bad'], Array(121).fill('b'.repeat(64))]) {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json(data)),
    )
    await expect(pending(ref)).rejects.toThrow('Mempool unavailable')
  }
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json([])),
  )
  expect(await pending(ref)).toBe(false)
})
