import { FieldBar } from './FieldBar.tsx'
import { missedCommitments } from '../../../../deployments/testnet3-v4/assistance.json'
import { Assistance } from './Assistance.tsx'
import { isPublicRace, refundStage } from '../lib/assist.ts'
import { Intermission } from './Intermission.tsx'
import { RoundCosts } from './Transparency.tsx'
import { loadTickets, ownRunners, paidFinish, type Finish } from '../lib/finish.ts'
import { formFor } from '../lib/form.ts'
import { useReplay } from '../lib/useReplay.ts'
import { BlockPlayback } from './BlockPlayback.tsx'
import { useWallet } from '../walletContext.ts'
import { confirmationText, kit, silk, targetMargin, type View } from '../lib/runners.ts'
import { entryFits } from '../wallet.ts'
import { SubmittedBets } from './SubmittedBets.tsx'
import { RaceWallet } from './RaceWallet.tsx'
import { canWrite } from '../wallet.ts'
import { useEffect, useEffectEvent, useState, useMemo, useId } from 'react'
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
  type Plan,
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
import { poolCode, splitPeriods } from '../lib/poolLabels.ts'
import { short } from '../lib/market.ts'
import { eventName, time } from '../lib/names.ts'
import { ClockDigits, RaceWind } from './Motion.tsx'
import { ScheduleStrip, type Card, type Filter } from './ScheduleStrip.tsx'
import { Icon, Modal } from './ui.tsx'

type Props = { source: TestnetSource; data: Snapshot }
type Selected = Props & { r: RoundSummary }

// Keep the last result on an outage, but never show it for a different
// period, lock or page. Cancel pending reads on selection changes and exit.
function useRead<T>(key: string | null, snapshot: Snapshot, load: (signal: AbortSignal) => Promise<T>, reuse = false) {
  const [last, setLast] = useState<{ key: string; value?: T; failed: boolean }>()
  // An admitted roster changes only when the round cell changes. A failed
  // read can retry on the next snapshot, even if the cell stayed the same.
  const cached = reuse && last?.key === key
  const refresh = !reuse || (cached && last.failed) ? snapshot : cached ? null : key
  const read = useEffectEvent(load)
  useEffect(() => {
    if (!key || !refresh) return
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
  }, [key, refresh])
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

function label(r: RoundSummary, data: Snapshot, f: ReturnType<typeof useCopy>['feed'], enabled: boolean, now: number) {
  if (r.phase === 'sealed') return f.frozen
  if (r.phase === 'refundPending')
    return f[refundStage(r.requestAt, r.terms.refundWait, data.status === 'ready' ? data.ckb.medianMs : undefined)]
  if (r.phase !== 'open') return f.outcome[r.outcome]
  if (now >= r.terms.sealDeadline) return f.eligible
  if (now >= r.terms.betDeadline) return f.checking
  if (!r.openingConfirmed) return f.awaiting
  if (r.count >= r.terms.maxBets) return f.full
  if (now + 60 >= r.terms.betDeadline) return f.closing
  if (!enabled || !r.terms.currentSpv || !r.openingRef || !r.mappingBytes || !r.termsHash)
    return f.unavailable
  if (!entryFits(r.height, data.bitcoin.height, r.terms.leadBlocks, now, r.terms.sealDeadline))
    return f.noWindow
  return f.active
}

export function Races({ source, data, stale }: Props & { stale: boolean }) {
  const t = useCopy(),
    f = t.feed
  const [selected, select] = useState('')
  const [sent, record] = useState<Record<string, string[]>>({})
  const params = new URLSearchParams(globalThis.location?.search)
  const requested = params.get('pool')
  const enabled = canWrite(
    source.profile,
    stale || data.status !== 'ready' || data.bitcoin.status !== 'ready',
  )
  const [cursor, go] = useState<string | null>(null)
  const older = useRead(cursor, data, async (signal) => {
    const result = await source.page('rounds', cursor, signal)
    return { ...readRounds(result.value), restarted: result.restarted }
  })
  const page = cursor ? older?.value : data.rounds
  const rounds = new Map<string, RoundSummary>()
  for (const r of data.lobby ?? []) rounds.set(roundId(r), r)
  for (const r of page?.items ?? []) rounds.set(roundId(r), r)
  const delayed = older?.failed || older?.value?.status === 'stale'
  const [filter, setFilter] = useState<Filter>('all')
  const [clock, tick] = useState({ at: data.now, elapsed: 0 })
  useEffect(() => {
    const start = performance.now()
    const timer = setInterval(() => {
      tick({ at: data.now, elapsed: Math.floor((performance.now() - start) / 1000) })
    }, 1000)
    return () => clearInterval(timer)
  }, [data.now])
  const now = data.now + (clock.at === data.now ? clock.elapsed : 0)
  const status = (item: RoundSummary) => label(item, data, f, enabled && !delayed, now)
  const { current, past } = splitPeriods([...rounds.values()])
  current.sort((a, b) => Number(status(b) === f.active) - Number(status(a) === f.active))
  const items: (RoundSummary | Plan)[] = [...current, ...data.plans, ...past]
  const cards: Card[] = items.map((item) => {
    const planned = 'opens' in item
    const pool = poolCode(item.pool, data.pools)
    const name = eventName({ pool, period: item.period }, t.zh)
    const bucket = planned ? 'future' : item.outcome === 'waiting' ? 'live' : 'past'
    const open = !planned && status(item) === f.active
    return {
      key: roundId(item),
      event: item.event,
      targetHeight: item.height,
      bucket, name, open,
      stage: planned ? 'planned' : open ? 'betting_open' : bucket === 'past' ? 'settled' : 'watch',
      label: planned ? t.stage.planned : status(item),
      title: (
        <span className="pool-title">
          <span className="pool-letter">{pool}</span>
          {t.zh ? `池 · 第 ${item.period} 期` : `· Period ${item.period}`}
        </span>
      ),
      search: pool + item.period + ' ' + roundId(item),
      amount: planned ? time(item.opens, t.zh, false) : formatCkb(item.carry + item.fresh),
    }
  })
  const visible = items.filter((_,i) => filter === 'all' || cards[i].bucket === filter)
  const chosen = visible.find((item) => roundId(item) === selected)
    ?? visible.find((item) => item.pool === requested && (!params.get('period') || params.get('period') === item.period))
    ?? visible[0]
  const r = chosen && 'phase' in chosen ? chosen : undefined
  const { current: wallet } = useWallet()
  const account = wallet?.lockHash
  const scope = r ? [roundId(r), r.openingRef, account].join('/') : ''
  const [camera, setCamera] = useState<{scope:string; view:View}>()
  const view = camera?.scope === scope ? camera.view : 'auto'
  const follow = (view:View) => setCamera({scope, view})
  // Public pages are scoped to the round. Compare the connected lock only in memory.
  const tickets = useRead(!stale && !delayed && r && (r.outcome === 'prize' || account)
    ? [data.genesis,roundId(r),r.roundRef,r.settlement].join('/') : null, data, signal => loadTickets(r!,source,signal), true)
  const rows = tickets?.failed ? undefined : tickets?.value
  const result = rows && r ? paidFinish(r, rows) : undefined
  const mine = useMemo(() => rows ? ownRunners(rows, account) : [], [rows, account])
  const pick = (key: string) => {
    const item = items.find((x) => roundId(x) === key)
    if (!item) return
    select(key)
    const url = new URL(window.location.href)
    url.searchParams.set('pool', item.pool)
    url.searchParams.set('period', item.period)
    window.history.replaceState(null, '', url)
  }
  const empty = filter === 'future' ? (t.zh ? '暂无已登记的开局计划' : 'No scheduled openings')
    : filter === 'live' ? f.noCurrent : f.noResults
  return (
    <>
      <ScheduleStrip
        items={cards}
        selected={chosen && roundId(chosen)}
        filter={filter}
        setFilter={(next) => {
          setFilter(next)
          if (next !== 'all' && chosen && cards.find((x) => x.key === roundId(chosen))?.bucket !== next) {
            const first = cards.find((x) => x.bucket === next)
            if (first) pick(first.key)
          }
        }}
        pick={pick}
        empty={empty}
      >
        {(filter === 'past' || filter === 'all') && (
          <Pager
            cursor={cursor}
            next={page?.nextCursor ?? null}
            restarted={older?.value?.restarted}
            go={go}
          />
        )}
        {delayed && <p className="warning" role="status">{f.failed}</p>}
        {cursor && !older && <p role="status">{f.loadingPage}</p>}
        {cursor && page && <small>{f.snapshot} #{formatInt(page.at.height)}</small>}
      </ScheduleStrip>
      {enabled && !delayed && isPublicRace(source.profile, data) && data.lobby && !data.lobby.some(item => status(item) === f.active) && (
        <Intermission data={data} />
      )}
      {chosen && (
        <Track
          key={'track:'+roundId(chosen)}
          {...{mine,view,follow}}
          profile={r && status(r) === f.active && enabled && !delayed ? source.profile : undefined}
          onSent={(id) => r && record((prev) => ({ ...prev, [roundId(r)]: [id, ...(prev[roundId(r)] ?? [])] }))}
          result={result} item={chosen} data={data} stale={stale || !!delayed} now={now}
          state={r ? status(r) : t.stage.planned}
          nearby={items.filter((x) => x.pool === chosen.pool)}
          jump={(key) => { setFilter('all'); pick(key) }}
        />
      )}
      {r && (
        <Round
          key={'round:'+roundId(r)}
          {...{ r, source, data, result }}
          state={status(r)}
          stale={stale || !!delayed}
          hashes={sent[roundId(r)] ?? []}
        />
      )}
    </>
  )
}

function Track({ item, result, data, stale, state, now, nearby, jump, mine, view, follow, profile, onSent }: {
  profile?: TestnetSource['profile']
  onSent: (hash: string) => void
  mine: number[]
  view: View
  follow: (value:View) => void
  item: RoundSummary | Plan
  result?: Finish
  data: Snapshot
  stale: boolean
  state: string
  now: number
  nearby: (RoundSummary | Plan)[]
  jump: (key: string) => void
}) {
  const t = useCopy(), f = t.feed
  const [details, show] = useState(false)
  const pool = poolCode(item.pool, data.pools)
  const name = eventName({ pool, period: item.period }, t.zh)
  const title = (item.event ? '#' + item.event + ' / ' : '') + name
  const link = (delta: number) => {
    const target = nearby.find((x) => BigInt(x.period) === BigInt(item.period) + BigInt(delta))
    if (!target) return null
    return (
      <button className="feed-action" onClick={() => { show(false); jump(roundId(target)) }}>
        {delta < 0 ? (t.zh ? '上一期' : 'Previous') : (t.zh ? '下一期' : 'Next')}
        {target.event && ' #' + target.event} · {eventName({pool,period:target.period},t.zh)}
      </button>
    )
  }
  const r = 'phase' in item ? item : undefined
  const active = state === f.active
  const [paused, pause] = useState(false)
  const form = useMemo(() => formFor(r?.groups ?? [], !r || stale ? [] : data.bitcoin.trail),[r,stale,data.bitcoin.trail])
  const refundPending = r?.phase === 'refundPending'
  const missed = !!r?.openingRef && missedCommitments.includes(r.openingRef)
  const finished = !!r && (r.outcome !== 'waiting' || refundPending)
  const replay = useReplay(form,paused||finished)
  const finish = finished ? (result?.winner ?? 'pasture') : undefined
  const paidLabel=result ? (t.zh ? (result.winner+1)+' 号 '+silk(result.winner,true)+' 夺冠' : '#'+(result.winner+1)+' '+silk(result.winner,false)+' wins') : undefined
  const field = r ? { mine, view, rates: form.rates, hit: finished ? null : form.hits[replay.index] ?? null } : undefined
  return (
    <>
      <section
        className="hero"
        data-round={roundId(item)}
        data-open={active}
        data-stale={stale}
        aria-label={t.total}
      >
        <div className="art" />
        <RaceWind
          key={roundId(item)+'/'+(finish??'live')}
          field={field}
          follow={follow}
          finish={finish}
          resultLabel={finished ? paidLabel ?? state : undefined}
          onPause={pause}
          replayHeight={finished ? undefined : form.blocks[replay.index]?.height}
          ckb={!finished && !stale && data.status === 'ready' ? data.ckb.height : undefined}
          btc={!finished && !stale && data.bitcoin.status === 'ready' ? data.bitcoin.height : undefined}
          art={!finished && !stale && data.bitcoin.status === 'ready' ? data.bitcoin.art : undefined}
        />
        <div className="speed" />
        <div className="hero-content">
          <div className="eyebrow">
            <span className="status"><i />{state}</span>
            <button onClick={() => show(true)}>{title} <Icon name="right" size={14} /></button>
          </div>
          {r?.outcome === 'refund' && !missed && (
            <div className="refund-reason">
              {r.noMatch
                ? (t.zh ? '没有参赛矿池命中目标区块，本场下注已全额退回。' : 'No participating pool matched the target block. All bets were refunded in full.')
                : r.requestAt !== null
                  ? (t.zh ? '退款等待期结束时仍未完成结算，本场下注已全额退回。' : 'The refund wait ended without settlement. All bets were refunded in full.')
                  : f.refundNote}
            </div>
          )}
          {(refundPending || (missed && r?.outcome === 'refund')) && (
            <div className="refund-reason">
              {missed
                ? refundPending
                  ? (t.zh ? 'BTC 封盘承诺未能按时确认，整局退款申请已确认。' : 'The Bitcoin commitment missed its deadline. The refund request is confirmed.')
                  : (t.zh ? 'BTC 封盘承诺未能按时确认，本场下注已全额退回。' : 'The Bitcoin commitment missed its deadline. All bets were refunded in full.')
                : (t.zh ? '截止时仍未完成结算，整局退款申请已确认。' : 'The settlement deadline passed. The refund request is confirmed.')}
              {refundPending && r.requestAt !== null && state === f.refundWaiting && (
                <span>{t.zh ? '最早可退款时间' : 'Earliest refund'} · {time(r.requestAt + r.terms.refundWait, t.zh)}</span>
              )}
              {refundPending && state === f.refundDue && (
                <span>{t.zh ? '等待期已结束，退款交易尚未确认。' : 'The wait is over. The refund transaction is still unconfirmed.'}</span>
              )}
            </div>
          )}
          <h1 className={result ? 'winning-name' : undefined}>{paidLabel ?? (!r ? t.starts : r.outcome !== 'waiting' ? f.pastPot : t.total)}</h1>
          {'opens' in item ? (
            <>
              <div className="jackpot date"><span>{time(item.opens, t.zh)}</span></div>
              <div className="split">{t.zh ? '仅为预告，等待开局交易确认' : 'Planned start. Entry requires a confirmed opening.'}</div>
            </>
          ) : (
            <>
              <div className="jackpot">
                <span>{ckbValue(result?.paid ?? (item.fresh + item.carry))}</span><em>CKB</em>
              </div>
              {result ? <div className="split podium-stats">
                <b>{t.zh ? result.tickets+' 笔中奖' : result.tickets+' winning tickets'}</b><i>·</i>
                {t.zh?'原奖池':'Gross pot'} <b>{formatCkb(item.fresh+item.carry)}</b>
              </div> : <div className="split">
                {t.carried} <b>{formatCkb(item.carry)}</b><i>+</i>
                {t.fresh} <b>{formatCkb(item.fresh)}</b>
              </div>}
            </>
          )}
          <div className="meta">
            {active && r && (
              <span className="countdown">
                <Icon name="clock" size={16} />{t.zh ? '可提交时间' : 'Submit within'}
                <ClockDigits seconds={r.terms.betDeadline - now - 60} />
              </span>
            )}
            <span><i className="target-coin" aria-label="Bitcoin">₿</i>{t.target} <b>#{formatInt(item.height)}</b></span>
            {r && (
              <span>{t.zh ? '已入围' : 'Admitted'} <b>{formatInt(r.count)}{t.zh && ' 注'}</b>
                {active && r.terms.maxBets - r.count <= 5 && (t.zh ? ' · 仅剩 ' + (r.terms.maxBets - r.count) + ' 注' : ' · ' + (r.terms.maxBets - r.count) + ' left')}
              </span>
            )}
          </div>
        </div>
      </section>
      {r && <FieldBar follow={follow} key={r.openingRef ?? roundId(r)} r={r} form={form} view={view} mine={mine} profile={profile ?? undefined} sent={onSent} />}
      {!paused && !finished && <BlockPlayback form={form} replay={replay} />}
      {details && (
        <Modal title={title} close={() => show(false)}>
          <div className="event-info">
            <p>{state} · {t.target} #{formatInt(item.height)}</p>
            <b>{t.zh ? '链上奖池 ID' : 'On-chain pool ID'}</b><code>{item.pool}</code>
            {r && (
              <>
                <p>{t.carried} {formatCkb(r.carry)} · {t.fresh} {formatCkb(r.fresh)}</p>
                <p>{(t.zh ? '已入围' : 'Admitted')} {formatInt(r.count)}{t.zh && ' 注'}</p>
                <p>{t.deadline} <time dateTime={new Date(r.terms.betDeadline * 1000).toISOString()} title={new Date(r.terms.betDeadline * 1000).toUTCString()}>{time(r.terms.betDeadline, t.zh)}</time></p>
                {active && <p>{t.zh ? '页面提前 60 秒停止提交，给交易确认留出时间。' : 'Submission closes 60 seconds early to allow for confirmation.'}</p>}
                {r.openingRef && <><b>{t.zh ? '开局输出' : 'Opening output'}</b><code>{r.openingRef}</code></>}
                <b>{f.opening}</b><code>{r.roundRef}</code>
              </>
            )}
            {link(-1)}{link(1)}
          </div>
        </Modal>
      )}
    </>
  )
}


function Round({
  result,
  r,
  data,
  source,
  stale,
  hashes,
  state,
}: Selected & {
  result?: Finish
  stale: boolean
  hashes: string[]
  state: string
}) {
  const t = useCopy(),
    f = t.feed
  const roster = useRead(hashes.length ? r.roundRef : null, data, async (signal) =>
    readRoster(await source.get('round?' + roundQuery(r), signal), r),
  )
  const [showBets, toggleBets] = useState(true)
  const ticketsId = useId()
  const finished = r.outcome !== 'waiting'
  const missedBeforeSeal = !finished && r.phase === 'open' && !stale && data.bitcoin.status === 'ready' &&
    data.bitcoin.height !== null && r.terms.leadBlocks !== undefined && data.bitcoin.height >= r.height - r.terms.leadBlocks
  return (
    <>
      <div className="round-trace" role="status">
        <b>{state}</b>
        <span>
          {eventName({ pool: poolCode(r.pool, data.pools), period: r.period }, t.zh)} · {formatCkb(r.fresh + r.carry)} ·{' '}
          {(t.zh ? '已入围' : 'Admitted')} {formatInt(r.count)}{t.zh && ' 注'}
        </span>
        <a
          href={
            'https://' +
            (source.profile?.mainnet ? '' : 'pudge.') +
            'explorer.nervos.org/transaction/' +
            r.roundRef.split(':')[0]
          }
          target="_blank"
          rel="noopener noreferrer"
        >
          {t.zh ? '查看链上交易' : 'View transaction'} ↗
        </a>
      </div>
      <Assistance {...{r, data, stale}} profile={source.profile} />
      <div className="arena-grid">
        <div className="live-stack">
          <section className="race-book panel feed-panel" aria-label={f.list}>
            {finished && <div role="status" className="finish-board" data-kind={result ? 'prize':r.outcome}>
              {result ? <>
                <span className="champion-medal" aria-hidden="true">{result.winner+1}</span>
                <div>
                  <small>{t.zh?'冠军':'Winner'} · BTC #{formatInt(r.height)}</small>
                  <strong>{t.zh ? (result.winner+1)+' 号 '+silk(result.winner,true) : '#'+(result.winner+1)+' '+silk(result.winner,false)}</strong>
                </div>
                <div className="prize-total">
                  <small>{t.zh ? result.tickets+' 笔中奖 · 共分得' : result.tickets+' winning tickets · Paid'}</small>
                  <strong>{formatCkb(result.paid)}</strong>
                </div>
              </> : <div>
                <strong>{f.outcome[r.outcome]}</strong>
                <span>{r.outcome==='prize' ? (t.zh?'正在核对结算交易的收款输出':'Checking settlement outputs') :
                  r.outcome==='carry' ? (t.zh?'无人押中，滚入下一期 ':'No winning ticket. Carried forward ')+formatCkb(r.remainingCarry) :
                  r.outcome==='cancelled' ? f.cancelNote :
                  (r.requestAt!==null ? (t.zh?'退款申请后已退回入围本金 ':'Admitted stakes returned after a refund request ') :
                    (t.zh?'目标块未命中登记脚本，退回本金 ':'No script matched. Stakes returned '))+formatCkb(r.fresh)}
                </span>
              </div>}
            </div>}
            <button type="button" className="slip-toggle" aria-expanded={showBets} aria-controls={ticketsId}
              onClick={() => toggleBets(!showBets)}>
              <b>{t.zh ? '逐笔注单' : 'Ticket details'}</b>
              <span>{showBets ? (t.zh ? '收起' : 'Hide') : (t.zh ? '展开' : 'Show')} <Icon name="down" size={14} /></span>
            </button>
            <div className="round-tickets" id={ticketsId} hidden={!showBets}>
              {showBets && <BetList stale={stale} source={source} data={data} scope={r} />}
            </div>
          </section>
        </div>
        <aside className="live-stack">
          <RoundCosts {...{ r, data, stale }} />
          <SubmittedBets
            hashes={hashes}
            roster={stale || roster?.failed ? undefined : roster?.value}
            closed={r.phase !== 'open'}
          />
          <div className="round-summary panel">
            <section className="feed-panel">
              <h2>{t.funds}</h2>
              <strong>{finished ? f.outcome[r.outcome] : state}</strong>
              {missedBeforeSeal && <p role="status">{t.zh ? '封盘前已错过 BTC 承诺窗口。最早可申请退款' : 'The commitment window closed before sealing. Earliest refund request'} · {time(r.terms.resultDeadline,t.zh)}</p>}
              {!finished && r.phase === 'open' && (
                <p>
                  {(t.zh ? '已入围' : 'Admitted')} · {formatInt(r.count)}{t.zh && ' 注'}
                </p>
              )}
              {r.fee !== null && !(data.network === 'Testnet3' && r.observer?.genesis === data.genesis) && (
                <p>
                  {t.commission} · {formatCkb(r.fee)}
                </p>
              )}
              {finished && (
                <p>
                  {f.retained} · {formatCkb(r.remainingCarry)}
                </p>
              )}
              {r.outcome === 'cancelled' && <p>{f.cancelNote}</p>}
              {r.outcome === 'refund' && <p>{f.refundNote}</p>}
              {r.settlement && <code>{r.settlement}</code>}
              {!canWrite(source.profile, false) && <small>{t.readOnly}</small>}
            </section>
            <Target {...{ r, data, source }} stale={stale} />
            <section className="feed-panel">
              <h2>{t.status}</h2>
              <p>
                {confirmationText(r.openingConfirmations, data.confirmations, t.zh)}
              </p>
              <p>
                {t.deadline} · <time dateTime={new Date(r.terms.betDeadline * 1000).toISOString()} title={new Date(r.terms.betDeadline * 1000).toUTCString()}>{time(r.terms.betDeadline, t.zh)}</time>
              </p>
              <p>
                {f.seal} · {time(r.terms.sealDeadline, t.zh)}
              </p>
              <p>
                {t.resultAt} · {time(r.terms.resultDeadline, t.zh)}
              </p>
              {r.sealedAt !== null && (
                <p>
                  {t.sealTx} · {time(r.sealedAt, t.zh)}
                </p>
              )}
              {r.requestAt !== null && (
                <>
                  <p>
                    {t.confirmedAt} · {time(r.requestAt, t.zh)}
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
              <details className="race-chain">
                <summary>{t.zh ? '链上详情' : 'On-chain details'} <Icon name="down" size={14} /></summary>
                <small>{f.poolId}</small><code>{r.pool}</code>
                <small>{t.zh ? '开局交易' : 'Opening transaction'} · {r.openingConfirmations} {t.zh ? '个确认' : 'confirmations'}</small>
                {r.openingRef && <code>{r.openingRef}</code>}
                <small>{f.opening}</small><code>{r.roundRef}</code>
              </details>
            </section>
          </div>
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
    <section className="feed-panel">
      <h2>
        {t.target} · #{formatInt(r.height)}
      </h2>
      {!available || result?.failed ? (
        <p role="status">{f.noTarget}</p>
      ) : waiting || block === null ? (
        <p>
          {t.waitingBlock}
          {waiting && data.bitcoin.height !== null && (
            <strong>
              {' '}
              ·{' '}
              {t.zh
                ? '还差 ' + (r.height - data.bitcoin.height) + ' 块'
                : r.height - data.bitcoin.height + ' blocks to go'}
            </strong>
          )}
        </p>
      ) : !block ? (
        <p>{f.checkingBlock}</p>
      ) : (
        <>
          <strong>
            {t.provisional} · {block.hit === null ? t.noResult : silk(block.hit,t.zh) + ' #' + (block.hit + 1)}
          </strong>
          <p>
            {t.depth} · {block.depth >= r.terms.resultDepth ? (t.zh ? '已达标' : 'Reached') : (r.terms.resultDepth - block.depth) + (t.zh ? ' 块后达标' : ' more blocks')}
          </p>
          <p>{targetMargin(block, t.zh)}</p>
          {block.groupSats.map((sats, i) => (
            <p key={i}>
              <b className="runner-key" style={kit(i)}>#{i+1} {silk(i,t.zh)}</b> · {formatBtc(sats)} · {formatShare(sats, block.total)}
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
  const { current } = useWallet()
  const path = 'bets?' + ('lockHash' in scope ? 'lockHash=' + scope.lockHash : roundQuery(scope) + '&limit=20')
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
      <div className="ticket-rows" key={cursor}>
        {page?.items.map((b) => {
          const mine = current?.lockHash === b.lockHash
          const explorer = 'https://' + (source.profile?.mainnet ? '' : 'pudge.') + 'explorer.nervos.org/transaction/'
          return (
            <article key={b.outpoint} className="book-slip" style={kit(b.choice)} data-state={b.state} data-mine={mine}>
              <span className="silk">{b.choice + 1}</span>
              <div>
                <b>{silk(b.choice,t.zh)}</b>
                {mine && <em>{t.zh ? '我的' : 'Mine'}</em>}
                <small title={b.lockHash}>{short(b.lockHash, 5)}
                  {'lockHash' in scope && ' · ' + eventName({ pool: poolCode(b.pool, data.pools), period: b.period }, t.zh)}
                </small>
              </div>
              <strong>{formatCkb(b.stake)}</strong>
              <div className="book-state">
                <b>{b.state==='won' ? (t.zh?'中奖到账':'Winnings paid') : t.state[b.state]}</b>
                {b.paid !== null && <a href={explorer + b.transaction} target="_blank" rel="noopener noreferrer"
                  title={b.transaction + ':' + b.outputIndex}>{b.state==='won' ? '' : f.paid+' '}{formatCkb(b.paid)} ↗</a>}
                {['locked','queued','excluded','returnable'].includes(b.state) && (
                  <small>{f.refundAfter} · {time(b.refundAfter, t.zh)}</small>
                )}
              </div>
              <a className="ticket-link" href={explorer + b.outpoint.split(':')[0]}
                title={b.outpoint} target="_blank" rel="noopener noreferrer">
                {t.zh ? '交易' : 'Tx'} ↗
              </a>
              {b.state === 'returnable' &&
                canWrite(source.profile, stale || page?.status !== 'ready' || data.status !== 'ready') && (
                  <RaceWallet profile={source.profile} point={b.outpoint} />
                )}
            </article>
          )
        })}
      </div>
      <Pager cursor={cursor} next={page?.nextCursor ?? null} restarted={page?.restarted} go={go} />
    </>
  )
}
