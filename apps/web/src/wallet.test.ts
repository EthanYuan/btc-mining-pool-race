import { it, expect } from 'vitest'
import { stakeAmount, checkWalletNetwork, canWrite } from './wallet.ts'
import { selectNetwork } from './data/networks.ts'
it('never prompts a wallet for an absent deployment, stale feed or mainnet', () => {
  const t = selectNetwork(''),
    m = selectNetwork('?network=mainnet')
  for (const p of [t, m, undefined]) expect(canWrite(p, false)).toBe(false)
  expect(canWrite({ ...t, manifest: { ...t.manifest, deployment: {} as never } }, true)).toBe(false)
  expect(() => checkWalletNetwork('BITCOIN_TESTNET')).toThrow()
  expect(() => checkWalletNetwork('BITCOIN_MAINNET')).toThrow()
  expect(() => checkWalletNetwork('BITCOIN_TESTNET4')).not.toThrow()
})
it('parses a stake without floating point rounding or unit ambiguity', () => {
  expect(stakeAmount('300.00000001')).toBe(30000000001n)
  for (const x of ['', '1.000000001', '-1', '1e3', '0', '1,000', ' 300', '999999999999'])
    expect(() => stakeAmount(x)).toThrow()
})
