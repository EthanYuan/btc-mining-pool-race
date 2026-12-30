import { left } from '../lib/market.ts'

// Follow the three manes in the banner. The artwork stays still and never
// suggests a position or a winner. Each stroke runs from the mane to its wake.
const trails = [
  ['#d6ff47', 'M995 22 C919 35 879 3 779 30 S682 8 607 17'],
  ['#f0ffa0', 'M948 44 Q884 10 805 42 T641 32'],
  ['#88ed25', 'M945 35 Q844 51 800 27 T701 25'],
  ['#31f6ec', 'M780 53 C715 67 713 32 609 72 S495 65 408 82'],
  ['#48dbe5', 'M760 82 C672 42 669 108 580 91 S475 60 421 84'],
  ['#bafffa', 'M714 74 C679 73 638 92 602 98 S506 94 458 94'],
  ['#ff9833', 'M626 122 C586 100 543 151 474 132 S401 137 354 124'],
  ['#ffc16a', 'M605 109 C568 141 530 105 475 115 S442 97 380 111'],
  ['#ff792f', 'M561 150 C489 157 499 180 387 168'],
] as const

export function RaceWind() {
  return (
    <svg className="wind" viewBox="0 0 1200 240" preserveAspectRatio="none" aria-hidden="true">
      {trails.map(([color, d], i) => (
        <path
          key={d}
          d={d}
          fill="none"
          stroke={color}
          pathLength={100}
          strokeLinecap="round"
          strokeDasharray={i % 3 ? '0.3 5 1 2 0.2 7 4 124' : '0.5 4 10 4 1 3 0.5 125'}
          style={{ animationDelay: -i * 0.57 + 's', animationDuration: 1.7 + (i % 4) * 0.47 + 's' }}
        />
      ))}
      {trails.map(([color, d], i) => (
        <circle
          key={d}
          cx={544 + (i % 3) * 134 + i * 12}
          cy={218 - (i % 4) * 13}
          r={i % 2 ? 1.15 : 1.65}
          fill={color}
          style={{ animationDelay: -i * 0.83 + 's', animationDuration: 2.45 + (i % 3) * 0.45 + 's' }}
        />
      ))}
    </svg>
  )
}

export function ClockDigits({ seconds }: { seconds: number }) {
  const value = left(Math.max(0, seconds))
  return (
    <b role="timer" aria-label={value}>
      {Array.from(value, (digit, i) => (
        <i key={i + '-' + digit} aria-hidden="true">{digit}</i>
      ))}
    </b>
  )
}

export function Confirmations({ depth }: { depth: number }) {
  return (
    <div className="confirmations" aria-hidden="true">
      {[1, 2, 3, 4, 5].map((block) => (
        <i key={block} data-confirmed={block <= depth} style={{ animationDelay: block * 55 + 'ms' }} />
      ))}
    </div>
  )
}
