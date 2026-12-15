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

it('R-92: routes Testnet3 separately from the default Testnet4 and rejects swapped snapshots', () => {
  const three = selectNetwork('?network=testnet3&feed=https://untrusted')
  const four = selectNetwork('')
  expect(three.manifest.network).toBe('Testnet3')
  expect(four.manifest.network).toBe('Testnet4')
  expect(three.origin).not.toContain('untrusted')
  expect(three.origin).not.toEqual(four.origin)
  const snapshot = {
    network: three.manifest.network,
    genesis: three.manifest.ckbGenesis,
    bitcoinGenesis: three.manifest.bitcoinGenesis,
  }
  expect(snapshot.genesis).toBe(four.manifest.ckbGenesis)
  expect(() => checkNetwork(three, snapshot)).not.toThrow()
  expect(() => checkNetwork(four, snapshot)).toThrow()
  expect(() => checkNetwork(three, { ...snapshot, network: 'Testnet4' })).toThrow()
  expect(() => checkNetwork(three, { ...snapshot, bitcoinGenesis: four.manifest.bitcoinGenesis })).toThrow()
})
