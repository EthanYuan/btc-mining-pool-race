// Static output of the independent observer, isolated from the sample lobby.
import example from './observer.json'
import type { RoundView } from '../types.ts'

export const observerExample = example
export const sampleIdentity = { genesis: example.genesis, operator: example.operator }

export function reportFor(r: Pick<RoundView, 'observerIdentity'>) {
  const id = r.observerIdentity
  return id &&
    example.sample &&
    example.schema === 1 &&
    id.genesis === example.genesis &&
    id.operator === example.operator &&
    example.summary.expected > 0 &&
    example.summary.sealed > 0
    ? example
    : null
}
