import type { PlayerSnapshot, PlayerSource } from '../index.ts'
import { PracticeReceipt, PracticeTicket } from '../../components/Practice.tsx'
import { playRound } from './practice.ts'
import { createSampleSource } from './player.ts'
import { history, lobby, SCENARIOS } from './scenarios.ts'
import { groups, mappingBytes, mappingHash } from './mapping.ts'
import { players, series, TIP, NOW } from './fixtures.ts'
import { observerExample, reportFor } from './observer.ts'
import { BALANCE, FEE, quote, tick, UNIT } from './market.ts'

const bets = lobby.flatMap((r) => r.entries.filter((b) => b.owner === 0).map((b) => ({ r, b })))
const snapshot: PlayerSnapshot = {
  network: 'Testnet4',
  now: NOW,
  tip: TIP,
  groups,
  mappingBytes,
  mappingHash,
  players,
  lobby,
  history,
  series,
  account: { lock: players[0].lock, bets, fees: (bets.length * Number(FEE)) / Number(UNIT) },
}

function controls() {
  return {
    playback: createSampleSource(SCENARIOS),
    playRound,
    PracticeTicket,
    PracticeReceipt,
    observerExample,
    reportFor,
    tick,
    quote,
    balance: BALANCE,
    fee: FEE,
  }
}

export type DemoControls = ReturnType<typeof controls>

export function createDemoSource() {
  return {
    kind: 'demo',
    demo: controls(),
    getSnapshot: () => snapshot,
    // The index is fixed. The replay has its own independent subscription.
    subscribe: () => () => {},
  } satisfies PlayerSource
}
