import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useCopy } from '../copy/index.ts'
import { num } from '../lib/market.ts'
import { Icon, Modal } from './ui.tsx'

export type Filter = 'all' | 'live' | 'future' | 'past'
const filters = ['all', 'live', 'future', 'past'] as const
export type Card = {
  key: string
  event?: number
  targetHeight: number
  bucket: Exclude<Filter, 'all'>
  name: string
  title?: ReactNode
  search: string
  label: string
  stage: string
  amount: string
  open?: boolean
}
export function ScheduleStrip({
  items, selected, filter, setFilter, pick, empty, children,
}: {
  items: Card[]
  selected?: string
  filter: Filter
  setFilter: (next: Filter) => void
  pick: (key: string) => void
  empty?: ReactNode
  children?: ReactNode
}) {
  const t = useCopy()
  const [search, setSearch] = useState(false)
  const [query, update] = useState('')
  const liveCount = items.filter((x) => x.bucket === 'live').length
  const visible = filter === 'all'
    ? items
    : items.filter((x) => x.bucket === filter)
  // Never split the live field. Links and search choose the page containing the selected period.
  const size = filter === 'all' || filter === 'live' ? Math.max(12, liveCount) : 12
  const page = Math.floor(Math.max(0, visible.findIndex((x) => x.key === selected)) / size)
  const pages = Math.ceil(visible.length / size)
  const cards = visible.slice(page * size, (page + 1) * size)
  const selectedIndex = cards.findIndex(x => x.key === selected)
  const strip = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const list = strip.current
    const active = list?.querySelector<HTMLElement>('[aria-pressed=true]')
    if (!list || !active || list.scrollWidth <= list.clientWidth) return
    const left = active.getBoundingClientRect().left - list.getBoundingClientRect().left
    if (left < 0 || left + active.offsetWidth > list.clientWidth) list.scrollLeft += left
  }, [selected, selectedIndex, page, filter])
  const choose = (item: Card) => {
    setSearch(false)
    update('')
    pick(item.key)
  }
  const term = query.trim().toLowerCase()
  const height = term.replace(/^#/, '').replaceAll(',', '')
  const results = items.filter((x) =>
    String(x.targetHeight) === height ||
    (/^#\d+$/.test(term) ? String(x.event) === term.slice(1)
      : [x.event ?? '', x.name, x.search].join(' ').toLowerCase().includes(term)),
  )
  const target = (item: Card) => (
    <span className="room-target">
      <span>{t.btcTarget}</span>
      <strong>#{num(item.targetHeight)}</strong>
    </span>
  )
  return (
    <section className="schedule" aria-label={t.events}>
      <div className="spaced flex">
        <div className="filters">
          {filters.map((f) => (
            <button key={f} aria-pressed={filter === f} onClick={() => setFilter(f)}>
              {t[f]}
              {f === 'live' && <small>{liveCount}</small>}
            </button>
          ))}
        </div>
        <div className="tools">
          <button className="square" title={t.search} aria-label={t.search} onClick={() => setSearch(true)}>
            <Icon name="search" size={16} />
          </button>
          {pages > 1 && (
            <>
              <button className="square" aria-label={t.prev} disabled={!page} onClick={() => pick(visible[(page-1)*size].key)}>
                <Icon name="left" size={15} />
              </button>
              <small className="mono" aria-live="polite">{page+1} / {pages}</small>
              <button className="square" aria-label={t.next} disabled={page+1 >= pages} onClick={() => pick(visible[(page+1)*size].key)}>
                <Icon name="right" size={15} />
              </button>
            </>
          )}
        </div>
      </div>
      <div className="strip schedule-grid" ref={strip}>
        {cards.map((x) => (
          <button
            key={x.key}
            className="room"
            data-id={x.key}
            data-open={x.open}
            aria-pressed={x.key === selected}
            onClick={() => choose(x)}
          >
            <span className="spaced flex">
              <span className={'status ' + x.stage}><i />{x.label}</span>
              {x.event !== undefined && <span className="mono">#{x.event}</span>}
            </span>
            <span className="spaced flex">
              <b>{x.title ?? x.name}</b>
              <small>{x.amount}</small>
            </span>
            {target(x)}
          </button>
        ))}
      </div>
      {!visible.length && <p className="pool-empty" role="status">{empty ?? t.empty}</p>}
      {children}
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
              key={x.key}
              onClick={() => {
                setFilter('all')
                choose(x)
              }}
            >
              {x.event !== undefined && <b>#{x.event}</b>}
              <span className="schedule-result">{x.name}{target(x)}</span>
              <span className={'status ' + x.stage}>{x.label}</span>
              <Icon name="right" />
            </button>
          ))}
        </Modal>
      )}
    </section>
  )
}
