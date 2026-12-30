// An optional, newest-first view of actual coinbase payments. The independently
// checked target and the CKB settlement remain the source of the game result.
function coinbase(candidate: unknown) {
  const block = candidate as { height: number; hash: string; parent?: string; total: string; outputs: unknown[] }
  if (!block || !Number.isSafeInteger(block.height) || block.height < 0 || typeof block.hash !== 'string' ||
      !/^[a-f0-9]{64}$/.test(block.hash) || !Array.isArray(block.outputs) || !block.outputs.length ||
      typeof block.total !== 'string' || !/^\d{1,20}$/.test(block.total)) throw Error('Incomplete block')
  const outputs = block.outputs.map(raw => {
    const { script, sats } = raw as { script: string; sats: string }
    if (typeof script !== 'string' || !/^0x(?:[0-9a-f]{2})*$/.test(script) ||
        typeof sats !== 'string' || !/^\d{1,20}$/.test(sats)) throw Error('Incomplete payment')
    return { script, amount: BigInt(sats) }
  })
  const total = BigInt(block.total)
  if (outputs.reduce((n,x) => n+x.amount,0n) !== total) throw Error('Coinbase total')
  return { height: block.height, hash: block.hash, parent: block.parent, total, outputs }
}
type Block = ReturnType<typeof coinbase>
export function readTrail(head: unknown, raw: unknown): Block[] {
  let tip
  try { tip = coinbase(head) } catch { return [] }
  if (!Array.isArray(raw) || raw.length < 2 || raw.length > 144) return [tip]
  try {
    const blocks = raw.map(coinbase)
    if (blocks[0].hash !== tip.hash || blocks[0].height !== tip.height ||
        blocks.slice(1).some((b,i) => b.height+1 !== blocks[i].height || b.hash !== blocks[i].parent)) return [tip]
    return [tip,...blocks.slice(1)]
  } catch { return [tip] }
}
export function formFor(groups: { scripts: string[] }[], blocks: Block[]) {
  const group = new Map<string,number>()
  groups.forEach((g,i) => g.scripts.forEach(s => group.set(s,i)))
  const counts = groups.map(() => 0)
  const paid = blocks.map(b => {
    const amounts = groups.map(() => 0n)
    for (const o of b.outputs) {
      const i = group.get(o.script)
      if (i !== undefined) amounts[i] += o.amount
    }
    return amounts
  })
  const hits = blocks.map(({total},i) => {
    if (!total) return null
    const hit = paid[i].findIndex(value => value >= total - total/10n)
    if (hit < 0) return null
    counts[hit]++
    return hit
  })
  return { hits, counts, paid, blocks, rates: counts.map(n => n / Math.max(1,blocks.length)) }
}
export type Form = ReturnType<typeof formFor>
