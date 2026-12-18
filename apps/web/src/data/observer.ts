import { isHash } from './feed.ts'
type Scope = { network: string; genesis: string; operator: string; pools: string[]; now: number }
type Charge = { tx: string; fee: string }
type Period = {
  pool: string
  period: string
  open: string
  status: 'sealed' | 'pending' | 'unsealed'
  share: string
  settlement: string | null
  ckb: Charge[]
  btc: Charge | null
}
type Counts = { expected: number; missed: number }
type Report = Counts &
  Omit<Scope, 'now'> & {
    schema: number
    sample: boolean
    anchor: string
    height: number
    timestamp: number
    sealed: number
    unsealed: number
    pending: number
    early: Counts
    periods: Period[]
  }

export function ratio(m: number, n: number) {
  if (!n) return '—'
  const p = (m / n) * 100
  if (m && p < 0.01) return '<0.01%'
  if (m < n && p > 99.99) return '>99.99%'
  return p.toFixed(2) + '%'
}
function check(v: unknown): asserts v {
  if (!v) throw Error('Invalid observer snapshot')
}
const integer = (n: number) => Number.isSafeInteger(n) && n >= 0
const units = (s: string) => typeof s === 'string' && /^(0|[1-9]\d{0,19})$/.test(s)
export function readObserver(value: unknown, scope: Scope) {
  const r = value as Report
  check(
    r.schema === 1 &&
      r.sample === false &&
      r.network === scope.network &&
      r.genesis === scope.genesis &&
      r.operator === scope.operator &&
      isHash(r.operator) &&
      isHash(r.anchor),
  )
  check(
    integer(r.timestamp) && integer(r.height) && r.timestamp <= scope.now + 120 && scope.now - r.timestamp <= 1800,
  )
  check(
    Array.isArray(r.pools) &&
      r.pools.length === scope.pools.length &&
      r.pools.every((id, i) => id === scope.pools[i]),
  )
  check([r.sealed, r.unsealed, r.pending, r.expected, r.missed, r.early.expected, r.early.missed].every(integer))
  check(
    r.missed <= r.expected &&
      r.early.missed <= r.missed &&
      r.early.missed <= r.early.expected &&
      r.early.expected - r.early.missed <= r.expected - r.missed,
  )
  check(Array.isArray(r.periods) && r.periods.length === r.sealed + r.unsealed + r.pending)
  for (const key of ['sealed', 'unsealed', 'pending'] as const)
    check(r[key] === r.periods.filter((p) => p.status === key).length)
  const seen = new Set<string>()
  for (const p of r.periods) {
    check(
      scope.pools.includes(p.pool) &&
        units(p.period) &&
        units(p.share) &&
        isHash(p.open) &&
        Array.isArray(p.ckb) &&
        p.ckb[0]?.tx === p.open,
    )
    check(p.settlement === null || p.ckb.some((x) => x.tx === p.settlement))
    for (const x of p.ckb) {
      check(isHash(x.tx) && units(x.fee) && !seen.has(x.tx))
      seen.add(x.tx)
    }
    if (p.btc !== null) {
      check(
        p.settlement &&
          typeof p.btc.tx === 'string' &&
          /^[0-9a-f]{64}$/.test(p.btc.tx) &&
          units(p.btc.fee) &&
          !seen.has(p.btc.tx),
      )
      seen.add(p.btc.tx)
    }
  }
  return r
}

type RefundRecord = { open: string; refund: string; close: string; event: number; count: number }

export function confirmedRefunds(
  periods: Pick<Period, 'status' | 'open' | 'ckb'>[],
  receipts: RefundRecord[],
) {
  return receipts.filter((r) =>
    periods.some(
      (p) =>
        p.status === 'unsealed' &&
        p.open === r.open &&
        p.ckb.some((v) => v.tx === r.refund) &&
        p.ckb.some((v) => v.tx === r.close),
    ),
  )
}
