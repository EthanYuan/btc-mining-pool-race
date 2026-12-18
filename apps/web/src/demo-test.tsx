import type { ReactNode } from 'react'
import { PlayerContext } from './data/index.ts'
import { createDemoSource } from './data/sample/index.ts'

export const source = createDemoSource()
export const { groups, lobby } = source.getSnapshot()
export const { playback, reportFor, observerExample } = source.demo

export function withDemo(children: ReactNode) {
  return <PlayerContext value={{ ...source.getSnapshot(), demo: source.demo }}>{children}</PlayerContext>
}
