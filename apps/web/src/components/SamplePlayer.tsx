import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useCopy } from '../copy/index.ts'
import { usePlayer } from '../data/index.ts'
import { usePlayback, type ThemeChoice } from '../state.ts'
import { Icon, Modal } from './ui.tsx'

export function Settings({
  close,
  showRefs,
  toggle,
  theme,
  choose,
  start,
}: {
  close: () => void
  showRefs: boolean
  toggle: () => void
  theme: ThemeChoice
  choose: (c: ThemeChoice) => void
  start: (id: string) => void
}) {
  const { demo } = usePlayer()
  const t = useCopy()
  const samplePlayback = demo?.playback
  return (
    <Modal close={close} title={demo ? t.settings : t.display}>
      <div className="flex spaced">
        <b>{t.theme}</b>
        <div className="tabs">
          {(['dark', 'light', 'auto'] as const).map((x) => (
            <button key={x} aria-pressed={x === theme} onClick={() => choose(x)}>
              {t[x]}
            </button>
          ))}
        </div>
      </div>
      <label className="toggle">
        {t.references}
        <input type="checkbox" checked={showRefs} onChange={toggle} />
      </label>
      {samplePlayback && (
        <>
          <h3>{t.playback}</h3>
          <p className="hint">{t.noSign}</p>
          {samplePlayback.getPlayback().scenarios.map(({ id: key }, i) => (
            <button key={key} className="story" onClick={() => start(key)}>
              <span className="mono">{String(i + 1).padStart(2, '0')}</span>
              {t.scenarios[key as keyof typeof t.scenarios]}
              <Icon name="play" size={14} />
            </button>
          ))}
        </>
      )}
    </Modal>
  )
}

interface PlayerProps {
  start: (id: string) => void
  exit: () => void
  children: ReactNode
}
export function SamplePlayer({ start, exit, children }: PlayerProps) {
  const { demo } = usePlayer()
  const t = useCopy(),
    play = usePlayback(),
    p = demo?.playback
  const [expanded, expand] = useState(false)
  const [playing, setPlaying] = useState(false)
  const track = useRef<HTMLDivElement>(null)
  const active = play?.scenarioId,
    index = play?.stepIndex
  useEffect(() => {
    const el = track.current
    const item = el?.querySelector<HTMLElement>('[aria-current="step"]')
    if (!item || !el) return
    el.scrollTo({
      left: Math.max(0, item.offsetLeft - (el.clientWidth - item.offsetWidth) / 2),
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    })
  }, [active, index])
  // A replay advances the existing sample source only. Manual interaction
  // takes precedence, including a keyboard click or opening the settings.
  useEffect(() => {
    if (!playing || !p || !play) return
    const pause = () => setPlaying(false)
    const interrupt = (event: Event) => {
      if (!(event.target instanceof Element && event.target.closest('[data-autoplay]'))) pause()
    }
    const timer = window.setTimeout(() => {
      if (document.hidden || !play.online || document.querySelector('dialog[open]')) return pause()
      const story = play.scenarios.find((s) => s.id === play.scenarioId)!
      if (play.stepIndex + 2 >= story.steps.length) pause()
      p.next()
    }, 3000)
    document.addEventListener('visibilitychange', pause)
    // Let React apply controlled input values before pausing playback.
    document.addEventListener('click', interrupt)
    document.addEventListener('input', interrupt)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', pause)
      document.removeEventListener('click', interrupt)
      document.removeEventListener('input', interrupt)
    }
  }, [playing, play, p])
  if (!p || !play) return children
  const { stepIndex: i, scenarioId: id, online } = play
  const story = play.scenarios.find((s) => s.id === id)!
  const list = story.steps
  const playLabel = playing ? t.pauseReplay : t.autoPlay
  const title = (key: string) => t.scenarios[key as keyof typeof t.scenarios]
  const stepTitle = (key: string) => t.stepNames[key as keyof typeof t.stepNames]
  return (
    <div className="replay-shell">
      <aside className="scenario-menu panel" aria-label={t.scenarioList}>
        <div className="scenario-heading">
          <Icon name="list" size={16} />
          {t.scenarioList}
          <b>{play.scenarios.length}</b>
        </div>
        <button
          className="scenario-toggle"
          aria-expanded={expanded}
          aria-controls="scenarios"
          onClick={() => expand(!expanded)}
        >
          <Icon name="play" size={16} />
          <b>{title(id)}</b>
          <span>{t.changeScenario}</span>
          <Icon name="down" size={16} />
        </button>
        <div id="scenarios" className={expanded ? 'expanded' : ''}>
          {play.scenarios.map((s, n) => (
            <button
              key={s.id}
              data-scenario={s.id}
              aria-pressed={id === s.id}
              onClick={() => {
                expand(false)
                start(s.id)
              }}
            >
              <span>{String(n + 1).padStart(2, '0')}</span>
              <b>{title(s.id)}</b>
              {s.id === id && <Icon name="play" size={13} />}
            </button>
          ))}
        </div>
      </aside>
      <div className="replay-canvas">
        <section className="playbar panel" aria-label={t.playback}>
          <div className="play-actions">
            <span className="play-tag">
              <Icon name="play" size={13} />
              {t.sample}
            </span>
            <b className="playing-title">{title(id)}</b>
            <div className="play-buttons">
              <button
                className="square auto-play"
                data-autoplay={playing ? 'playing' : 'paused'}
                aria-label={playLabel}
                title={playLabel}
                disabled={!online}
                onClick={() => {
                  if (!playing && i === list.length - 1) p.restart()
                  setPlaying(!playing)
                }}
              >
                <Icon name={playing ? 'pause' : 'play'} size={15} />
              </button>
              <button className="square" aria-label={t.restart} title={t.restart} onClick={p.restart}>
                <Icon name="return" size={16} />
              </button>
              <button className="square" aria-label={t.prevStep} disabled={!i} onClick={p.prev}>
                <Icon name="left" size={16} />
              </button>
              <span aria-live="polite">
                {i + 1} / {list.length}
              </span>
              <button
                className="square"
                aria-label={t.nextStep}
                disabled={i === list.length - 1}
                onClick={p.next}
              >
                <Icon name="right" size={16} />
              </button>
            </div>
            <label>
              <input
                type="checkbox"
                checked={!online}
                onChange={(e) => p.setOnline(!e.currentTarget.checked)}
              />
              {t.offline}
            </label>
            <button className="leave-replay" onClick={exit}>
              {t.exit}
              <Icon name="x" size={15} />
            </button>
          </div>
          <div
            className="steps-track"
            data-playing={playing}
            ref={track}
            role="group"
            aria-label={t.stepList}
          >
            {list.map((step, n) => (
              <button
                key={step.id}
                data-step={step.id}
                aria-current={i === n ? 'step' : undefined}
                onClick={() => p.goTo(n)}
              >
                <span>{n + 1}</span>
                {stepTitle(step.id)}
              </button>
            ))}
          </div>
          <input
            type="range"
            min="0"
            max={list.length - 1}
            value={i}
            aria-label={t.step}
            aria-valuetext={stepTitle(list[i].id)}
            onChange={(e) => p.goTo(Number(e.target.value))}
          />
        </section>
        {children}
      </div>
    </div>
  )
}
