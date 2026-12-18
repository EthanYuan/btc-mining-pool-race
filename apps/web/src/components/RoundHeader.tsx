import { useState } from 'react'
import { ScheduleStrip, type Filter } from './ScheduleStrip.tsx'
import { useCopy } from '../copy/index.ts'
import { usePlayer, type RoundView } from '../data/index.ts'
import { ClockDigits, RaceWind } from './Motion.tsx'
import { bucket, num, pot, short } from '../lib/market.ts'
import { eventName, time } from '../lib/names.ts'
import { Icon } from './ui.tsx'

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
  const lobby = directory.map((x) => (practice?.event === x.event ? practice : demo.tick(x, now)))
  const [preferred, set] = useState<Filter>('all')
  const filter = preferred === bucket(r) ? preferred : 'all'
  return (
    <ScheduleStrip
      items={lobby.map((x) => ({
        key: String(x.event),
        event: x.event,
        targetHeight: x.height,
        bucket: bucket(x),
        label: t.stage[x.stage],
        name: eventName(x, t.zh),
        stage: x.stage,
        search: x.pool + ' ' + x.pool + x.period,
        amount: x.stage === 'planned' ? time(x.opens, t.zh, false) : num(pot(x)) + ' CKB',
      }))}
      selected={String(r.event)}
      filter={filter}
      setFilter={(f) => {
        set(f)
        if (f !== 'all' && f !== bucket(r)) {
          const first = lobby.find((x) => bucket(x) === f)
          if (first) pick(first)
        }
      }}
      pick={(id) => {
        const found = lobby.find((x) => String(x.event) === id)
        if (found) pick(found)
      }}
    />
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
  const { groups } = usePlayer()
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
          {!planned && <em>CKB</em>}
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
            <span className="countdown" title={t.simulated}>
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
