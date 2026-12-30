import { useEffect, useState } from 'react'
import { BetForm, Options, type Draft } from './components/BetForm.tsx'
import { Bets, Rankings } from './components/Bets.tsx'
import { Trends } from './components/Charts.tsx'
import { Notice } from './components/Notice.tsx'
import { RoundHeader, Schedule } from './components/RoundHeader.tsx'
import { Details, Help, Inspect } from './components/RoundInfo.tsx'
import { SamplePlayer, Settings } from './components/SamplePlayer.tsx'
import { locateStep, useReplayLink } from './lib/replay.ts'
import { TopBar } from './components/TopBar.tsx'
import { Icon, Modal, Rule } from './components/ui.tsx'
import { copies, CopyContext } from './copy/index.ts'
import { PlayerContext, usePlayer, type PlayerSource, type RoundView } from './data/index.ts'
import { time } from './lib/names.ts'
import { LivePlayer } from './components/LivePlayer.tsx'
import type { PracticeState } from './components/Practice.tsx'
import { short } from './lib/market.ts'
import { formatCkb } from './lib/format.ts'
import { RefsContext, useFeed, useLanguage, useShowRefs, useTheme } from './state.ts'

type Page = 'arena' | 'trends' | 'ranks' | 'bets'
type Overlay = 'help' | 'settings' | 'details' | 'saved' | number | null
export default function App({ source }: { source: PlayerSource }) {
  if (source.kind === 'testnet') return <LivePlayer source={source} />
  return (
    <PlayerContext value={{ ...source.getSnapshot(), demo: source.demo }}>
      <Player key={source.kind} />
    </PlayerContext>
  )
}

function Player() {
  const { groups, lobby, network, now: snapshotTime, demo } = usePlayer()
  const samplePlayback = demo?.playback
  const [language, setLanguage] = useLanguage(),
    t = copies[language]
  const [theme, choose] = useTheme(),
    [showRefs, setRefs] = useShowRefs(),
    feed = useFeed()
  const [replay, setReplay] = useState(
    () => !!samplePlayback && new URLSearchParams(globalThis.location?.search).has('replay'),
  )
  useReplayLink(replay)
  const params = new URLSearchParams(globalThis.location?.search)
  const initial = params.get('view')
  const [tab, setTab] = useState<Page>(
      initial === 'trends' || initial === 'ranks' || initial === 'bets' ? initial : 'arena',
    ),
    [dialog, open] = useState<Overlay>(null)
  const [eventId, select] = useState(() => Number(params.get('race'))),
    [index, setIndex] = useState(0)
  const [game, setGame] = useState<PracticeState | null>(null)
  const [clockId, resetClock] = useState(0)
  const [drafts, store] = useState<Draft[]>([])
  const [restored, setRestored] = useState<Draft | null>(null)
  const event = lobby.find((x) => x.event === eventId) ?? lobby[0]
  const [clock, setClock] = useState(snapshotTime)
  const now = demo ? clock : snapshotTime
  useEffect(() => {
    if (!demo) return
    const start = Date.now()
    const timer = window.setInterval(
      () => setClock(snapshotTime + Math.floor((Date.now() - start) / 1000)),
      1000,
    )
    return () => window.clearInterval(timer)
  }, [demo, snapshotTime, clockId])
  const current = (x: RoundView) => (demo ? demo.tick(x, now) : x)
  const active = demo && !replay && game?.round.steps[0].view.event === event.event ? game : null
  const r = replay && feed ? feed.view : active ? active.round.steps[active.step].view : current(event)
  const close = () => open(null),
    settings = () => open('settings')
  const go = (p: Page) => {
    setTab(p)
    close()
    window.scrollTo({ top: 0 })
  }
  const pick = (x: RoundView) => {
    setRestored(null)
    setReplay(false)
    select(x.event)
    setIndex(0)
    close()
    if (tab !== 'arena') go('arena')
  }
  const start = (id: string, focus = true) => {
    if (!samplePlayback) return
    setRestored(null)
    samplePlayback.selectScenario(id)
    const story = samplePlayback.getPlayback().scenarios.find((s) => s.id === id)
    if (story && focus) samplePlayback.goTo(locateStep(story))
    setReplay(true)
    setIndex(0)
    go('arena')
  }
  const save = (d: Draft) => {
    const source = replay ? samplePlayback?.getPlayback() : null
    const slip = source ? { ...d, replay: { id: source.scenarioId, step: source.stepIndex } } : d
    store((prev) => [slip, ...prev])
    open('saved')
  }
  const restore = (d: Draft) => {
    if (d.replay) {
      start(d.replay.id, false)
      samplePlayback?.goTo(d.replay.step)
    } else {
      const source = lobby.find((x) => x.event === d.event && x.pool === d.pool && x.period === d.period)
      if (!source) return
      pick(source)
    }
    setIndex(d.index)
    setRestored(d)
  }
  const play = (stake: bigint) => {
    if (!demo || replay || active) return
    const round = demo.playRound(r, index, stake)
    if (!round) return
    setGame({ round, step: 0 })
    setRestored(null)
    go('arena')
  }
  const reset = () => {
    setGame(null)
    setClock(snapshotTime)
    resetClock((x) => x + 1)
    setRestored(null)
    go('arena')
  }
  const resume = () => {
    if (!game) return
    pick(game.round.steps[0].view)
    setIndex(game.round.index)
    window.scrollTo({ top: 0 })
  }
  const chooseGroup = (i: number) => {
    setRestored(null)
    setIndex(i)
    if (window.matchMedia('(max-width: 860px)').matches)
      document.getElementById('ticket')?.scrollIntoView({
        block: 'start',
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      })
  }
  const leave = () => {
    pick(event)
    window.scrollTo({ top: 0 })
  }
  const showPlayer = () => {
    if (!samplePlayback) return
    if (replay && tab === 'arena') return leave()
    setReplay(true)
    go('arena')
  }
  const arena = tab === 'arena' && (
    <>
      {replay && feed?.status === 'stale' && (
        <div className="warning" role="status">
          {t.stale}
        </div>
      )}
      <RoundHeader
        key={r.event}
        r={r}
        stale={replay && feed?.status === 'stale'}
        details={() => open('details')}
      />
      <div className="arena-grid">
        <Options
          r={r}
          index={active?.round.index ?? index}
          readOnly={!!active}
          select={chooseGroup}
          inspect={open}
          trends={() => go('trends')}
        />
        <aside className="rail">
          {active && demo ? (
            <demo.PracticeTicket
              game={active}
              jump={(step) => setGame({ ...active, step })}
              reset={reset}
              details={() => open('details')}
            />
          ) : r.stage === 'betting_open' && !demo ? (
            <section className="panel pad" role="status">
              {t.readOnly}
            </section>
          ) : r.stage === 'betting_open' ? (
            <BetForm
              key={r.event}
              r={r}
              index={index}
              online={!replay || feed?.status === 'fresh'}
              initialStake={restored?.event === r.event ? restored.stake : undefined}
              play={replay ? undefined : play}
              save={save}
              inspect={open}
            />
          ) : (
            <Notice
              key={r.event + '-' + r.stage}
              r={r}
              details={() => open('details')}
              open={() => pick(lobby.find((x) => current(x).stage === 'betting_open') ?? lobby[0])}
            />
          )}
          <button className="explain" onClick={() => open('help')}>
            <Icon name="help" />
            <span>
              <b>{t.help}</b>
              <Rule r={t.shortPlay} />
            </span>
            <Icon name="right" />
          </button>
        </aside>
      </div>
    </>
  )
  return (
    <CopyContext value={t}>
      <RefsContext value={showRefs}>
        <TopBar
          {...{ tab, go, setLanguage, settings, event: event.event, count: drafts.length + (game ? 1 : 0) }}
          replay={replay && tab === 'arena'}
          toggleReplay={showPlayer}
          help={() => open('help')}
        />
        <main className={replay && tab === 'arena' ? 'wrap is-replay' : 'wrap'}>
          {tab === 'arena' &&
            (replay ? (
              <SamplePlayer start={start} exit={leave}>
                {arena}
              </SamplePlayer>
            ) : (
              <>
                <Schedule r={r} now={now} pick={pick} practice={game?.round.steps[game.step].view} />
                {arena}
              </>
            ))}
          {tab === 'trends' && <Trends initial={index} inspect={open} />}
          {tab === 'ranks' && <Rankings inspect={open} pick={pick} />}
          {tab === 'bets' && (
            <>
              {game && demo && <demo.PracticeReceipt game={game} resume={resume} />}
              <Bets drafts={drafts} pick={pick} restore={restore} />
            </>
          )}
          <footer>
            <span>
              {demo && <>{t.sampleTime} · </>}
              {network} · {time(r.now, t.zh)} UTC
            </span>
            {samplePlayback && (
              <button onClick={showPlayer}>
                <Icon name="play" size={15} />
                {replay && tab === 'arena' ? t.exit : t.playback}
              </button>
            )}
          </footer>
        </main>
        {dialog === 'details' && <Details r={r} pick={pick} close={close} />}
        {dialog === 'help' && <Help close={close} />}
        {dialog === 'settings' && (
          <Settings {...{ close, start, theme, choose, showRefs }} toggle={() => setRefs(!showRefs)} />
        )}
        {typeof dialog === 'number' && (
          <Inspect
            index={dialog}
            close={close}
            trend={() => {
              setIndex(dialog)
              go('trends')
            }}
          />
        )}
        {dialog === 'saved' && (
          <Modal title={t.saved} close={close}>
            <h3>
              #{drafts[0].event} · {short(groups[drafts[0].index].members[0].address)} ·{' '}
              {formatCkb(drafts[0].stake)}
            </h3>
            <p>
              {t.noSign} {t.draftNote}
            </p>
            <button className="primary" onClick={() => go('bets')}>
              {t.bets}
              <Icon name="arrow" />
            </button>
          </Modal>
        )}
      </RefsContext>
    </CopyContext>
  )
}
