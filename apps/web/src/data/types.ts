export type Hex = `0x${string}`
export type Sat = bigint
export type Shannon = bigint
export type UnixSeconds = number
export interface Script {
  code_hash: Hex
  hash_type: 'type' | 'data'
  args: Hex
}
export interface Group {
  id: string
  name: string
  tags: string[]
  color: string
  members: { address: string; script: string }[]
}
export type Stage =
  | 'planned'
  | 'betting_open'
  | 'collect'
  | 'seal'
  | 'commit'
  | 'watch'
  | 'depth'
  | 'spv'
  | 'proof'
  | 'pending'
  | 'request'
  | 'wait'
  | 'returnable'
  | 'settled'
export type Outcome = 'waiting' | 'prize' | 'refund' | 'carry'
export type BetState =
  | 'locked'
  | 'queued'
  | 'excluded'
  | 'included'
  | 'displaced'
  | 'returnable'
  | 'returned'
  | 'won'
  | 'lost'
  | 'rolled'
export type Review = 'clear' | 'search' | 'missing' | 'oversize' | 'unknown' | 'failed'
export interface Block {
  height: number
  hash: string
  tx: string
  hit: number | null
  outputs: { group: number | null; script: string; sats: number }[]
  total: number
  shares: number[]
}
export interface Entry {
  owner: number
  stake: number
  choice: number
  outpoint: string
  state: BetState
  reason?: 'tie' | 'late' | 'uncollected'
}
export interface Payment {
  owner: number
  period: number
  amount: number
  bet: string
}
export interface RoundView {
  observerIdentity?: { genesis: string; operator: string }
  event: number
  pool: string
  period: number
  groupIds: string[]
  height: number
  opens: number
  now: number
  stage: Stage
  outcome: Outcome
  carry: number
  previousEvent?: number
  next?: number
  maxBets: number
  entries: Entry[]
  outside: Entry[]
  stakes: number[]
  fresh: number
  fee: number
  blocks: Block[]
  original?: Block[]
  payments: Payment[]
  checks: boolean[]
  depth: number
  review: Review
  sealedAt?: number
  requestAt?: number
  valid: boolean
  roundRef: string
  settlement?: string
}
export interface RoundFeed {
  status: 'fresh' | 'stale'
  view: RoundView
}
