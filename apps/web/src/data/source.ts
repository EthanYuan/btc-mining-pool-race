import type { RoundFeed } from './types.ts'

/**
 * A single round feed. The player index and optional replay controls are
 * separate so a replay cannot change the lobby or the leaderboard.
 */
export interface RaceDataSource {
  readonly kind: 'sample' | 'live'
  getFeed(): RoundFeed
  subscribe(listener: () => void): () => void
}

/** Where a step of a sample round happens: a CKB transaction, something on Bitcoin, or just time passing. */
export type StepChain = 'ckb' | 'bitcoin' | 'clock'
/** Who or what makes a step of a sample round happen. */
export type StepActor = 'operator' | 'players' | 'bystander' | 'miner' | 'spv' | 'clock'

export interface StepOutline {
  id: string
  chain: StepChain
  actor: StepActor
}

export interface ScenarioOutline {
  id: string
  steps: StepOutline[]
}

export interface Playback {
  scenarios: ScenarioOutline[]
  scenarioId: string
  /** Where the scripted round is, counted from 0. */
  stepIndex: number
  /** False while the sample player simulates a dropped connection. */
  online: boolean
}

/** Extra controls that exist only for sample data. */
export interface SamplePlayback {
  getPlayback(): Playback
  selectScenario(id: string): void
  next(): void
  prev(): void
  goTo(stepIndex: number): void
  restart(): void
  setOnline(online: boolean): void
}
