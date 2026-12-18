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

// Mirror the SDK's entry estimate for display. The builder checks live chain data again.
export function entryFits(
  target: number,
  tip: number | null,
  lead: number | undefined,
  now: number,
  seal: number,
) {
  return tip !== null && lead !== undefined && tip + Math.ceil((seal - now) / 600) + 1 <= target - lead
}
type WalletKind = { type: string; network?: string }
export function acceptsSigner(profile: SourceConfig, signer: WalletKind) {
  if (!canWrite(profile, false)) return false
  if (signer.type === 'BTC') {
    return profile.manifest.network === 'Testnet3'
      ? signer.network === 'btcTestnet'
      : signer.network === 'btcTestnet4' || signer.network === 'Testnet4'
  }
  if (signer.type === 'Doge') return signer.network === 'dogeTestnet'
  return ['CKB', 'EVM', 'Nostr'].includes(signer.type)
}

export type Connected = {
  signer: import('@ckb-ccc/core').ccc.Signer
  lockHash: string
  active: () => boolean
}
export async function assertAccount(profile: SourceConfig, account: Connected) {
  const { signer, active, lockHash } = account
  if (!active() || !acceptsSigner(profile, signer) || signer.client.addressPrefix !== 'ckt' ||
      !(await signer.isConnected())) throw Error('Reconnect a compatible testnet wallet')
  const { script } = await signer.getRecommendedAddressObj()
  if (!active() || script.hash() !== lockHash) throw Error('Wallet account changed')
  return script
}

// Recheck the original SDK entry margin after a long wallet prompt.
export function assertTicketWindow(window: {deadline:number;seal:number;lead:number;target:number}, now:number, tip:number) {
  if (now+60>=window.deadline || !entryFits(window.target,tip,window.lead,now,window.seal))
    throw Error('The betting window closed while signing. No bet was sent.')
}