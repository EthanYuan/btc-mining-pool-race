import { RaceWallet } from './RaceWallet.tsx'
import { canWrite } from '../wallet.ts'
import { useEffect, useEffectEvent, useState } from 'react'
import { useCopy } from '../copy/index.ts'
import {
  isHash,
  readBets,
  readRoster,
  readRounds,
  readTarget,
  roundId,
  roundQuery,
  type BetScope,
  type RoundSummary,
  type Snapshot,
} from '../data/feed.ts'
import type { TestnetSource } from '../data/testnet.ts'
import {
  ckbValue,
  formatBps,
  formatBtc,
  formatCkb,
  formatInt,
  formatShare,
  timeFormats,
} from '../lib/format.ts'
import { short } from '../lib/market.ts'
import { eventName, time } from '../lib/names.ts'
import { RaceWind } from './Motion.tsx'
import { Icon } from './ui.tsx'

type Props = { source: TestnetSource; data: Snapshot }
type Selected = Props & { r: RoundSummary }

// Keep the last result on an outage, but never show it for a different
// period, lock or page. Cancel pending reads on selection changes and exit.
function useRead<T>(key: string | null, snapshot: Snapshot, load: (signal: AbortSignal) => Promise<T>) {
  const [last, setLast] = useState<{ key: string; value?: T; failed: boolean }>()
  const read = useEffectEvent(load)
  useEffect(() => {
    if (!key) return
    const controller = new AbortController()
    read(controller.signal)
      .then((value) => {
        if (!controller.signal.aborted) setLast({ key, value, failed: false })
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setLast((prev) => ({ key, failed: true, value: prev?.key === key ? prev.value : undefined }))
      })
    return () => controller.abort()
  }, [key, snapshot])
  return last?.key === key ? last : undefined
}

function Pager({
  cursor,
  next,
  restarted,
  go,
}: {
  cursor: string | null
  next: string | null
  restarted?: boolean
  go: (cursor: string | null) => void
}) {
  const t = useCopy()
  if (!cursor && !next) return null
  return (
    <div className="feed-pager">
      {restarted && <small role="status">{t.feed.expired}</small>}
      {cursor && (
        <button className="feed-action" onClick={() => go(null)}>
          {t.feed.first}
        </button>
      )}
      {next && (
        <button className="feed-action" onClick={() => go(next)}>
          {t.next}
          <Icon name="right" size={15} />
        </button>
      )}
    </div>
  )
}

function label(r: RoundSummary, data: Snapshot, f: ReturnType<typeof useCopy>['feed']) {
  if (r.phase === 'sealed') return f.frozen
  if (r.phase === 'refundPending') return f.pending
  if (r.phase !== 'open') return f.outcome[r.outcome]
  if (data.now >= r.terms.sealDeadline) return f.eligible
  if (data.now >= r.terms.betDeadline) return f.checking
  return r.openingConfirmed ? f.active : f.awaiting
}

export function Races({ source, data, stale }: Props & { stale: boolean }) {
  const t = useCopy(),
    f = t.feed
  const [selected, select] = useState('')
  const [cursor, go] = useState<string | null>(null)
  const older = useRead(cursor, data, async (signal) => {
    const result = await source.page('rounds', cursor, signal)
    return { ...readRounds(result.value), restarted: result.restarted }
  })
  const page = cursor ? older?.value : data.rounds
  const rounds = new Map<string, RoundSummary>()
  if (!cursor) for (const r of data.lobby ?? []) rounds.set(roundId(r), r)
  for (const r of page?.items ?? []) rounds.set(roundId(r), r)
  const list = [...rounds.values()],
    r = rounds.get(selected) ?? list[0]
  const delayed = older?.failed || older?.value?.status === 'stale'
  return (
    <>
      <section className="schedule" aria-label={f.history}>
        <div className="flex spaced">
          <b>{f.history}</b>
          <Pager
            cursor={cursor}
            next={page?.nextCursor ?? null}
            restarted={older?.value?.restarted}
            go={go}
          />
        </div>
        {delayed && (
          <p className="warning" role="status">
            {f.failed}
          </p>
        )}
        {cursor && !older && <p role="status">{f.loadingPage}</p>}
        {cursor && page && (
          <small>
            {f.snapshot} #{formatInt(page.at.height)}
          </small>
        )}
        <div className="strip">
          {list.map((item) => (
            <button
              key={roundId(item)}
              className="room"
              aria-pressed={item === r}
              onClick={() => select(roundId(item))}
            >
              <span className="status">
                <i />
                {label(item, data, f)}
              </span>
              <b>{eventName({ pool: short(item.pool, 4), period: item.period }, t.zh)}</b>
              <small>{formatCkb(item.carry + item.fresh)}</small>
            </button>
          ))}
        </div>
      </section>
      {r && <Round key={roundId(r)} {...{ r, source, data }} stale={stale || !!delayed} />}
    </>
  )
}

function Round({ r, data, source, stale }: Selected & { stale: boolean }) {
  const t = useCopy(),
    f = t.feed
  const [expanded, expand] = useState(false)
  const [tickets, showTickets] = useState(false)
  const roster = useRead(expanded ? r.roundRef : null, data, async (signal) =>
    readRoster(await source.get('round?' + roundQuery(r), signal), r),
  )
  const finished = r.outcome !== 'waiting'
  return (
    <>
      <section className="hero" data-stale={stale} aria-label={t.total}>
        <div className="art" />
        {!stale && !finished && <RaceWind />}
        <div className="speed" />
        <div className="hero-content">
          <div className="eyebrow">
            <span className="status">
              <i />
              {label(r, data, f)}
            </span>
            <span>{eventName({ pool: short(r.pool, 5), period: r.period }, t.zh)}</span>
          </div>
          <h1>{finished ? f.pastPot : t.total}</h1>
          <div className="jackpot">
            <span>{ckbValue(r.fresh + r.carry)}</span>
            <em>CKB</em>
          </div>
          <div className="split">
            {t.carried} <b>{formatCkb(r.carry)}</b>
            <i>+</i>
            {t.fresh} <b>{formatCkb(r.fresh)}</b>
          </div>
          <div className="meta">
            <span>
              <Icon name="block" size={16} />
              {t.target} <b>#{formatInt(r.height)}</b>
            </span>
            <span>
              {t.roster}{' '}
              <b>
                {r.count} / {r.terms.maxBets}
              </b>
            </span>
          </div>
        </div>
      </section>
      <div className="arena-grid">
        <div className="live-stack">
          <section className="panel feed-panel">
            <h2>{f.scripts}</h2>
            {r.groups.map((group, i) => (
              <div key={i} className="feed-group">
                <div className="feed-pair">
                  <b>
                    {f.option} {i + 1}
                  </b>
                  <strong>{formatCkb(r.stakes[i])}</strong>
                </div>
                {group.scripts.map((s) => (
                  <code key={s}>{s}</code>
                ))}
                <small>{group.name}</small>
              </div>
            ))}
          </section>
          <details className="panel feed-panel" onToggle={(e) => expand(e.currentTarget.open)}>
            <summary>
              {t.roster} · {r.count} <Icon name="down" size={16} />
            </summary>
            {roster?.failed && <p role="status">{f.rosterFailed}</p>}
            {!roster && expanded && <p role="status">{f.loadingPage}</p>}
            {roster?.value?.map((point, i) => (
              <code key={point}>
                {i + 1}. {point}
              </code>
            ))}
          </details>
          <details className="panel feed-panel" onToggle={(e) => showTickets(e.currentTarget.open)}>
            <summary>
              {f.list} <Icon name="down" size={16} />
            </summary>
            {tickets && <BetList stale={stale} key={r.roundRef} source={source} data={data} scope={r} />}
          </details>
        </div>
        <aside className="live-stack">
          {canWrite(source.profile, stale || data.status !== 'ready' || data.bitcoin.status !== 'ready') &&
            r.phase === 'open' &&
            r.openingConfirmed &&
            r.terms.currentSpv &&
            r.count < r.terms.maxBets &&
            data.now + 60 < r.terms.betDeadline && <RaceWallet key={r.roundRef} profile={source.profile} round={r} />}
          <section className="panel feed-panel">
            <h2>{t.funds}</h2>
            <strong>{f.outcome[r.outcome]}</strong>
            {r.fee !== null && (
              <p>
                {t.commission} · {formatCkb(r.fee)}
              </p>
            )}
            {finished && (
              <p>
                {f.retained} · {formatCkb(r.remainingCarry)}
              </p>
            )}
            {r.settlement && <code>{r.settlement}</code>}
            <small>{t.readOnly}</small>
          </section>
          <Target {...{ r, data, source }} stale={stale} />
          <section className="panel feed-panel">
            <h2>{t.status}</h2>
            <p>
              {f.confirms} · {r.openingConfirmations} / {data.confirmations}
            </p>
            <p>
              {t.deadline} · {time(r.terms.betDeadline, t.zh)} UTC
            </p>
            <p>
              {f.seal} · {time(r.terms.sealDeadline, t.zh)} UTC
            </p>
            <p>
              {t.resultAt} · {time(r.terms.resultDeadline, t.zh)} UTC
            </p>
            {r.sealedAt !== null && (
              <p>
                {t.sealTx} · {time(r.sealedAt, t.zh)} UTC
              </p>
            )}
            {r.requestAt !== null && (
              <>
                <p>
                  {t.confirmedAt} · {time(r.requestAt, t.zh)} UTC
                </p>
                <p>
                  {f.wait} · {timeFormats(t.zh ? 'zh-CN' : 'en').duration(r.terms.refundWait)}
                </p>
              </>
            )}
            <p>
              {f.minimum} · {formatCkb(r.terms.minStake)}
            </p>
            <p>
              {t.operatorFee} · {formatBps(r.terms.rakeBps)}
            </p>
            {!r.terms.currentSpv && <p className="status">{f.oldSpv}</p>}
            <small>{f.pool}</small>
            <code>{r.pool}</code>
            <small>{f.opening}</small>
            <code>{r.roundRef}</code>
          </section>
        </aside>
      </div>
    </>
  )
}

function Target({ r, data, source, stale }: Selected & { stale: boolean }) {
  const t = useCopy(),
    f = t.feed
  const waiting = data.bitcoin.height !== null && data.bitcoin.height < r.height
  const available = !stale && data.bitcoin.status === 'ready'
  const result = useRead(available && !waiting ? r.roundRef : null, data, async (signal) =>
    readTarget(await source.get('target?' + roundQuery(r), signal), r),
  )
  const block = result?.value
  return (
    <section className="panel feed-panel">
      <h2>
        {t.target} · #{formatInt(r.height)}
      </h2>
      {!available || result?.failed ? (
        <p role="status">{f.noTarget}</p>
      ) : waiting || block === null ? (
        <p>{t.waitingBlock}</p>
      ) : !block ? (
        <p>{f.checkingBlock}</p>
      ) : (
        <>
          <strong>
            {t.provisional} · {block.hit === null ? t.noResult : f.option + ' ' + (block.hit + 1)}
          </strong>
          <p>
            {t.depth} · {block.depth} / {r.terms.resultDepth}
          </p>
          {block.groupSats.map((sats, i) => (
            <p key={i}>
              {f.option} {i + 1} · {formatBtc(sats)} · {formatShare(sats, block.total)}
            </p>
          ))}
          <code>{block.hash}</code>
          <small>{f.proof}</small>
        </>
      )}
    </section>
  )
}

export function Lookup({ data, source, stale = false }: Props & { stale?: boolean }) {
  const t = useCopy(),
    f = t.feed
  const [input, setInput] = useState(''),
    [lockHash, search] = useState(''),
    [invalid, showError] = useState(false)
  return (
    <section className="panel feed-panel">
      <h2>{f.lookup}</h2>
      <p>{f.lookupHint}</p>
      {canWrite(source.profile, stale || data.status !== 'ready') && (
        <RaceWallet
          profile={source.profile}
          lookup={(hash) => {
            setInput(hash)
            search(hash)
            showError(false)
          }}
        />
      )}
      <form
        className="feed-lookup"
        onSubmit={(e) => {
          e.preventDefault()
          const hash = input.trim().toLowerCase()
          showError(!isHash(hash))
          search(isHash(hash) ? hash : '')
        }}
      >
        <input
          aria-label={f.hash}
          aria-invalid={invalid}
          autoComplete="off"
          spellCheck={false}
          placeholder="0x…"
          value={input}
          onChange={(e) => {
            setInput(e.target.value)
            search('')
            showError(false)
          }}
        />
        <button className="feed-action" type="submit">
          <Icon name="search" />
          {f.submit}
        </button>
        {input && (
          <button
            className="feed-action"
            type="button"
            onClick={() => {
              search('')
              setInput('')
              showError(false)
            }}
          >
            {f.clear}
          </button>
        )}
      </form>
      {invalid && <p role="alert">{f.invalid}</p>}
      {lockHash && <BetList stale={stale} key={lockHash} {...{ source, data }} scope={{ lockHash }} />}
    </section>
  )
}

function BetList({ data, source, scope, stale }: Props & { scope: BetScope; stale: boolean }) {
  const t = useCopy(),
    f = t.feed
  const [cursor, go] = useState<string | null>(null)
  const path = 'bets?' + ('lockHash' in scope ? 'lockHash=' + scope.lockHash : roundQuery(scope))
  const result = useRead(path + '|' + cursor, data, async (signal) => {
    const reply = await source.page(path, cursor, signal)
    return { ...readBets(reply.value, scope), restarted: reply.restarted }
  })
  const page = result?.value
  return (
    <>
      {!result && <p role="status">{f.loadingPage}</p>}
      {(result?.failed || page?.status === 'stale') && (
        <p className="warning" role="status">
          {f.failed}
        </p>
      )}
      {page && (
        <small>
          {f.snapshot} #{formatInt(page.at.height)}
        </small>
      )}
      {page?.items.length === 0 && <p>{f.noBets}</p>}
      {page?.items.map((b) => (
        <article key={b.outpoint} className="feed-group">
          <div className="feed-pair">
            <strong>{t.state[b.state]}</strong>
            <b>{formatCkb(b.stake)}</b>
          </div>
          <p>
            {eventName({ pool: short(b.pool, 5), period: b.period }, t.zh)} · {f.option} {b.choice + 1}
          </p>
          <code>{b.outpoint}</code>
          {b.state === 'returnable' &&
            canWrite(source.profile, stale || page?.status !== 'ready' || data.status !== 'ready') && (
              <RaceWallet profile={source.profile} point={b.outpoint} />
            )}
          {b.paid !== null && (
            <>
              <p>
                {f.paid} · {formatCkb(b.paid)}
              </p>
              <code>
                {b.transaction}:{b.outputIndex}
              </code>
            </>
          )}
          {['locked', 'queued', 'excluded', 'returnable'].includes(b.state) && (
            <small>
              {f.refundAfter} · {time(b.refundAfter, t.zh)} UTC
            </small>
          )}
        </article>
      ))}
      <Pager cursor={cursor} next={page?.nextCursor ?? null} restarted={page?.restarted} go={go} />
    </>
  )
}
