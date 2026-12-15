import type { SourceConfig } from './data/networks.ts'
export function canWrite(profile: SourceConfig | undefined, stale: boolean): profile is SourceConfig {
  return (
    !!profile &&
    !profile.mainnet &&
    (profile.manifest.network === 'Testnet3' || profile.manifest.network === 'Testnet4') &&
    !!profile.manifest.deployment &&
    !stale
  )
}
export function checkWalletNetwork(profile: SourceConfig, chain: string | undefined) {
  const { network } = profile.manifest
  if (!profile.mainnet && network === 'Testnet3' && chain === 'BITCOIN_TESTNET') return 'btcTestnet'
  if (!profile.mainnet && network === 'Testnet4' && chain === 'BITCOIN_TESTNET4') return 'btcTestnet4'
  throw Error('UniSat network does not match ' + network)
}
export function stakeAmount(value: string) {
  const m = /^(0|[1-9][0-9]{0,11})(?:\.([0-9]{1,8}))?$/.exec(value)
  if (!m) throw Error('Invalid CKB amount')
  const n = BigInt(m[1]) * 100000000n + BigInt((m[2] ?? '').padEnd(8, '0'))
  if (n <= 0n || n > 0xffffffffffffffffn) throw Error('Invalid CKB amount')
  return n
}
