import { describe, expect, it, vi } from 'vitest'
import { type PlayerState, createSampleSource, initialPlayerState, playerReducer } from './player.ts'
import { SCENARIOS } from './scenarios.ts'

const first = SCENARIOS[0]
const lastIndex = first.steps.length - 1
const reduce = (state: PlayerState, ...actions: Parameters<typeof playerReducer>[2][]) =>
  actions.reduce((s, action) => playerReducer(SCENARIOS, s, action), state)

describe('player reducer', () => {
  it('starts at the first step of the first round, connected', () => {
    expect(initialPlayerState(SCENARIOS)).toEqual({
      scenarioId: first.id,
      stepIndex: 0,
      online: true,
      deliveredIndex: 0,
    })
  })

  it('steps forward and back one step at a time', () => {
    const start = initialPlayerState(SCENARIOS)
    const two = reduce(start, { type: 'next' }, { type: 'next' })
    expect(two.stepIndex).toBe(2)
    expect(two.deliveredIndex).toBe(2)
    expect(reduce(two, { type: 'prev' }).stepIndex).toBe(1)
  })

  it('stops at both ends and leaves the state untouched there', () => {
    const start = initialPlayerState(SCENARIOS)
    expect(reduce(start, { type: 'prev' })).toBe(start)
    const end = reduce(start, { type: 'goTo', stepIndex: lastIndex })
    expect(end.stepIndex).toBe(lastIndex)
    expect(reduce(end, { type: 'next' })).toBe(end)
  })

  it('clamps a jump to the steps of the round and ignores a jump to nowhere', () => {
    const start = initialPlayerState(SCENARIOS)
    expect(reduce(start, { type: 'goTo', stepIndex: 999 }).stepIndex).toBe(lastIndex)
    expect(reduce(start, { type: 'goTo', stepIndex: -3 })).toBe(start)
    expect(reduce(start, { type: 'goTo', stepIndex: Number.NaN })).toBe(start)
  })

  it('starts another round from its first step', () => {
    const moved = reduce(initialPlayerState(SCENARIOS), { type: 'next' }, { type: 'next' })
    const other = reduce(moved, { type: 'select', scenarioId: SCENARIOS[2].id })
    expect(other).toEqual({ scenarioId: SCENARIOS[2].id, stepIndex: 0, online: true, deliveredIndex: 0 })
  })

  it('ignores a round it does not know', () => {
    const moved = reduce(initialPlayerState(SCENARIOS), { type: 'next' })
    expect(reduce(moved, { type: 'select', scenarioId: 'nope' })).toBe(moved)
  })

  it('restarts the current round', () => {
    const moved = reduce(
      initialPlayerState(SCENARIOS),
      { type: 'select', scenarioId: SCENARIOS[1].id },
      { type: 'next' },
      { type: 'setOnline', online: false },
      { type: 'next' },
    )
    expect(reduce(moved, { type: 'restart' })).toEqual({
      scenarioId: SCENARIOS[1].id,
      stepIndex: 0,
      online: true,
      deliveredIndex: 0,
    })
  })

  it('keeps the round moving while the connection is dropped, without delivering anything', () => {
    const dropped = reduce(
      initialPlayerState(SCENARIOS),
      { type: 'next' },
      { type: 'setOnline', online: false },
      { type: 'next' },
      { type: 'next' },
    )
    expect(dropped.stepIndex).toBe(3)
    expect(dropped.deliveredIndex).toBe(1)
  })

  it('delivers the current step as soon as the connection is back', () => {
    const back = reduce(
      initialPlayerState(SCENARIOS),
      { type: 'setOnline', online: false },
      { type: 'next' },
      { type: 'next' },
      { type: 'setOnline', online: true },
    )
    expect(back.deliveredIndex).toBe(2)
    expect(back.online).toBe(true)
  })
})

describe('sample data source', () => {
  it('says it is sample data', () => {
    expect(createSampleSource(SCENARIOS).kind).toBe('sample')
  })

  it('outlines every round with the chain and the party of each step', () => {
    const { scenarios } = createSampleSource(SCENARIOS).getPlayback()
    expect(scenarios.map((s) => s.id)).toEqual(SCENARIOS.map((s) => s.id))
    expect(scenarios[0].steps[0]).toEqual({ id: 'opened', chain: 'ckb', actor: 'operator' })
  })

  it('hands out the same feed until something changes', () => {
    const source = createSampleSource(SCENARIOS)
    const before = source.getFeed()
    expect(source.getFeed()).toBe(before)
    source.prev()
    expect(source.getFeed()).toBe(before)
    source.next()
    expect(source.getFeed()).not.toBe(before)
  })

  it('notifies subscribers on a change only, and stops after unsubscribing', () => {
    const source = createSampleSource(SCENARIOS)
    const listener = vi.fn()
    const unsubscribe = source.subscribe(listener)
    source.prev()
    expect(listener).not.toHaveBeenCalled()
    source.next()
    expect(listener).toHaveBeenCalledTimes(1)
    unsubscribe()
    source.next()
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('marks the feed stale and keeps the last view while the connection is dropped', () => {
    const source = createSampleSource(SCENARIOS)
    source.next()
    const delivered = source.getFeed().view
    source.setOnline(false)
    source.next()
    source.next()
    expect(source.getFeed().status).toBe('stale')
    expect(source.getFeed().view).toBe(delivered)
    expect(source.getPlayback().stepIndex).toBe(3)
    source.setOnline(true)
    expect(source.getFeed().status).toBe('fresh')
    expect(source.getFeed().view).not.toBe(delivered)
  })

  it.each(SCENARIOS.map((s) => [s.id, s.steps.length] as const))(
    'plays the round "%s" from its first step to its last',
    (id, steps) => {
      const source = createSampleSource(SCENARIOS)
      source.selectScenario(id)
      expect(source.getFeed().view.stage).toBe('betting_open')
      const seen = new Set([source.getFeed().view])
      for (let i = 1; i < steps; i++) {
        source.next()
        seen.add(source.getFeed().view)
      }
      expect(seen.size).toBe(steps)
      expect(source.getPlayback().stepIndex).toBe(steps - 1)
      expect(source.getFeed().view.stage).toBe('settled')
      source.next()
      expect(source.getPlayback().stepIndex).toBe(steps - 1)
    },
  )
})
