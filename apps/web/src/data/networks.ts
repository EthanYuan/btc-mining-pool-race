import testnet from '../../../../deployments/testnet.json'
import testnet3 from '../../../../deployments/testnet3.json'
import v4 from '../../../../deployments/testnet3-v4/testnet3.json'
import mainnet from '../../../../deployments/mainnet.json'
export function selectNetwork(search: string) {
  const keys = new URLSearchParams(search).getAll('network')
  const key = keys.length === 1 ? keys[0] : null
  if (key === 'mainnet')
    return { key, mainnet: true, manifest: mainnet, origin: import.meta.env.VITE_RACE_MAINNET_URL ?? '/mainnet' }
  if (key === 'testnet3') {
    const manifest = import.meta.env.MODE === 'testnet3-v4' ? v4 : testnet3
    return { key, mainnet: false, manifest, origin: import.meta.env.VITE_RACE_TESTNET3_URL ?? '/testnet3' }
  }
  // Keep existing testnet links and deployments on Testnet4.
  return { key: 'testnet', mainnet: false, manifest: testnet, origin: import.meta.env.VITE_RACE_FEED_URL ?? '' }
}
export type SourceConfig = ReturnType<typeof selectNetwork>
export function checkNetwork(source: SourceConfig, value: unknown) {
  const v = value as Record<string, unknown>,
    m = source.manifest
  if (v.network !== m.network || v.genesis !== m.ckbGenesis || v.bitcoinGenesis !== m.bitcoinGenesis)
    throw Error('Wrong network')
  const expected = m.deployment
  if (expected) {
    const actual = v.deployment as Record<string, unknown> | null
    if (actual?.codeHash !== expected.codeHash || actual.hashType !== expected.hashType ||
        actual.spvTypeHash !== expected.spvTypeHash) throw Error('Wrong deployment')
  }
}
