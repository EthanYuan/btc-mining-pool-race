import { ccc } from "@ckb-ccc/core";
import { parseBitcoin, type BitcoinBlocks } from "@ckb-ccc/bitcoin";
import type { Born, Deployment } from "./index.js";

export type Manifest = {
  network: string;
  ckbGenesis: string;
  bitcoinGenesis: string;
  deployment: Deployment | null;
};
export async function verifyNetwork(
  m: Manifest,
  client: Pick<ccc.Client, "getHeaderByNumberNoCache">,
  bitcoin: Pick<BitcoinBlocks, "hash">,
) {
  if ((m.network !== "Testnet3" && m.network !== "Testnet4") || !m.deployment)
    throw Error("Testnet3 or Testnet4 deployment required");
  const [genesis, hash] = await Promise.all([
    client.getHeaderByNumberNoCache(0),
    bitcoin.hash(0),
  ]);
  if (!genesis || genesis.hash !== m.ckbGenesis || hash !== m.bitcoinGenesis)
    throw Error("genesis mismatch");
  return m.deployment;
}

export function parsePoint(value: string) {
  const m = /^(0x[0-9a-f]{64}):(0|[1-9][0-9]{0,9})$/.exec(value);
  if (!m || Number(m[2]) > 0xffffffff) throw Error("invalid outpoint");
  return ccc.OutPoint.from({ txHash: m[1]!, index: Number(m[2]) });
}

export async function loadBorn(
  client: Pick<
    ccc.Client,
    "getTransactionNoCache" | "getHeaderByNumberNoCache" | "getCellLiveNoCache"
  >,
  out: ccc.OutPointLike,
  live = true,
): Promise<Born> {
  const outPoint = ccc.OutPoint.from(out);
  const tx = await client.getTransactionNoCache(outPoint.txHash);
  if (
    !tx ||
    tx.status !== "committed" ||
    tx.blockNumber === undefined ||
    !tx.blockHash ||
    tx.transaction.hash() !== outPoint.txHash
  )
    throw Error("unconfirmed transaction");
  const header = await client.getHeaderByNumberNoCache(tx.blockNumber);
  const output = tx.transaction.getOutput(outPoint.index);
  if (
    !header ||
    header.hash !== tx.blockHash ||
    header.number !== tx.blockNumber ||
    !output
  )
    throw Error("missing or replaced output");
  const cell = ccc.Cell.from({
    outPoint,
    cellOutput: output.cellOutput,
    outputData: output.outputData,
  });
  if (live) {
    const current = await client.getCellLiveNoCache(outPoint, true, true);
    if (
      !current ||
      !current.cellOutput.eq(cell.cellOutput) ||
      current.outputData !== cell.outputData ||
      !current.outPoint.eq(outPoint)
    )
      throw Error("spent or inconsistent cell");
  }
  return {
    cell,
    height: header.number,
    blockHash: header.hash,
    timestamp: header.timestamp,
  };
}

export function checkSigned(
  unsigned: ccc.Transaction,
  signed: ccc.Transaction,
) {
  if (unsigned.hash() !== signed.hash() || signed.toBytes().length + 4 > 512000)
    throw Error("wallet changed transaction or exceeded size limit");
}
export async function signChecked(
  tx: ccc.Transaction,
  signer: ccc.Signer,
  maxFee: bigint,
) {
  const funded = tx.clone();
  await funded.completeInputsByCapacity(signer);
  await funded.completeFeeBy(signer, 1000n);
  const fee = await funded.getFee(signer.client);
  if (fee < 0n || fee > maxFee) throw Error("fee outside budget");
  const signed = await signer.signTransaction(funded.clone());
  checkSigned(funded, signed);
  await signer.client.estimateCycles(signed);
  return signed;
}

export class BitcoinSource implements BitcoinBlocks {
  constructor(
    readonly url: string,
    private readonly request: typeof fetch = (...args) => fetch(...args),
  ) {}
  private async read(path: string) {
    const res = await this.request(this.url.replace(/\/+$/, "") + path, {
      redirect: "error",
      cache: "no-store",
      credentials: "omit",
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) throw Error("Bitcoin API unavailable");
    return (await res.text()).trim();
  }
  async height() {
    const n = await this.read("/blocks/tip/height");
    if (!/^(0|[1-9][0-9]{0,9})$/.test(n) || Number(n) > 0xffffffff)
      throw Error("invalid Bitcoin tip");
    return Number(n);
  }
  async hash(height: number) {
    if (!Number.isSafeInteger(height) || height < 0 || height > 0xffffffff)
      throw Error("bad block height");
    const h = await this.read("/block-height/" + height);
    if (!/^[a-f0-9]{64}$/.test(h)) throw Error("invalid block hash");
    return h;
  }
  private async raw(txid: string) {
    if (!/^[a-f0-9]{64}$/.test(txid)) throw Error("invalid txid");
    const raw = await this.read("/tx/" + txid + "/hex");
    if (!/^(?:[a-f0-9]{2})+$/.test(raw)) throw Error("invalid transaction");
    const hex = ccc.hexFrom(raw);
    if (parseBitcoin(hex).txid !== txid) throw Error("txid mismatch");
    return hex;
  }
  async block(height: number) {
    const hash = await this.hash(height);
    const ids: unknown = JSON.parse(
      await this.read("/block/" + hash + "/txids"),
    );
    if (
      !Array.isArray(ids) ||
      !ids.length ||
      ids.length > 100000 ||
      ids.some((x) => typeof x !== "string" || !/^[a-f0-9]{64}$/.test(x))
    )
      throw Error("invalid block");
    const transactions: ccc.Hex[] = [];
    for (let i = 0; i < ids.length; i += 6)
      transactions.push(
        ...(await Promise.all(ids.slice(i, i + 6).map((x) => this.raw(x)))),
      );
    if ((await this.hash(height)) !== hash) throw Error("Bitcoin reorg");
    return { hash, transactions };
  }
  async at(height: number, index: number, expected?: string) {
    if (!Number.isSafeInteger(index) || index < 0 || index >= 100000)
      throw Error("invalid transaction position");
    const hash = await this.hash(height);
    const id = await this.read("/block/" + hash + "/txid/" + index);
    if (expected !== undefined && id !== expected)
      throw Error("unexpected Bitcoin transaction");
    const raw = await this.raw(id);
    if ((await this.hash(height)) !== hash) throw Error("Bitcoin reorg");
    return { height, index, raw };
  }
}
