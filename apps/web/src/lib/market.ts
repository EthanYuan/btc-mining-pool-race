import type { RoundView } from '../data/index.ts'

export const canEnter = (r: RoundView, online: boolean) =>
  online &&
  r.stage === 'betting_open' &&
  r.now < r.opens + 3600 &&
  r.checks.length === 9 &&
  r.checks.every(Boolean)
export const percentage = (part: number, total: number) =>
  total ? ((100 * part) / total).toFixed(1) + '%' : '—'
export const pot = (r: RoundView) => r.fresh + r.carry
export const bucket = (r: RoundView) =>
  r.stage === 'planned' ? 'future' : r.stage === 'settled' ? 'past' : 'live'
export const short = (s: string, n = 9) => (s.length > n + 6 ? s.slice(0, n) + '…' + s.slice(-6) : s)
export const num = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 8 })
export const left = (seconds: number) =>
  [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map((n) => String(n).padStart(2, '0'))
    .join(':')
