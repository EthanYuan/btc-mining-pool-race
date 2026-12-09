import { it, expect } from 'vitest'
import { selectNetwork, checkNetwork } from './networks.ts'
it('pins both genesis blocks and never uses an endpoint in a link', () => {
  const t = selectNetwork('?feed=https://untrusted&network=testnet'),
    m = selectNetwork('?network=mainnet')
  expect(t.manifest.network).toBe('Testnet4')
  expect(m.manifest.network).toBe('Mainnet')
  expect(t.origin).not.toContain('untrusted')
  const x = {
    network: t.manifest.network,
    genesis: t.manifest.ckbGenesis,
    bitcoinGenesis: t.manifest.bitcoinGenesis,
  }
  expect(() => checkNetwork(t, x)).not.toThrow()
  for (const bad of [{ network: 'wrong' }, { genesis: '0x00' }, { bitcoinGenesis: 'bad' }])
    expect(() => checkNetwork(t, { ...x, ...bad })).toThrow()
  expect(() => checkNetwork(m, x)).toThrow()
})
