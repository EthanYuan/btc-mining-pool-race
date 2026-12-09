import type { TestnetSource } from './testnet.ts'
import { createContext, useContext } from 'react'
import type { Block, Entry, Group, RoundView } from './types.ts'
import type { DemoControls } from './sample/index.ts'

export type { PracticeRound } from './sample/practice.ts'
export type * from './types.ts'
export type * from './source.ts'
export { optionRanks, playerRanks, type Rank } from './statistics.ts'

/** A consistent view of one deployment. A missing account is read-only. */
export interface PlayerSnapshot {
  network: string
  now: number
  tip: number
  groups: Group[]
  mappingBytes: string
  mappingHash: string
  players: { name: string; lock: string }[]
  lobby: RoundView[]
  history: RoundView[]
  series(count: number): Block[]
  account: {
    lock: string
    bets: { r: RoundView; b: Entry }[]
    fees: number
  } | null
}

// The live feed has per-period mappings and no global event IDs or wallet.
export type PlayerSource =
  | TestnetSource
  | {
      kind: 'demo'
      demo: DemoControls
      getSnapshot(): PlayerSnapshot
      subscribe(listener: () => void): () => void
    }

export const PlayerContext = createContext<(PlayerSnapshot & { demo: DemoControls | null }) | null>(null)

export function usePlayer() {
  const player = useContext(PlayerContext)
  if (!player) throw new Error('The player requires a data source')
  return player
}
