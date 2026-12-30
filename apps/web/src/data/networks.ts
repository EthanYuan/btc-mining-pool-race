import testnet from '../../../../deployments/testnet.json'
import mainnet from '../../../../deployments/mainnet.json'
export function selectNetwork(search: string) {
  const keys = new URLSearchParams(search).getAll('network')
  return keys.length === 1 && keys[0] === 'mainnet'
    ? { mainnet: true, manifest: mainnet, origin: import.meta.env.VITE_RACE_MAINNET_URL ?? '/mainnet' }
    : { mainnet: false, manifest: testnet, origin: import.meta.env.VITE_RACE_FEED_URL ?? '' }
}
export type SourceConfig = ReturnType<typeof selectNetwork>
export function checkNetwork(source: SourceConfig, value: unknown) {
  const v = value as Record<string, unknown>,
    m = source.manifest
  if (v.network !== m.network || v.genesis !== m.ckbGenesis || v.bitcoinGenesis !== m.bitcoinGenesis)
    throw Error('Wrong network')
}
