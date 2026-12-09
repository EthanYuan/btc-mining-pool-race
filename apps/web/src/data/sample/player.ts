// Plays a scripted round step by step and hands the page one view at a time.

import type { Playback, RaceDataSource, SamplePlayback } from '../source.ts'
import type { RoundFeed, RoundView } from '../types.ts'
import { type SampleScenario, viewsOf } from './scenarios.ts'

export interface PlayerState {
  scenarioId: string
  /** Where the scripted round is. */
  stepIndex: number
  /** False while a dropped connection is simulated. */
  online: boolean
  /** The step whose view the page last received. Falls behind `stepIndex` while offline. */
  deliveredIndex: number
}

export type PlayerAction =
  | { type: 'select'; scenarioId: string }
  | { type: 'next' }
  | { type: 'prev' }
  | { type: 'goTo'; stepIndex: number }
  | { type: 'restart' }
  | { type: 'setOnline'; online: boolean }

const start = (scenarioId: string): PlayerState => ({ scenarioId, stepIndex: 0, online: true, deliveredIndex: 0 })

export function initialPlayerState(scenarios: SampleScenario[]): PlayerState {
  return start(scenarios[0].id)
}

export function playerReducer(scenarios: SampleScenario[], state: PlayerState, action: PlayerAction): PlayerState {
  const scenario = scenarios.find((s) => s.id === state.scenarioId) ?? scenarios[0]
  const last = scenario.steps.length - 1
  const moveTo = (index: number): PlayerState => {
    const stepIndex = Math.min(Math.max(Math.trunc(index), 0), last)
    if (stepIndex === state.stepIndex) return state
    // The page only receives the new view while the connection is up.
    return { ...state, stepIndex, deliveredIndex: state.online ? stepIndex : state.deliveredIndex }
  }
  switch (action.type) {
    case 'select':
      // Picking a round starts it from the top with the connection up.
      return scenarios.some((s) => s.id === action.scenarioId) ? start(action.scenarioId) : state
    case 'restart':
      return start(scenario.id)
    case 'next':
      return moveTo(state.stepIndex + 1)
    case 'prev':
      return moveTo(state.stepIndex - 1)
    case 'goTo':
      return Number.isFinite(action.stepIndex) ? moveTo(action.stepIndex) : state
    case 'setOnline':
      if (action.online === state.online) return state
      // Reconnecting delivers the current view at once.
      return { ...state, online: action.online, deliveredIndex: action.online ? state.stepIndex : state.deliveredIndex }
  }
}

export function createSampleSource(scenarios: SampleScenario[]): RaceDataSource & SamplePlayback {
  const views = new Map<string, RoundView[]>(scenarios.map((s) => [s.id, viewsOf(s)]))
  const outlines = scenarios.map((s) => ({
    id: s.id,
    steps: s.steps.map(({ id, chain, actor }) => ({ id, chain, actor })),
  }))
  const listeners = new Set<() => void>()

  let state = initialPlayerState(scenarios)
  let feed: RoundFeed
  let playback: Playback

  // `getFeed` and `getPlayback` must return the same object until something changes.
  const refresh = () => {
    const scenarioViews = views.get(state.scenarioId)!
    feed = { status: state.online ? 'fresh' : 'stale', view: scenarioViews[state.deliveredIndex] }
    playback = {
      scenarios: outlines,
      scenarioId: state.scenarioId,
      stepIndex: state.stepIndex,
      online: state.online,
    }
  }
  refresh()

  const dispatch = (action: PlayerAction) => {
    const next = playerReducer(scenarios, state, action)
    if (next === state) return
    state = next
    refresh()
    for (const listener of listeners) listener()
  }

  return {
    kind: 'sample',
    getFeed: () => feed,
    getPlayback: () => playback,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    selectScenario: (scenarioId) => dispatch({ type: 'select', scenarioId }),
    next: () => dispatch({ type: 'next' }),
    prev: () => dispatch({ type: 'prev' }),
    goTo: (stepIndex) => dispatch({ type: 'goTo', stepIndex }),
    restart: () => dispatch({ type: 'restart' }),
    setOnline: (online) => dispatch({ type: 'setOnline', online }),
  }
}
