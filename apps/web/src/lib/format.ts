import type { Hex, Sat, Shannon, UnixSeconds } from '../data/index.ts'

const THOUSANDS = /\B(?=(\d{3})+(?!\d))/g

/** Writes an integer amount of the smallest unit as a decimal number, without trailing zeros. */
function decimal(value: bigint, decimals: number): string {
  const abs = value < 0n ? -value : value
  const base = 10n ** BigInt(decimals)
  const whole = (abs / base).toString().replace(THOUSANDS, ',')
  const fraction = (abs % base).toString().padStart(decimals, '0').replace(/0+$/, '')
  return `${value < 0n ? '-' : ''}${whole}${fraction ? `.${fraction}` : ''}`
}

export const ckbValue = (amount: Shannon) => decimal(amount, 8)
export const formatCkb = (amount: Shannon) => `${ckbValue(amount)} CKB`
export const formatBtc = (amount: Sat) => `${decimal(amount, 8)} BTC`

/** A share of a total as a percentage with at most two decimals. For display only. */
export function formatShare(part: bigint, total: bigint): string {
  if (total === 0n) return '–'
  return `${decimal((part * 10_000n) / total, 2)}%`
}

export const formatBps = (bps: number) => `${decimal(BigInt(bps), 2)}%`

/** Localise the date and wait units, keeping the same UTC instant in both languages. */
export function timeFormats(locale: string, timeZone?: string) {
  const date = new Intl.DateTimeFormat(locale, {
    timeZone,
    timeZoneName: 'shortOffset',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  })
  const unit = (name: string) => new Intl.NumberFormat(locale, { style: 'unit', unit: name, unitDisplay: 'long' })
  const hours = unit('hour')
  const minutes = unit('minute')
  const seconds = unit('second')
  return {
    time: (t: UnixSeconds) => date.format(t * 1000),
    duration: (s: number) => {
      if (s % 3600 === 0) return hours.format(s / 3600)
      if (s % 60 === 0) return minutes.format(s / 60)
      return seconds.format(s)
    },
  }
}

export const formatInt = (n: number) => n.toLocaleString('en-US')

export function shortHex(hex: Hex, head = 6, tail = 4): string {
  const body = hex.startsWith('0x') ? hex.slice(2) : hex
  return body.length <= head + tail ? hex : `0x${body.slice(0, head)}…${body.slice(-tail)}`
}
