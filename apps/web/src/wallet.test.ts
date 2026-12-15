import { it, expect } from 'vitest'
import { stakeAmount, checkWalletNetwork, canWrite } from './wallet.ts'
import { selectNetwork } from './data/networks.ts'
it('never prompts a wallet for an absent deployment, stale feed or mainnet', () => {
  const t = selectNetwork(''),
    m = selectNetwork('?network=mainnet')
  for (const p of [t, m, undefined]) expect(canWrite(p, false)).toBe(false)
  expect(canWrite({ ...t, manifest: { ...t.manifest, deployment: {} as never } }, true)).toBe(false)
  expect(() => checkWalletNetwork(m, 'BITCOIN_MAINNET')).toThrow()
})
it('R-92: pins the UniSat chain and CCC signer to the selected testnet', () => {
  for (const [search, expected, signer, wrong] of [
    ['?network=testnet3', 'BITCOIN_TESTNET', 'btcTestnet', 'BITCOIN_TESTNET4'],
    ['?network=testnet', 'BITCOIN_TESTNET4', 'btcTestnet4', 'BITCOIN_TESTNET'],
  ]) {
    const source = selectNetwork(search)
    expect(canWrite(source, false)).toBe(false)
    const live = { ...source, manifest: { ...source.manifest, deployment: {} as never } }
    expect(canWrite(live, false)).toBe(true)
    expect(canWrite(live, true)).toBe(false)
    expect(checkWalletNetwork(live, expected)).toBe(signer)
    for (const chain of [undefined, wrong, 'BITCOIN_MAINNET', 'BITCOIN_SIGNET'])
      expect(() => checkWalletNetwork(live, chain)).toThrow()
  }
})
it('parses a stake without floating point rounding or unit ambiguity', () => {
  expect(stakeAmount('300.00000001')).toBe(30000000001n)
  for (const x of ['', '1.000000001', '-1', '1e3', '0', '1,000', ' 300', '999999999999'])
    expect(() => stakeAmount(x)).toThrow()
})
