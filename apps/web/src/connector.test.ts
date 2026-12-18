import { it, expect, vi } from 'vitest'
import { selectNetwork } from './data/networks.ts'
import { acceptsSigner, assertAccount } from './wallet.ts'

const live = (key: string) => {
  const profile = selectNetwork('?network=' + key)
  return { ...profile, manifest: { ...profile.manifest, deployment: {} as never } }
}
const t3 = live('testnet3'), t4 = live('testnet')

it('R-92: shows CCC testnet signers without restricting the wallet brand', () => {
  for (const type of ['CKB', 'Nostr', 'EVM']) expect(acceptsSigner(t3, { type })).toBe(true)
  expect(acceptsSigner(t3, { type: 'Doge', network: 'dogeTestnet' })).toBe(true)
  expect(acceptsSigner(t3, { type: 'Doge', network: 'doge' })).toBe(false)
  for (const network of ['btc', 'btcSignet', 'btcTestnet', 'btcTestnet4', 'Testnet4', undefined]) {
    expect(acceptsSigner(t3, { type: 'BTC', network })).toBe(network === 'btcTestnet')
    expect(acceptsSigner(t4, { type: 'BTC', network })).toBe(['btcTestnet4', 'Testnet4'].includes(network ?? ''))
  }
  expect(acceptsSigner(live('mainnet'), { type: 'CKB' })).toBe(false)
  expect(acceptsSigner(selectNetwork(''), { type: 'EVM' })).toBe(false)
})
it('R-92: rejects a disconnected, switched or replaced wallet before dispatch', async () => {
  const account = vi.fn(async () => ({ script: { hash: (): string => 'lock-A' } }))
  const s = { type: 'CKB', client: { addressPrefix: 'ckt' }, getRecommendedAddressObj: account,
    isConnected: async () => true }
  const check = (changes: object, active = true) => assertAccount(t3, {
    signer: { ...s, ...changes } as never, lockHash: 'lock-A', active: () => active,
  })
  await check({})
  await expect(check({ client: { addressPrefix: 'ckb' } })).rejects.toThrow()
  await expect(check({ isConnected: async () => false })).rejects.toThrow()
  await expect(check({ type: 'BTC', network: 'btcTestnet4' })).rejects.toThrow()
  await expect(check({}, false)).rejects.toThrow()
  account.mockResolvedValueOnce({ script: { hash: () => 'lock-B' } })
  await expect(check({})).rejects.toThrow()
})
it('R-92: aborts if an account disappears during the address read', async () => {
  let active = true
  const s = { type: 'CKB', client: { addressPrefix: 'ckt' }, isConnected: async () => true,
    getRecommendedAddressObj: async () => { active = false; return { script: { hash: () => 'ok' } } } }
  await expect(assertAccount(t3, { signer: s as never, lockHash: 'ok', active: () => active })).rejects.toThrow()
})
