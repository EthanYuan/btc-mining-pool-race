import { ccc } from '@ckb-ccc/core'
import * as race from '../../../race-sdk/dist/index.js'
import testnet4 from '../../../config/feed.example.json'
import testnet3 from '../../../config/feed.testnet3.example.json'
import type { SourceConfig } from './data/networks.ts'
import type { RoundSummary } from './data/feed.ts'
import { assertAccount, assertTicketWindow, canWrite, type Connected } from './wallet.ts'

async function session(source: SourceConfig, wallet: Connected) {
  const profile = source.key === 'testnet3' ? testnet3 : testnet4
  if (!canWrite(source, false) || source.manifest.network !== profile.network)
    throw Error('Expected a configured testnet')
  const { signer } = wallet
  const client = signer.client
  const btc = new race.BitcoinSource(profile.bitcoinApi)
  const network = async () => {
    const d = await race.verifyNetwork(source.manifest as race.Manifest, client, btc)
    const lock = await assertAccount(source, wallet)
    return { d, lock }
  }
  const { d, lock } = await network()
  async function submit(tx: ccc.Transaction, live: ccc.OutPoint, window?: Parameters<typeof assertTicketWindow>[0]) {
    await network()
    const signed = await race.signChecked(tx, signer, 1000000n)
    await network()
    await race.loadBorn(client, live)
    await assertAccount(source, wallet)
    if (window) {
      const height = await btc.height()
      await assertAccount(source,wallet)
      assertTicketWindow(window, Math.floor(Date.now()/1000), height)
    }
    const id = await client.sendTransaction(signed, 'passthrough')
    if (id !== signed.hash()) throw Error('Unexpected transaction id')
    return id
  }
  return { d, client, lock, submit, btc }
}
export async function account(source: SourceConfig, wallet: Connected) {
  return (await session(source, wallet)).lock.hash()
}
export async function refund(source: SourceConfig, wallet: Connected, point: string) {
  const { d, client, lock, submit } = await session(source, wallet)
  const { cell } = await race.loadBorn(client, race.parsePoint(point))
  const tx = race.refundBet(d, cell)
  if (!tx.outputs[0].lock.eq(lock)) throw Error('Not your payout lock')
  return submit(tx, cell.outPoint)
}
export async function place(source: SourceConfig, wallet: Connected, r: RoundSummary, choice: number, stake: bigint) {
  const { d, client, lock, btc, submit } = await session(source, wallet)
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
  return submit(tx, current.cell.outPoint, {
    target: c.targetHeight, lead: c.leadBlocks, deadline: Number(c.betDeadline), seal: Number(c.sealDeadline & race.MASK),
  })
}
