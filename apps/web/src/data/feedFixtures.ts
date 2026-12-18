export const hash = (c: string) => '0x' + c.repeat(64)
export const at = { height: 100, hash: hash('a'), medianMs: 52000, timeMs: 70000 }
export const pool = hash('1')
export const period = '18446744073709551615'
export const lockHash = hash('2')
export const point = hash('3') + ':0'
export const round = {
  pool,
  period,
  phase: 'open',
  outcome: 'waiting',
  height: 840000,
  count: 1,
  groups: [
    { name: 'First', members: [{ script: '0x51' }] },
    { name: 'Second', members: [{ script: '0x52' }] },
  ],
  openingConfirmations: 30,
  openingConfirmed: true,
  roundRef: point,
  terms: {
    maxBets: 2,
    minStake: '30000000000',
    betDeadline: 1000,
    sealDeadline: 2200,
    resultDeadline: 10000,
    refundWait: 7200,
    rakeBps: 200,
    resultDepth: 5,
    currentSpv: true,
  },
  remainingCarry: '9007199254740993',
  carry: '9007199254740993',
  fresh: '30000000001',
  stakes: ['30000000001', '0'],
}
export const page = { at, items: [round], nextCursor: null }
export const base = { readOnly: true, status: 'ready', checkedAt: 70 }
export const live = {
  ...base,
  ckb: at,
  account: null,
  network: 'FixtureNet',
  now: 70,
  genesis: hash('4'),
  bitcoin: { status: 'ready', block: { height: 839999 }, checkedAt: 70 },
  deployment: { pools: [pool] },
  lobby: [round],
  rounds: page,
  confirmations: 24,
}
export const bet = {
  pool,
  period,
  lockHash,
  outpoint: point,
  choice: 0,
  stake: '30000000001',
  state: 'returnable',
  paid: null,
  transaction: null,
  outputIndex: null,
  refundAfter: 2200,
}
