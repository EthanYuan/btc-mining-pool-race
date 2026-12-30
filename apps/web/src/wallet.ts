import type { SourceConfig } from './data/networks.ts'
export function canWrite(profile: SourceConfig | undefined, stale: boolean) {
  return (
    !!profile &&
    !profile.mainnet &&
    profile.manifest.network === 'Testnet4' &&
    !!profile.manifest.deployment &&
    !stale
  )
}
export function checkWalletNetwork(network: string | undefined) {
  if (network !== 'BITCOIN_TESTNET4') throw Error('Switch UniSat to Bitcoin Testnet4')
}
export function stakeAmount(value: string) {
  const m = /^(0|[1-9][0-9]{0,11})(?:\.([0-9]{1,8}))?$/.exec(value)
  if (!m) throw Error('Invalid CKB amount')
  const n = BigInt(m[1]) * 100000000n + BigInt((m[2] ?? '').padEnd(8, '0'))
  if (n <= 0n || n > 0xffffffffffffffffn) throw Error('Invalid CKB amount')
  return n
}
