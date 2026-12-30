import { useState, type PointerEvent } from 'react'
import { useCopy } from '../copy/index.ts'
import { usePlayer, type Block } from '../data/index.ts'
import { num, percentage, short } from '../lib/market.ts'
import { Crest, Icon, Rule } from './ui.tsx'

type Observation = Pick<Block, 'hit' | 'height'>
function points(blocks: Observation[], group: number) {
  const width = Math.max(3, Math.round(blocks.length / 12))
  // Equal-width buckets; expose exact height range and denominator on hover.
  return Array.from({ length: Math.ceil(blocks.length / width) }, (_, i) => {
    const part = blocks.slice(i * width, (i + 1) * width)
    const count = part.filter((b) => b.hit === group).length
    return { count, n: part.length, p: count / part.length, start: part[0].height, end: part.at(-1)!.height }
  })
}
function path(data: ReturnType<typeof points>, high: number) {
  return data
    .map(
      (b, i) =>
        (i ? 'L' : 'M') +
        ((i * 600) / (data.length - 1)).toFixed(2) +
        ',' +
        (185 - (b.p / high) * 166).toFixed(2),
    )
    .join(' ')
}
export function Spark({ index }: { index: number }) {
  const { groups, series } = usePlayer()
  const data = points(series(144), index),
    d = path(data, Math.max(0.2, ...data.map((b) => b.p)))
  const id = 'fade-' + index
  return (
    <svg
      className="spark"
      viewBox="0 0 600 200"
      preserveAspectRatio="none"
      aria-hidden="true"
      style={{ color: groups[index].color }}
    >
      <defs>
        <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
          <stop stopColor="currentColor" stopOpacity=".25" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={d + ' L600 205 H0Z'} fill={`url(#${id})`} />
      <path
        d={d}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  )
}
export function Trends({ initial, inspect }: { initial: number; inspect: (i: number) => void }) {
  const { groups, network, mappingHash, series, tip } = usePlayer()
  return <TrendPanel {...{ groups, network, mappingHash, series, tip, initial, inspect }} practice />
}

type ChartProps = {
  initial: number
  groups: { id: string; color: string; name: string; members: { address: string }[] }[]
  network: string
  mappingHash?: string
  tip: number
  series: (span: number) => Observation[]
  inspect: (index: number) => void
  practice?: boolean
}

export function TrendPanel({
  initial,
  groups,
  network,
  mappingHash,
  series,
  tip,
  inspect,
  practice,
}: ChartProps) {
  const t = useCopy()
  const [span, setSpan] = useState(144),
    [shown, set] = useState(
      Array.from({ length: Math.min(3, groups.length) }, (_, i) => (initial + i) % groups.length),
    )
  const [at, focus] = useState<number | null>(null)
  const blocks = series(span),
    n = blocks.length,
    start = blocks[0].height
  const lines = shown.map((i) => ({ i, g: groups[i], data: points(blocks, i) }))
  const high = Math.max(0.5, Math.ceil(Math.max(...lines.flatMap((l) => l.data.map((p) => p.p))) * 4) / 4)
  const last = lines[0].data.length - 1,
    ix = Math.min(last, at ?? last),
    point = lines[0].data[ix]
  const none = blocks.filter((b) => b.hit === null).length
  const track = (e: PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect()
    if (!box.width) return
    focus(Math.max(0, Math.min(last, Math.round(((e.clientX - box.left) * last) / box.width))))
  }
  return (
    <section className="panel analysis">
      <div className="panel-head">
        <h2>
          <Icon name="trend" />
          {t.trend}
        </h2>
        <div className="tabs">
          {[24, 72, 144].map((v) => (
            <button
              key={v}
              aria-pressed={v === span}
              onClick={() => {
                setSpan(v)
                focus(null)
              }}
            >
              {v} {t.blocks}
            </button>
          ))}
        </div>
      </div>
      <div className="subline">
        {network} · #{num(start)} – #{num(tip)} · {n} {t.blocks} · {t.skip} {none} ·{' '}
        {n === span
          ? t.noGaps
          : t.zh
            ? `连续历史不足，当前仅有 ${n} / ${span} 块`
            : `Partial history, ${n} of ${span} blocks available`}
        {mappingHash && (
          <>
            {' '}
            · {t.map} <span title={mappingHash}>{short(mappingHash, 6)}</span>
          </>
        )}
      </div>
      <div className="legend">
        {groups.map((g, i) => (
          <button
            key={g.id}
            aria-pressed={shown.includes(i)}
            style={{ color: g.color }}
            onClick={() =>
              set(
                shown.includes(i)
                  ? shown.length === 1
                    ? shown
                    : shown.filter((k) => k !== i)
                  : [...shown, i],
              )
            }
          >
            <i />
            {g.name}
          </button>
        ))}
      </div>
      <div
        className="plot"
        role="slider"
        aria-label={t.trend}
        tabIndex={0}
        aria-valuemin={0}
        aria-valuemax={last}
        aria-valuenow={ix}
        aria-valuetext={point.start + '–' + point.end}
        onKeyDown={(e) => {
          if (['ArrowRight', 'ArrowLeft'].includes(e.key)) {
            e.preventDefault()
            focus(Math.max(0, Math.min(last, ix + (e.key === 'ArrowRight' ? 1 : -1))))
          }
        }}
        onPointerDown={track}
        onPointerMove={track}
      >
        {[0, 1, 2, 3, 4].map((k) => (
          <div key={k} className="gridline" style={{ top: (19 + (166 * k) / 4) / 2 + '%' }}>
            <span>{Math.round(100 * high * (1 - k / 4))}%</span>
          </div>
        ))}
        <svg key={span} viewBox="0 0 600 200" preserveAspectRatio="none" aria-hidden="true">
          {lines.map(({ i, g, data }) => (
            <path
              key={i}
              d={path(data, high)}
              fill="none"
              stroke={g.color}
              strokeWidth="2.5"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
            />
          ))}
        </svg>
        <div className="cursor" style={{ left: (ix / last) * 100 + '%' }}>
          {lines.map(({ i, g, data }) => (
            <i
              key={i}
              style={{
                color: g.color,
                backgroundColor: g.color,
                top: (185 - (data[ix].p / high) * 166) / 2 + '%',
              }}
            />
          ))}
        </div>
      </div>
      <div className="chart-x">
        <span>#{num(start)}</span>
        <span>#{num(tip)}</span>
      </div>
      <div className="readout">
        <b>
          #{num(point.start)} – #{num(point.end)}
        </b>
        {lines.map(({ i, g, data }) => (
          <span key={i} style={{ color: g.color }}>
            {g.name} {data[ix].count}/{data[ix].n} · {percentage(data[ix].count, data[ix].n)}
          </span>
        ))}
      </div>
      <p className="hint">
        <Rule r={t.blockRule} />
      </p>
      <div className="spread-row labels">
        <span>{t.option}</span>
        <span>{t.blockCount}</span>
        <span>{t.blockShare}</span>
        <span />
      </div>
      {groups.map((g, i) => {
        const hits = blocks.filter((b) => b.hit === i).length
        return (
          <button key={g.id} className="spread-row" onClick={() => inspect(i)}>
            <span className="flex">
              {practice ? <Crest index={i} /> : <strong style={{ color: g.color }}>#{i + 1}</strong>}
              <span>
                <b className="mono">{short(g.members[0].address)}</b>
                <small>{g.name}</small>
              </span>
            </span>
            <b>
              {hits}/{n}
            </b>
            <strong>{percentage(hits, n)}</strong>
            <Icon name="right" />
          </button>
        )
      })}
    </section>
  )
}
