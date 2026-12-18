import type { CSSProperties } from 'react'

export const MAX_RUNNERS = 32

// Stable presentation by option number. Registration and payouts use scripts only.
export const silks = [
  ['追光', 'Flash', '#d5fc53'], ['潮汐', 'Tide', '#48ecff'],
  ['赤焰', 'Ember', '#ff994d'], ['紫电', 'Violet', '#c8afff'],
  ['飞雪', 'Blizzard', '#f1f7ff'], ['惊雷', 'Thunder', '#ff607e'],
  ['青锋', 'Jade', '#34e69d'], ['逐日', 'Sol', '#ffd341'],
  ['流星', 'Meteor', '#7fa6ff'], ['蔷薇', 'Rose', '#ff91cf'],
  ['碧落', 'Lagoon', '#60c9b9'], ['琥珀', 'Amber', '#efb67e'],
  ['云雀', 'Skylark', '#b8e4ff'], ['燎原', 'Wildfire', '#ff7251'],
  ['极夜', 'Aurora', '#df81ff'], ['苍松', 'Pine', '#a2e697'],
  ['霁月', 'Luna', '#fff4ac'], ['锦鲤', 'Koi', '#ffadb1'],
  ['远帆', 'Clipper', '#48bdff'], ['铃兰', 'Lily', '#ccffd2'],
  ['星河', 'Nova', '#a897ff'], ['铜雀', 'Copper', '#d99b73'],
  ['薄荷', 'Mint', '#72ffd5'], ['霞影', 'Dusk', '#ff62bb'],
  ['银翼', 'Sterling', '#a9bdce'], ['疾风', 'Gale', '#91df37'],
  ['兰舟', 'Orchid', '#efbcff'], ['砂金', 'Sirocco', '#dea638'],
  ['霜华', 'Frost', '#a7fff5'], ['丹枫', 'Maple', '#ff868a'],
  ['海蓝', 'Cobalt', '#7091ef'], ['破晓', 'Dawn', '#ffdcaf'],
].map(([zh, en, color]) => ({zh, en, color}))

export function silk(i: number, zh: boolean) {
  return silks[i]?.[zh ? 'zh' : 'en'] ?? (zh ? '赛马 ' : 'Horse ') + (i+1)
}

export function kit(i: number | null) {
  return i === null ? undefined : { '--silk': silks[i]?.color } as CSSProperties
}

export type View = 'auto' | 'wide' | number
export type Field = { rates: number[]; hit: number | null; mine?: number[]; view?: View }

export function subject(field?: Field, finish?: number | 'pasture') {
  if (finish !== undefined) return finish === 'pasture' ? null : finish
  if (!field || field.view === 'wide') return null
  const valid = (i: number) => Number.isInteger(i) && i >= 0 && i < field.rates.length
  if (typeof field.view === 'number' && valid(field.view)) return field.view
  return field.mine?.find(valid) ?? field.hit
}

// Only an explicit choice or an admitted ticket locks the camera. A BTC match
// may boost another runner at the same time.
export function followed(field?: Field, finish?: number | 'pasture') {
  if (!field || finish !== undefined || field.view === 'wide') return null
  const target = subject(field)
  return target !== null && (field.view === target || field.mine?.includes(target)) ? target : null
}

export function confirmationText(got: number, need: number, zh: boolean) {
  const remaining = Math.max(0, need - got)
  if (!remaining) return zh ? '开局已确认' : 'Opening confirmed'
  return zh ? '还差 ' + remaining + ' 个 CKB 确认' :
    remaining + ' more CKB confirmation' + (remaining > 1 ? 's' : '')
}

/** Explain the provisional feed reading in whole satoshis. Settlement uses the on-chain result. */
export function targetMargin(
  { total, groupSats, hit }: { total: bigint; groupSats: readonly bigint[]; hit: number | null },
  zh: boolean,
) {
  if (total === 0n) return zh ? '本块奖励为零' : 'Zero coinbase reward'
  const sats = (value: bigint) => value.toLocaleString('en-US') + (zh ? ' 聪' : ' sat')
  const minimum = total - total / 10n
  const rule = zh ? '命中门槛 ' + sats(minimum) + '（总额的 90%）' : '90% threshold ' + sats(minimum)
  if (hit !== null) return rule
  const best = groupSats.reduce((a, b) => (a > b ? a : b), 0n)
  if (best === 0n) return rule + (zh ? ' · 登记脚本均未收到奖励' : ' · No registered script received a reward')
  const index = groupSats.indexOf(best)
  if (best >= minimum || index !== groupSats.lastIndexOf(best)) return rule
  const name = silk(index, zh)
  return rule + ' · ' + name + (zh
    ? '收到 ' + sats(best) + '，差 ' + sats(minimum - best)
    : ' received ' + sats(best) + ', short by ' + sats(minimum - best))
}
