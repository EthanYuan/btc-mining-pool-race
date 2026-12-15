import { checkNetwork, selectNetwork, type SourceConfig } from './networks.ts'
import { readSnapshot, type Snapshot } from './feed.ts'

type Connection = {
  status: Snapshot['status'] | 'loading' | 'offline' | 'syncing'
  data: Snapshot | null
}

export function createTestnet(
  origin = import.meta.env.VITE_RACE_FEED_URL ?? '',
  request = fetch,
  profile?: SourceConfig,
) {
  const base = origin.replace(/\/+$/, '') + '/v1/'
  const listeners = new Set<() => void>()
  let current: Connection | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  let active: AbortController | undefined

  async function get(path: string, signal: AbortSignal) {
    const response = await request(base + path, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
    })
    if (!response.ok) {
      if (response.status === 503 && (await response.json()).status === 'syncing') throw new Error('syncing')
      throw new Error(String(response.status))
    }
    return response.json() as Promise<unknown>
  }

  // Each response is a complete page at its own CKB checkpoint. Do not
  // concatenate results across a cursor invalidated by a reorganization.
  async function page(path: string, cursor: string | null, signal: AbortSignal) {
    const suffix = cursor ? (path.includes('?') ? '&' : '?') + 'cursor=' + encodeURIComponent(cursor) : ''
    try {
      return { value: await get(path + suffix, signal), restarted: false }
    } catch (error) {
      if (!cursor || !(error instanceof Error) || error.message !== '409') throw error
      return { value: await get(path, signal), restarted: true }
    }
  }

  function publish(next: Connection) {
    current = next
    for (const notify of listeners) notify()
  }
  async function refresh() {
    if (active || !listeners.size) return
    clearTimeout(timer)
    const controller = new AbortController()
    active = controller
    if (!current?.data) publish({ status: 'loading', data: null })
    try {
      const raw = await get('snapshot', controller.signal)
      if (profile) checkNetwork(profile, raw)
      const data = readSnapshot(raw)
      if (!controller.signal.aborted) publish({ status: data.status, data })
    } catch (error) {
      if (controller.signal.aborted) return
      const data = current?.data ?? null
      publish({
        status: data
          ? 'stale'
          : error instanceof Error && error.message === 'syncing'
            ? 'syncing'
            : 'offline',
        data,
      })
    } finally {
      if (active === controller) {
        active = undefined
        timer = setTimeout(refresh, 20000)
      }
    }
  }
  function subscribe(listener: () => void) {
    listeners.add(listener)
    if (listeners.size === 1) void refresh()
    return () => {
      listeners.delete(listener)
      if (!listeners.size) {
        clearTimeout(timer)
        active?.abort()
        active = undefined
        current = null
      }
    }
  }
  return {
    kind: 'testnet' as const,
    profile,
    demo: null,
    getSnapshot: (): Connection | null => current,
    subscribe,
    refresh,
    get,
    page,
  }
}

export type TestnetSource = ReturnType<typeof createTestnet>
export function connectNetwork(search: string) {
  const profile = selectNetwork(search)
  return createTestnet(profile.origin, fetch, profile)
}
export const testnet = connectNetwork('')
