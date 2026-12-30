import { useState, useEffect, useEffectEvent } from 'react'
import type { Snapshot } from './feed.ts'

// Keep the last result on an outage, but never show it for a different
// period, lock or page. Cancel pending reads on selection changes and exit.
export function useRead<T>(
  key: string | null,
  snapshot: Snapshot,
  load: (signal: AbortSignal) => Promise<T>,
  reuse = false,
) {
  const [last, setLast] = useState<{ key: string; value?: T; failed: boolean }>()
  // An admitted roster changes only when the round cell changes. A failed
  // read can retry on the next snapshot, even if the cell stayed the same.
  const cached = reuse && last?.key === key
  const refresh = !reuse || (cached && last.failed) ? snapshot : cached ? null : key
  const read = useEffectEvent(load)
  useEffect(() => {
    if (!key || !refresh) return
    const controller = new AbortController()
    read(controller.signal)
      .then((value) => {
        if (!controller.signal.aborted) setLast({ key, value, failed: false })
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setLast((prev) => ({ key, failed: true, value: prev?.key === key ? prev.value : undefined }))
      })
    return () => controller.abort()
  }, [key, refresh])
  return last?.key === key ? last : undefined
}
