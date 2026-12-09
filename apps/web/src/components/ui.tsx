import { useContext, useEffect, useRef, type ReactNode } from 'react'
import { useCopy, type RuleText } from '../copy/index.ts'
import { usePlayer } from '../data/index.ts'
import { RefsContext } from '../state.ts'

const symbols = {
  flag: 'M5 21V4m0 1c5-5 9 4 15-1v10c-6 5-10-4-15 1',
  bars: 'M3 20h18M5 16V9m5 7V5m5 11v-6m5 6V3',
  trend: 'M3 18l6-7 4 3 8-10m-6 0h6v6',
  trophy: 'M7 3h10v6c0 7-10 7-10 0V3ZM7 5H3v2q0 5 5 5m9-7h4v2q0 5-5 5m-4 3v5m-5 1h10',
  ticket: 'M3 5h18v5a2 2 0 0 0 0 4v5H3v-5a2 2 0 0 0 0-4V5Zm12 1v2m0 3v2m0 3v2',
  settings: 'M3 6h4m4 0h10M3 12h10m4 0h4M3 18h6m4 0h8M7 4h4v4H7zM13 10h4v4h-4zM9 16h4v4H9z',
  globe: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM2 12h20M12 2q-9 10 0 20 9-10 0-20Z',
  clock: 'M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 1 1 19 0ZM12 6v6l4 2',
  left: 'M15 5l-7 7 7 7',
  right: 'M9 5l7 7-7 7',
  down: 'M6 9l6 6 6-6',
  arrow: 'M4 12h16m-6-6 6 6-6 6',
  up: 'M5 19 19 5M7 5h12v12',
  x: 'M6 6l12 12M6 18 18 6',
  check: 'M4 12l5 5 11-11',
  list: 'M8 6h13M8 12h13M8 18h13M3 6h.5M3 12h.5M3 18h.5',
  block: 'M3 7l9-5 9 5v10l-9 5-9-5zM3 7l9 5 9-5m-9 5v10',
  help: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM9 9a3 3 0 1 1 4 3q-1 .5-1 2m0 3v.2',
  info: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 11v5m0-9v.5',
  layers: 'M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6',
  shield: 'M12 2c-3 2-6 3-9 3 0 11 3 14 9 17 6-3 9-6 9-17-3 0-6-1-9-3ZM8 12l3 3 5-6',
  wallet: 'M20 8V5H5a2 2 0 0 0 0 4h16v11H5q-2 0-2-2V7m18 6h-5v3h5',
  fire: 'M12 22c-8 0-11-9-4-15-1 3 0 5 1 5 4-4 3-7 3-10 11 8 10 20 0 20Z',
  play: 'M6 3v18l14-9z',
  pause: 'M7 4v16M17 4v16',
  return: 'M5 10a8 8 0 1 1 1 7m-1-7V4M5 10h6',
}
export function Icon({ name, size = 18 }: { name: keyof typeof symbols; size?: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.85"
      strokeLinecap="round"
      strokeLinejoin="round"
      viewBox="0 0 24 24"
    >
      <path d={symbols[name]} />
    </svg>
  )
}
export function Horse({ size = 36 }: { size?: number }) {
  return (
    <svg className="horse" width={size} height={size} viewBox="0 0 48 44" aria-hidden="true">
      <path
        fill="currentColor"
        d="M1 22 14 9l13-3 6-5-1 7 4-4 1 9 10 11-4 7-5-1-5-5-7-2 4 5-2 6-11 8H5l13-13 6-11-7 1L4 31l7-10z"
      />
      <path fill="var(--ink)" d="m27 15 8 1-2 3zM38 24l4 1-1 2zM12 15l12-6-6 6z" />
    </svg>
  )
}
export function Crest({ index }: { index: number }) {
  const { groups } = usePlayer()
  const g = groups[index]
  return (
    <span className="crest" style={{ color: g.color }} aria-hidden="true">
      <svg viewBox="0 0 44 46" width="44" height="46">
        <path d="M22 2 41 8v11q-1 16-19 25Q4 35 3 19V8Z" fill="currentColor" opacity=".16" />
        <path
          d="M22 2 41 8v11q-1 16-19 25Q4 35 3 19V8Z"
          stroke="currentColor"
          strokeWidth="1.6"
          fill="none"
        />
        <path
          d={
            [
              'M8 27 14 14l14-4-3 6 7-1 4 5-5 1-4 7-9 6 3-9-8 5 5-10z',
              'M7 27 37 12 27 23l6 1-10 3-6 6 1-6-7 3 3-5z',
              'M22 35Q8 34 14 17l4 6q6-6 4-15 20 22 0 27Z',
              'M22 9l6 9 8 2-10 5-4 10-4-10-10-5 8-2z',
              'M9 29 22 9l13 20-13-6z',
              'M22 8l11 12-11 15-11-15z',
              'M21 9h12L22 20h8L14 35l5-12h-7z',
              'M8 29 22 10l14 19-14-5z',
            ][index]
          }
          fill="currentColor"
        />
      </svg>
    </span>
  )
}
export function Rule({ r }: { r: RuleText }) {
  const refs = useContext(RefsContext)
  return (
    <span>
      {r.text}
      {refs && <small className="ref"> · {r.src}</small>}
    </span>
  )
}
export function Modal({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const t = useCopy()
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current!
    const opener = document.activeElement
    d.showModal()
    return () => {
      d.close()
      if (opener instanceof HTMLElement && opener.isConnected && document.activeElement === document.body) {
        opener.focus({ preventScroll: true })
      }
    }
  }, [])
  return (
    <dialog
      ref={ref}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
      aria-label={title}
    >
      <div className="modal-body">
        <div className="modal-head">
          <h2>{title}</h2>
          <button type="button" className="square" aria-label={t.close} onClick={close}>
            <Icon name="x" />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
export function Line({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div className="line">
      <span>{label}</span>
      <strong>{children}</strong>
    </div>
  )
}
export function GroupInfo({ index }: { index: number }) {
  const { groups } = usePlayer()
  const t = useCopy(),
    g = groups[index]
  return (
    <div className="group-info">
      <b>
        {t.options} · {String(index + 1).padStart(2, '0')}
      </b>
      {g.members.map((m) => (
        <div key={m.script}>
          <code>{m.address}</code>
          {m.address !== m.script && <code className="muted">{m.script}</code>}
        </div>
      ))}
      <small>
        {g.name} · {t.hint} {g.tags.join(' ') || t.noTag}
      </small>
      <small>{t.identity}</small>
      <code>{g.id}</code>
    </div>
  )
}
