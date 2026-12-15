import { useEffect, useRef, useState } from 'react'
import { useCopy } from '../copy/index.ts'
import { usePlayer, type RoundView } from '../data/index.ts'
import { ClockDigits, RaceWind } from './Motion.tsx'
import { bucket, num, pot, short } from '../lib/market.ts'
import { eventName, time } from '../lib/names.ts'
import { Icon, Modal } from './ui.tsx'

type Filter = 'all' | 'live' | 'future' | 'past'
const filters = ['all', 'live', 'future', 'past'] as const
export function Schedule({
  r,
  pick,
  now,
  practice,
}: {
  r: RoundView
  now: number
  pick: (r: RoundView) => void
  practice?: RoundView
}) {
  const { lobby: directory, demo } = usePlayer()
  const t = useCopy()
  const lobby = demo
    ? directory.map((x) => (practice?.event === x.event ? practice : demo.tick(x, now)))
    : directory
  const [preferred, set] = useState<Filter>('all')
  const filter = preferred === bucket(r) ? preferred : 'all'
  const [search, setSearch] = useState(false)
  const [query, update] = useState('')
  const strip = useRef<HTMLDivElement>(null)
  const visible = filter === 'all' ? lobby : lobby.filter((x) => bucket(x) === filter)
  const drag = useRef<{ x: number; left: number; moved: boolean } | null>(null)
  const filterBy = (f: Filter) => {
    set(f)
    if (f !== 'all' && f !== bucket(r)) {
      const first = lobby.find((x) => bucket(x) === f)
      if (first) pick(first)
    }
    if (strip.current && f !== 'all' && f !== bucket(r)) strip.current.scrollLeft = 0
  }
  const choose = (x: RoundView) => {
    setSearch(false)
    update('')
    pick(x)
  }
  useEffect(() => {
    const list = strip.current
    if (!list) return
    const current = list.querySelector<HTMLElement>('[aria-pressed=true]')
    if (!current) {
      list.scrollLeft = 0
      return
    }
    const x = current.offsetLeft
    if (x < list.scrollLeft || x + current.offsetWidth > list.scrollLeft + list.clientWidth)
      list.scrollLeft = Math.max(0, x - (list.clientWidth - current.offsetWidth) / 2)
  }, [r.event, filter])
  const move = (n: number) => {
    const list = strip.current!
    list.scrollBy({
      left:
        n *
        ((list.firstElementChild?.clientWidth ?? 190) + 12) *
        Math.max(1, Math.floor(list.clientWidth / 410)),
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    })
  }
  const results = lobby.filter((x) =>
    (x.event + ' ' + x.pool + ' ' + eventName(x, t.zh))
      .toLowerCase()
      .includes(query.trim().replace(/^#/, '').toLowerCase()),
  )
  return (
    <section className="schedule" aria-label={t.events}>
      <div className="spaced flex">
        <div className="filters">
          {filters.map((f) => (
            <button key={f} aria-pressed={filter === f} onClick={() => filterBy(f)}>
              {t[f]}
              {f === 'live' && <small>{lobby.filter((x) => bucket(x) === 'live').length}</small>}
            </button>
          ))}
        </div>
        <div className="tools">
          <button className="square" title={t.search} aria-label={t.search} onClick={() => setSearch(true)}>
            <Icon name="search" size={16} />
          </button>
          <button className="square" aria-label={t.prev} onClick={() => move(-1)}>
            <Icon name="left" size={15} />
          </button>
          <button className="square" aria-label={t.next} onClick={() => move(1)}>
            <Icon name="right" size={15} />
          </button>
        </div>
      </div>
      <div
        className="strip"
        ref={strip}
        onPointerDown={(e) => {
          drag.current =
            e.pointerType === 'mouse' && e.button === 0
              ? { x: e.clientX, left: e.currentTarget.scrollLeft, moved: false }
              : null
        }}
        onPointerMove={(e) => {
          const d = drag.current
          if (!d || !(e.buttons & 1)) return
          if (!d.moved && Math.abs(e.clientX - d.x) < 5) return
          d.moved = true
          e.currentTarget.setPointerCapture(e.pointerId)
          e.currentTarget.scrollLeft = d.left + d.x - e.clientX
        }}
        onClickCapture={(e) => {
          if (drag.current?.moved && e.detail) e.stopPropagation()
          drag.current = null
        }}
      >
        {visible.map((x) => (
          <button key={x.event} className="room" aria-pressed={x.event === r.event} onClick={() => choose(x)}>
            <span className="spaced flex">
              <span className={'status ' + x.stage}>
                <i />
                {t.stage[x.stage]}
              </span>
              <span className="mono">#{x.event}</span>
            </span>
            <span className="spaced flex">
              <b>{eventName(x, t.zh)}</b>
              <small>{x.stage === 'planned' ? time(x.opens, t.zh, false) : num(pot(x)) + ' CKB'}</small>
            </span>
          </button>
        ))}
      </div>
      {search && (
        <Modal title={t.events} close={() => setSearch(false)}>
          <input
            className="search"
            type="search"
            aria-label={t.search}
            placeholder={t.search}
            value={query}
            onChange={(e) => update(e.target.value)}
          />
          {!results.length && <p>{t.empty}</p>}
          {results.map((x) => (
            <button
              className="story"
              key={x.event}
              onClick={() => {
                set('all')
                choose(x)
              }}
            >
              <b>#{x.event}</b>
              {eventName(x, t.zh)}
              <span className={'status ' + x.stage}>{t.stage[x.stage]}</span>
              <Icon name="right" />
            </button>
          ))}
        </Modal>
      )}
    </section>
  )
}

export function RoundHeader({
  r,
  details,
  stale = false,
}: {
  r: RoundView
  details: () => void
  stale?: boolean
}) {
  const { groups, demo } = usePlayer()
  const hit = r.blocks.at(-1)?.hit
  const t = useCopy(),
    planned = r.stage === 'planned',
    open = r.stage === 'betting_open'
  const seconds = r.opens + 3600 - r.now
  const awarded = r.stage === 'settled' && r.outcome === 'prize' && hit != null
  const moving =
    !stale && ['betting_open', 'collect', 'seal', 'commit', 'watch', 'depth', 'spv'].includes(r.stage)
  return (
    <section className="hero" data-stage={r.stage} data-stale={stale} aria-label={t.total}>
      <div className="art" />
      {moving && <RaceWind />}
      <div className="speed" />
      <div className="hero-content">
        <div className="eyebrow">
          <span key={r.stage} className={'status ' + r.stage}>
            <i />
            {t.stage[r.stage]}
          </span>
          <button onClick={details}>
            #{r.event} <span>/</span> {eventName(r, t.zh)} <Icon name="right" size={14} />
          </button>
        </div>
        <h1>{planned ? t.starts : t.total}</h1>
        <div className={'jackpot' + (planned ? ' date' : '')}>
          <span key={planned ? 'planned' : pot(r)}>{planned ? time(r.opens, t.zh) : num(pot(r))}</span>
          <em>{planned ? 'UTC' : 'CKB'}</em>
        </div>
        {!planned && (
          <button className="split" onClick={details}>
            <Icon name="layers" size={16} />
            {t.carried} <b>{num(pot(r) - r.fresh)}</b>
            <i>+</i>
            {t.fresh} <b>{num(r.fresh)}</b>
            <Icon name="right" size={13} />
          </button>
        )}
        <div className="meta">
          {open && (
            <span className="countdown" title={demo ? t.simulated : undefined}>
              <Icon name="clock" size={16} />
              {t.closes} <ClockDigits seconds={seconds} />
            </span>
          )}
          <span>
            <Icon name="block" size={16} />
            {t.target} <b>#{num(r.height)}</b>
          </span>
        </div>
      </div>
      {open && (
        <div className="time-rail" aria-hidden="true">
          <i style={{ transform: 'scaleX(' + Math.max(0, Math.min(1, seconds / 3600)) + ')' }} />
        </div>
      )}
      {r.blocks.length > 0 && (
        <button className="finish-card" data-awarded={awarded} onClick={details}>
          <Icon name={awarded ? 'trophy' : 'block'} />
          <span>
            {r.stage === 'settled' ? t.confirmedResult : t.provisional}
            <b>
              {hit != null ? short(groups[hit].members[0].address, 6) + ' · ' + groups[hit].name : t.noResult}
            </b>
          </span>
          {r.outcome !== 'waiting' && (
            <strong>
              {r.stage !== 'settled' && t.estimated + ' '}
              {t[r.outcome]}
            </strong>
          )}
        </button>
      )}
      <button className="hero-link" onClick={details}>
        {t.details} <Icon name="up" size={14} />
      </button>
    </section>
  )
}
