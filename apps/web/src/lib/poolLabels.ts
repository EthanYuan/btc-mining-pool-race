import { short } from './market.ts'

// Positions refer to the operator's append-only watch list, never to a sorted page of rounds.
export function poolCode(id: string, pools: readonly string[] = []) {
  let n = pools.indexOf(id) + 1
  if (!n) return short(id, 5)
  let code = ''
  while (n > 0) {
    n--
    code = String.fromCharCode(65 + (n % 26)) + code
    n = Math.floor(n / 26)
  }
  return code
}

export function splitPeriods<T extends { outcome: string }>(items: T[]) {
  return {
    current: items.filter((item) => item.outcome === 'waiting'),
    past: items.filter((item) => item.outcome !== 'waiting'),
  }
}
