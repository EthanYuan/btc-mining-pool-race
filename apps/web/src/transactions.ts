import { ccc } from '@ckb-ccc/core'
import { UniSat } from '@ckb-ccc/uni-sat'
import * as race from '../../../race-sdk/dist/index.js'
import testnet4 from '../../../config/feed.example.json'
import testnet3 from '../../../config/feed.testnet3.example.json'
import type { SourceConfig } from './data/networks.ts'
import type { RoundSummary } from './data/feed.ts'
import { canWrite, checkWalletNetwork } from './wallet.ts'

type Provider = ConstructorParameters<typeof UniSat.Signer>[1]
async function session(source: SourceConfig) {
  const profile = source.key === 'testnet3' ? testnet3 : testnet4
  if (!canWrite(source, false) || source.manifest.network !== profile.network)
    throw Error('Expected a configured testnet')
  const provider = (window as Window & { unisat?: Provider }).unisat
  if (!provider?.getChain) throw Error('UniSat required')
  const client = new ccc.ClientPublicTestnet({ url: profile.ckbRpc, fallbacks: [] })
  const btc = new race.BitcoinSource(profile.bitcoinApi)
  const network = async () => {
    const chain = checkWalletNetwork(source, (await provider.getChain?.())?.enum)
    const d = await race.verifyNetwork(source.manifest as race.Manifest, client, btc)
    return { chain, d }
  }
  const { chain, d } = await network()
  const signer = new UniSat.Signer(client, provider, undefined, chain)
  await signer.connect()
  const lock = (await signer.getRecommendedAddressObj()).script
  async function submit(tx: ccc.Transaction, live: ccc.OutPoint) {
    await network()
    const signed = await race.signChecked(tx, signer, 1000000n)
    await network()
    if (!(await signer.getRecommendedAddressObj()).script.eq(lock)) throw Error('Wallet account changed')
    await race.loadBorn(client, live)
    const id = await client.sendTransaction(signed, 'passthrough')
    if (id !== signed.hash()) throw Error('Unexpected transaction id')
    return id
  }
  return { d, client, lock, submit, btc }
}
export async function account(source: SourceConfig) {
  return (await session(source)).lock.hash()
}
export async function refund(source: SourceConfig, point: string) {
  const { d, client, lock, submit } = await session(source)
  const { cell } = await race.loadBorn(client, race.parsePoint(point))
  const tx = race.refundBet(d, cell)
  if (!tx.outputs[0].lock.eq(lock)) throw Error('Not your payout lock')
  return submit(tx, cell.outPoint)
}
export async function place(source: SourceConfig, r: RoundSummary, choice: number, stake: bigint) {
  const { d, client, lock, btc, submit } = await session(source)
  if (!r.openingRef || !r.mappingBytes || !r.termsHash) throw Error('Incomplete opening')
  const [current, opening, tip, bitcoinHeight, standard] = await Promise.all([
    race.loadBorn(client, race.parsePoint(r.roundRef)),
    race.loadBorn(client, race.parsePoint(r.openingRef), false),
    client.getTipHeader(),
    btc.height(),
    client.getKnownScript(ccc.KnownScript.Secp256k1Blake160),
  ])
  const a = race.readRound(d, current.cell),
    c = a.config,
    initial = race.readRound(d, opening.cell)
  const map = race.poolMap.decode(ccc.bytesFrom(r.mappingBytes))
  if (
    current.cell.cellOutput.type?.args !== r.pool ||
    !current.cell.cellOutput.type.eq(opening.cell.cellOutput.type!) ||
    initial.phase !== 0 ||
    initial.bets.length !== 0 ||
    initial.openedAt !== 0n ||
    initial.period !== a.period ||
    (a.openedAt || current.height) !== opening.height ||
    ccc.hashCkb(race.configCodec.encode(initial.config)) !== r.termsHash ||
    String(a.period) !== r.period ||
    r.height !== c.targetHeight ||
    r.terms.minStake !== c.minStake ||
    r.terms.rakeBps !== c.rakeBps ||
    r.terms.betDeadline !== Number(c.betDeadline) ||
    r.terms.sealDeadline !== Number(c.sealDeadline & race.MASK) ||
    r.terms.resultDeadline !== Number(c.resultDeadline & race.MASK) ||
    r.terms.refundWait !== Number(c.refundWait & race.MASK) ||
    r.terms.resultDepth !== c.resultDepth ||
    r.terms.maxBets !== c.maxBets ||
    r.count !== a.bets.length ||
    a.carry !== r.carry ||
    c.operatorLock.hashType !== standard.hashType ||
    ccc.bytesFrom(c.operatorLock.args).length !== 20 ||
    map.length !== r.groups.length ||
    map.some(
      (g, i) =>
        new TextDecoder().decode(ccc.bytesFrom(g.name)) !== r.groups[i].name ||
        g.scripts.join(',') !== r.groups[i].scripts.join(',') ||
        a.bets.reduce((v, b) => v + (b.nums.choice === i ? b.nums.stake : 0n), 0n) !== r.stakes[i],
    )
  )
    throw Error('Round does not match the chain')
  const now = BigInt(Math.floor(Date.now() / 1000))
  if (tip.timestamp / 1000n + 300n < now || tip.timestamp / 1000n > now + 300n) throw Error('Stale CKB tip')
  const tx = race.place(
    d,
    current.cell,
    {
      openingConfirmations: Number(tip.number - opening.height + 1n),
      now,
      bitcoinHeight,
      probeInstance: d.spvTypeHash,
      operatorCodeHashes: [standard.codeHash],
      termsHash: ccc.hexFrom(r.termsHash),
      map,
      live: true,
      genesisVerified: true,
    },
    lock,
    choice,
    stake,
  )
  return submit(tx, current.cell.outPoint)
}
