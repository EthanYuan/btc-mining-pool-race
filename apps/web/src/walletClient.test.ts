import { ccc } from '@ckb-ccc/core'
import { expect, it } from 'vitest'
import { isPinnedClient } from './walletClient.ts'

it('R-92: accepts the fee proxy chosen by the CCC provider for the pinned client', () => {
  const pinned = new ccc.ClientPublicTestnet()
  const selected = new (ccc.Proxy.Base(ccc.ClientPublicTestnet))(pinned)
  expect(isPinnedClient(pinned, pinned, pinned)).toBe(true)
  expect(isPinnedClient(selected, selected, pinned)).toBe(true)
})

it('R-92: rejects a stale signer, a different testnet client or mainnet even behind a proxy', () => {
  const pinned = new ccc.ClientPublicTestnet()
  const wrap = ccc.Proxy.Base(ccc.ClientPublicTestnet)
  const selected = new wrap(pinned)
  const wrong = new wrap(new ccc.ClientPublicTestnet())
  const main = new (ccc.Proxy.Base(ccc.ClientPublicMainnet))(new ccc.ClientPublicMainnet())
  expect(isPinnedClient(new wrap(pinned), selected, pinned)).toBe(false)
  expect(isPinnedClient(wrong, wrong, pinned)).toBe(false)
  expect(isPinnedClient(main, main, pinned)).toBe(false)
})
