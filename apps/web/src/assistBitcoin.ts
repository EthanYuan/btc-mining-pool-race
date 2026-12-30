import { ccc } from '@ckb-ccc/core'
import * as race from '../../../race-sdk/dist/index.js'
import profile from '../../../config/feed.testnet3.example.json'
import config from '../../../deployments/testnet3-v4/assistance.json'
import { checkWalletNetwork } from './wallet.ts'
import type { SourceConfig } from './data/networks.ts'
import { p2wpkh, TEST_NETWORK } from '@scure/btc-signer'

export const btc = new race.BitcoinSource(profile.bitcoinApi)
export async function rpc(method: string, params: unknown[]) {
  const response = await fetch(profile.ckbRpc, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    credentials: 'omit',
    redirect: 'error',
    cache: 'no-store',
    signal: AbortSignal.timeout(15000),
    body: JSON.stringify({ id: 1, jsonrpc: '2.0', method, params }),
  })
  const result = await response.json()
  if (!response.ok || !result.result || result.error) throw Error('CKB RPC unavailable')
  return result.result
}
async function get(path: string, raw = false) {
  const res = await fetch(profile.bitcoinApi + path, {
    cache: 'no-store',
    credentials: 'omit',
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  })
  if (!res.ok) throw Error('Bitcoin API unavailable')
  return raw ? res.text() : res.json()
}
type Ref = Parameters<typeof race.commitmentScript>[0]
const idPattern = /^[0-9a-f]{64}$/

// Bound the search by the last canonical SPV update before the CKB seal.
async function firstBlock(seal: race.Born) {
  const script = ccc.Script.from(config.spvScript)
  const key = {
    script: { code_hash: script.codeHash, hash_type: script.hashType, args: script.args },
    script_type: 'type',
    script_search_mode: 'exact',
    filter: { block_range: ['0x0', ccc.numToHex(seal.height)] },
    group_by_transaction: false,
  }
  const rows = await rpc('get_transactions', [key, 'desc', '0x40'])
  for (const row of rows.objects) {
    if (row.io_type !== 'output' || !/^0x[0-9a-f]{64}$/.test(row.tx_hash)) continue
    const tx = await rpc('get_transaction', [row.tx_hash])
    const index = Number(row.io_index)
    const out = tx.transaction.outputs[index]
    const data = tx.transaction.outputs_data[index]
    if (
      tx.tx_status.status !== 'committed' ||
      out.type?.args !== script.args ||
      out.type.code_hash !== script.codeHash ||
      out.type.hash_type !== script.hashType ||
      ccc.bytesFrom(data).length !== 113
    )
      continue
    const update = race.decodeClient(data)
    if ((await btc.hash(update.height)) === update.hash) return update.height + 1
  }
  throw Error('SPV checkpoint unavailable')
}

export async function findSeal(seal: race.Born, last: number, tip: number) {
  const ref = { outPoint: seal.cell.outPoint, blockHash: seal.blockHash }
  const script = race.commitmentScript(ref).slice(2)
  const first = await firstBlock(seal)
  const end = Math.min(tip, last)
  const checkpoint = await btc.hash(end)
  for (let height = end; height >= first; height--) {
    const hash = await btc.hash(height)
    const block = await get('/block/' + hash)
    if (
      block.id !== hash ||
      block.height !== height ||
      !Number.isSafeInteger(block.tx_count) ||
      block.tx_count < 1
    )
      throw Error('Unknown block')
    for (let start = 0; start < block.tx_count; start += 25) {
      const list = await get('/block/' + hash + '/txs/' + start)
      if (!Array.isArray(list) || list.length !== Math.min(25, block.tx_count - start))
        throw Error('Incomplete block')
      for (const [i, tx] of list.entries()) {
        if (!tx.vout.some((out: { scriptpubkey: string }) => out.scriptpubkey === script)) continue
        const match = await btc.at(height, start + i, tx.txid)
        race.checkCommitment(race.parseBitcoin(match.raw), ref)
        if ((await btc.hash(end)) !== checkpoint) throw Error('Reorg')
        return match
      }
    }
  }
  if ((await btc.hash(end)) !== checkpoint) throw Error('Reorg')
  return null
}
export async function pending(ref: Ref) {
  const ids: string[] = await get('/mempool/txids')
  if (!Array.isArray(ids) || ids.length > 120 || !ids.every((v) => idPattern.test(v)))
    throw Error('Mempool unavailable')
  const script = race.commitmentScript(ref).slice(2)
  for (let i = 0; i < ids.length; i += 5) {
    const rows = await Promise.all(ids.slice(i, i + 5).map((id) => get('/tx/' + id)))
    if (rows.some((tx, j) => tx.txid !== ids[i + j] || !Array.isArray(tx.vout) || !tx.vout.length))
      throw Error('Incomplete mempool')
    if (rows.some((tx) => tx.vout.some((out: { scriptpubkey: string }) => out.scriptpubkey === script)))
      return true
  }
  return false
}
type UniSat = {
  getChain: () => Promise<{ enum: string }>
  requestAccounts: () => Promise<string[]>
  getAccounts: () => Promise<string[]>
  getPublicKey: () => Promise<string>
  signPsbt: (psbt: string, options: { autoFinalized: true }) => Promise<string>
  pushPsbt: (psbt: string) => Promise<string>
}
type Coin = { txid: string; vout: number; value: number; status: { confirmed: boolean } }
export async function bitcoinPlan(
  source: SourceConfig,
  d: race.Deployment,
  seal: race.Born,
  confirm: number,
  tip: number,
  recheck: () => Promise<void>,
) {
  const wallet = (window as Window & { unisat?: UniSat }).unisat
  if (!wallet) throw Error('UniSat')
  const [address] = await wallet.requestAccounts()
  async function account() {
    checkWalletNetwork(source, (await wallet!.getChain()).enum)
    if (!address || (await wallet!.getAccounts())[0] !== address) throw Error('UniSat')
    const owner = p2wpkh(ccc.bytesFrom(await wallet!.getPublicKey()), TEST_NETWORK)
    if (owner.address !== address) throw Error('UniSat')
    return ccc.hexFrom(owner.script)
  }
  const script = await account()
  const coins: Coin[] = await get('/address/' + address + '/utxo')
  const coin = coins
    .filter((c) => c.status.confirmed && idPattern.test(c.txid) && Number.isSafeInteger(c.value) && c.value >= 455)
    .sort((a, b) => a.value - b.value)[0]
  if (!coin) throw Error('UTXO')
  const previousTx = ccc.hexFrom((await get('/tx/' + coin.txid + '/hex', true)).trim())
  const prev = race.parseBitcoin(previousTx)
  const output = prev.outputs[coin.vout]
  if (prev.txid !== coin.txid || output?.script !== script || output.amount !== BigInt(coin.value))
    throw Error('UTXO')
  const fee = 160n
  const change = output.amount - fee
  const psbt = race.sealPsbt(
    d,
    seal,
    confirm,
    tip,
    [{ previousTx, vout: coin.vout }],
    [{ script, amount: change }],
    fee,
  )
  async function check() {
    await recheck()
    if ((await account()) !== script) throw Error('UniSat')
  }
  return {
    address,
    fee,
    change,
    send: async () => {
      await check()
      const signed = await wallet.signPsbt(psbt.slice(2), { autoFinalized: true })
      const tx = race.assertSignedPsbt(psbt, ccc.hexFrom(signed))
      race.checkCommitment(tx, { outPoint: seal.cell.outPoint, blockHash: seal.blockHash })
      await check()
      const id = await wallet.pushPsbt(signed)
      if (id !== tx.txid) throw Error('Broadcast')
      return id
    },
  }
}
