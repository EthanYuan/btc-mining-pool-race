import { useEffect } from 'react'
import { usePlayer, type SamplePlayback, type ScenarioOutline } from '../data/index.ts'

const focus: Record<string, string> = {
  normal: 'settled',
  'no-result': 'settled',
  'operator-offline': 'sealed',
  reorg: 'reorg',
  carry: 'settled',
  'long-carry': 'settled',
  refund: 'request',
  size: 'uncertain',
  empty: 'expired',
  displaced: 'reconcile',
  oversize: 'unavailable',
  late: 'reconcile',
  tie: 'sealed',
}
export function locateStep(story: ScenarioOutline, step?: string | null) {
  return Math.max(
    0,
    story.steps.findIndex((s) => s.id === (step ?? focus[story.id])),
  )
}

// Parse direct links once, before React subscribes to the sample feed.
export function restoreReplay(search: string, samplePlayback?: SamplePlayback) {
  if (!samplePlayback) return
  const params = new URLSearchParams(search)
  const id = params.get('replay')
  const story = samplePlayback.getPlayback().scenarios.find((s) => s.id === id)
  if (!story) return
  samplePlayback.selectScenario(story.id)
  samplePlayback.goTo(locateStep(story, params.get('step')))
}

export function useReplayLink(active: boolean) {
  const samplePlayback = usePlayer().demo?.playback
  useEffect(() => {
    if (!samplePlayback) return
    const write = () => {
      const url = new URL(window.location.href)
      if (active && samplePlayback) {
        const play = samplePlayback.getPlayback()
        const story = play.scenarios.find((s) => s.id === play.scenarioId)!
        url.searchParams.set('replay', story.id)
        url.searchParams.set('step', story.steps[play.stepIndex].id)
        url.searchParams.delete('view')
      } else if (url.searchParams.has('replay')) {
        url.searchParams.delete('replay')
        url.searchParams.delete('step')
      }
      if (url.href !== window.location.href) window.history.replaceState(window.history.state, '', url)
    }
    write()
    if (active && samplePlayback) return samplePlayback.subscribe(write)
  }, [active, samplePlayback])
}
