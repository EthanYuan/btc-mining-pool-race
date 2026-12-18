import { createContext, useEffect, useState } from 'react'
import type { Snapshot } from './feed.ts'
import { readObserver } from './observer.ts'

export const observerBase = '/observer/testnet3/'
export const ObserverContext = createContext<ReturnType<typeof useObserver>>(null)

export function useObserver(data: Snapshot | null | undefined, stale: boolean) {
  const [response, set] = useState<{ raw?: unknown; failed?: boolean }>({})
  const owners = new Set(
    [...(data?.lobby ?? []), ...(data?.rounds?.items ?? [])]
      .map((r) => r.observer)
      .filter((o) => o && o.genesis === data?.genesis)
      .map((o) => o!.operator),
  )
  const operator = owners.size === 1 ? [...owners][0] : undefined
  const enabled = data?.network === 'Testnet3' && !!operator
  useEffect(() => {
    if (!enabled) return
    const ctrl = new AbortController()
    async function load() {
      try {
        const res = await fetch(observerBase + 'summary.json', {
          signal: AbortSignal.any([ctrl.signal, AbortSignal.timeout(10000)]),
          cache: 'no-store',
          credentials: 'omit',
          redirect: 'error',
        })
        if (!res.ok) throw Error()
        const raw: unknown = await res.json()
        if (!ctrl.signal.aborted) set({ raw })
      } catch {
        if (!ctrl.signal.aborted) set({ failed: true })
      }
    }
    void load()
    const id = setInterval(load, 60000)
    return () => {
      clearInterval(id)
      ctrl.abort()
    }
  }, [enabled])
  if (!enabled || !data || !operator) return null
  let report
  if (!stale && response.raw) {
    try {
      report = readObserver(response.raw, {
        network: data.network,
        genesis: data.genesis,
        operator,
        pools: data.pools,
        now: data.now,
      })
    } catch {
      report = undefined
    }
  }
  return { report, unavailable: !!(response.failed || response.raw || stale) }
}
