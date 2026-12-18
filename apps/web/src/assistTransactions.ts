import { ccc } from '@ckb-ccc/core'
import * as race from '../../../race-sdk/dist/index.js'
import profile from '../../../config/feed.testnet3.example.json'
import config from '../../../deployments/testnet3-v4/assistance.json'
import type { SourceConfig } from './data/networks.ts'
import type { RoundSummary } from './data/feed.ts'
import { assertAccount, canWrite, type Connected } from './wallet.ts'
import { btc, findSeal, pending, rpc, bitcoinPlan } from './assistBitcoin.ts'
import { actions, checkFunding, checkRound, situation, type Kind } from './lib/assist.ts'

const reader = new ccc.ClientPublicTestnet({ url: profile.ckbRpc, fallbacks: [] })
async function inspect(source: SourceConfig, r: RoundSummary, client: ccc.Client) {
  if (!canWrite(source, false) || source.key !== 'testnet3' || !r.termsHash || !r.count) throw Error('Read only')
  const [d, born, tip] = await Promise.all([
    race.verifyNetwork(source.manifest as race.Manifest, client, btc),
    race.loadBorn(client, race.parsePoint(r.roundRef)),
    client.getTipHeader(),
  ])
  if (Math.abs(Number(tip.timestamp) - Date.now()) > 300000) throw Error('Stale')
  const a = race.readRound(d, born.cell),
    c = a.config
  checkRound(
    {
      pool: r.pool,
      period: r.period,
      terms: r.termsHash,
      phase: ['open', 'sealed', 'refundPending'].indexOf(r.phase),
      count: r.count,
    },
    {
      pool: born.cell.cellOutput.type!.args,
      period: String(a.period),
      terms: ccc.hashCkb(race.configCodec.encode(c)),
      phase: a.phase,
      count: a.bets.length,
    },
  )
  if (
    c.targetHeight !== r.height ||
    c.leadBlocks !== r.terms.leadBlocks ||
    c.resultDepth !== r.terms.resultDepth ||
    Number(c.sealDeadline & race.MASK) !== r.terms.sealDeadline ||
    Number(c.resultDeadline & race.MASK) !== r.terms.resultDeadline ||
    Number(c.refundWait & race.MASK) !== r.terms.refundWait ||
    c.operatorLock.hash() !== config.operator ||
    a.carry !== r.carry ||
    a.bets.reduce((n, b) => n + b.nums.stake, 0n) !== r.fresh
  )
    throw Error('Changed')
  const median = Number(BigInt(await rpc('get_block_median_time', [tip.hash])) / 1000n)
  const state = situation(r, median, null)
  if (a.phase === 2 && Number(born.timestamp / 1000n) !== r.requestAt) throw Error('Refund timestamp changed')
  if (a.phase === 2) state.refund = Math.ceil(Number(born.timestamp) / 1000) + r.terms.refundWait
  return { state, d, born, a, tip }
}
type Checked = Awaited<ReturnType<typeof inspect>>
async function evidence(ctx: Checked, client: ccc.Client) {
  const { state, a, d, born, tip } = ctx
  if (a.phase === 0) return
  state.tip = await btc.height()
  if (ccc.Script.from(config.spvScript).hash() !== a.config.spvTypeHash || a.config.spvTypeHash !== d.spvTypeHash)
    throw Error('SPV')
  const seal = a.sealRef ? await race.loadBorn(client, a.sealRef.outPoint, false) : born
  if (a.sealRef && a.sealRef.blockHash !== seal.blockHash) throw Error('Seal')
  if (state.tip < state.last && a.phase === 1 && state.median < state.request) {
    if (tip.number < seal.height + 23n) return
    const confirmed = await client.getHeaderByNumberNoCache(seal.height + 23n)
    if (!confirmed) throw Error('Header')
    state.confirmedAt = Number(confirmed.timestamp / 1000n)
    const match = await findSeal(seal, state.last, state.tip)
    state.commitment = match
      ? 'confirmed'
      : (await pending({ outPoint: seal.cell.outPoint, blockHash: seal.blockHash }))
        ? 'pending'
        : 'absent'
    if ((await btc.height()) !== state.tip) throw Error('Tip changed')
    return
  }
  if (state.tip >= state.depth) {
    const match = await findSeal(seal, state.last, state.tip)
    if (!match) {
      state.commitment = 'absent'
      return
    }
    state.commitment = 'confirmed'
    return { match, coin: await btc.at(a.config.targetHeight, 0) }
  }
}
async function outcome(ctx: Checked, r: RoundSummary, client: ccc.Client) {
  const found = await evidence(ctx, client)
  if (!found) return
  if (!r.mappingBytes) throw Error('Map')
  const map = race.poolMap.decode(ccc.bytesFrom(r.mappingBytes))
  const tx = await race.settle(
    ctx.d,
    ctx.born,
    map,
    found.match,
    found.coin,
    client,
    race.proofRpc(config.proofRpc),
  )
  await client.estimateCycles(tx)
  const winner = race.judge(map, found.coin.raw)
  const block = await rpcBitcoinTime(ctx.state.depth)
  ctx.state.proofAt = block
  return { tx, winner }
}
async function rpcBitcoinTime(height: number) {
  const hash = await btc.hash(height)
  const res = await fetch(profile.bitcoinApi + '/block/' + hash, {
    cache: 'no-store',
    signal: AbortSignal.timeout(15000),
  })
  const block = await res.json()
  if (!res.ok || block.id !== hash || !Number.isSafeInteger(block.timestamp)) throw Error('Block time')
  return block.timestamp as number
}
export async function observe(source: SourceConfig, r: RoundSummary) {
  const ctx = await inspect(source, r, reader)
  let unknown = false
  try {
    await outcome(ctx, r, reader)
  } catch {
    unknown = true
    ctx.state.commitment = undefined
  }
  return { state: ctx.state, unknown }
}
export async function prepare(source: SourceConfig, r: RoundSummary, kind: Kind, wallet?: Connected) {
  const client = kind === 'commit' ? reader : wallet?.signer.client
  if (!client) throw Error('Wallet')
  async function refresh() {
    const fresh = await inspect(source, r, client!)
    const proof =
      kind === 'commit' || kind === 'settle' || kind === 'request'
        ? await outcome(fresh, r, client!).catch((e) => {
            if (kind !== 'request') throw e
            return undefined
          })
        : undefined
    if (!actions(fresh.state).some((x) => x.kind === kind)) throw Error('Not available')
    return { fresh, proof }
  }
  const { fresh, proof } = await refresh()
  const { born, a, d, tip, state } = fresh
  if (kind === 'commit') {
    const plan = await bitcoinPlan(
      source,
      d,
      born,
      Number(tip.number - born.height + 1n),
      state.tip!,
      async () => {
        await refresh()
      },
    )
    return { ...plan, asset: 'BTC' as const }
  }
  if (!wallet) throw Error('Wallet')
  const lock = await assertAccount(source, wallet)
  const tx = kind === 'settle' ? proof!.tx : race.advance(d, born, kind)
  const split = kind === 'settle' || kind === 'refund' ? race.distribute(a, proof?.winner) : undefined
  const funded = tx.clone()
  await funded.completeInputsByCapacity(wallet.signer)
  await funded.completeFeeBy(wallet.signer, 1000n)
  const fee = await funded.getFee(client)
  const inputs = await Promise.all(funded.inputs.slice(1).map((i) => i.getCell(client)))
  const change = funded.outputs.slice(tx.outputs.length)
  const own =
    funded.inputs[0].previousOutput.eq(born.cell.outPoint) &&
    tx.outputs.every((o, i) => o.eq(funded.outputs[i]) && tx.outputsData[i] === funded.outputsData[i]) &&
    inputs.every((c) => c.cellOutput.lock.eq(lock) && !c.cellOutput.type && c.outputData === '0x') &&
    change.every((c, i) => c.lock.eq(lock) && !c.type && funded.outputsData[i + tx.outputs.length] === '0x')
  const debit =
    inputs.reduce((sum, c) => sum + c.cellOutput.capacity, 0n) - change.reduce((sum, c) => sum + c.capacity, 0n)
  checkFunding(fee, BigInt(d.feeCeilingShannons), debit, own)
  const payouts = split?.payouts.map((p) => ({ lock: p.lock.hash(), amount: p.amount })) ?? []
  async function validate() {
    await assertAccount(source, wallet!)
    const current = await inspect(source, r, client!)
    if (current.born.blockHash !== born.blockHash) throw Error('Reorg')
    if (kind !== 'settle' && !actions(current.state).some((v) => v.kind === kind)) throw Error('Round changed')
    if (kind === 'settle' && (await btc.height()) < state.depth) throw Error('Depth')
  }
  return {
    asset: 'CKB' as const,
    fee,
    payouts,
    share: split?.fee ?? 0n,
    carry: split?.carry ?? a.carry,
    address: lock.hash(),
    send: async () => {
      await validate()
      const signed = await wallet.signer.signTransaction(funded.clone())
      race.checkSigned(funded, signed)
      if (signed.getWitnessArgs(0)?.inputType !== funded.getWitnessArgs(0)?.inputType)
        throw Error('Witness changed')
      await client.estimateCycles(signed)
      await validate()
      const hash = await client.sendTransaction(signed, 'passthrough')
      if (hash !== signed.hash()) throw Error('Broadcast')
      return hash
    },
  }
}
export type Preview = Awaited<ReturnType<typeof prepare>>
export type Observed = Awaited<ReturnType<typeof observe>>
