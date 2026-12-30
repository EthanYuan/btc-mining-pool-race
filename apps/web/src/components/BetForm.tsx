import { OperatorReport } from './OperatorReport.tsx'
import { useState, type CSSProperties } from 'react'
import { useCopy } from '../copy/index.ts'
import { usePlayer, optionRanks, type RoundView } from '../data/index.ts'
import { formatCkb } from '../lib/format.ts'
import { canEnter, num, percentage, pot, short } from '../lib/market.ts'
import { eventName, time } from '../lib/names.ts'
import { Spark } from './Charts.tsx'
import { Crest, GroupInfo, Icon, Line, Modal, Rule } from './ui.tsx'

const groupStyle = (color: string) => ({ '--group': color }) as CSSProperties

export interface Draft {
  event: number
  pool: string
  period: number
  index: number
  stake: bigint
  replay?: { id: string; step: number }
}
type Selection = {
  r: RoundView
  index: number
  select: (i: number) => void
  inspect: (i: number) => void
  trends: () => void
  readOnly?: boolean
}
export function Options({ r, index, select, inspect, trends, readOnly }: Selection) {
  const { groups, history, demo } = usePlayer()
  const t = useCopy(),
    rates = optionRanks(history, groups),
    open = !!demo && !readOnly && r.stage === 'betting_open'
  const selected = open ? index : r.blocks.at(-1)?.hit
  const [sort, setSort] = useState<'rates' | 'distribution' | null>(null)
  const rows = groups.map((g, i) => ({ g, i, rank: rates.find((k) => k.index === i)! }))
  if (sort === 'rates') rows.sort((a, b) => rates.indexOf(a.rank) - rates.indexOf(b.rank))
  if (sort === 'distribution') rows.sort((a, b) => r.stakes[b.i] - r.stakes[a.i])
  const currentRank = rates.find((x) => x.index === (selected ?? index))!
  const record = {
    ...t.rateExample,
    text: t.rateExample.text
      .replace('{total}', String(currentRank.total))
      .replace('{hits}', String(currentRank.hits))
      .replace('{rate}', percentage(currentRank.hits, currentRank.total)),
  }
  return (
    <section className="panel options">
      <div className="panel-head">
        <h2>
          <Icon name="flag" />
          {open ? t.select : t.options}
          <span className="count">{groups.length}</span>
        </h2>
        <button className="text-btn" onClick={trends}>
          <Icon name="trend" size={16} />
          {t.trend}
          <Icon name="right" size={14} />
        </button>
      </div>
      {open && (
        <div className="question">
          <Rule r={t.question} />
        </div>
      )}
      <div className="option-grid labels">
        <span>
          {t.option} / {t.hint}
        </span>
        <button onClick={trends}>144 {t.blocks}</button>
        {(['rates', 'distribution'] as const).map((k) => (
          <button key={k} aria-pressed={sort === k} onClick={() => setSort(sort === k ? null : k)}>
            {t[k]}
            <Icon name="down" size={13} />
          </button>
        ))}
        <span />
      </div>
      {rows.map(({ g, i, rank }) => (
        <div
          className={'option-row' + (selected === i ? ' selected' : '')}
          key={g.id}
          style={groupStyle(g.color)}
        >
          <button
            className="option-grid"
            aria-pressed={open ? index === i : undefined}
            onClick={() => (open ? select(i) : inspect(i))}
          >
            <span className="group-cell">
              <Crest index={i} />
              <span>
                <b className="mono">
                  {short(g.members[0].address, 8)}
                  {g.members.length > 1 && <em> +{g.members.length - 1}</em>}
                </b>
                <small>
                  {g.name}{' '}
                  <span>{g.tags[0]?.replaceAll('/', '') === g.name ? '' : g.tags[0] || t.noTag}</span>
                </small>
              </span>
            </span>
            <span className="spark-cell">
              <Spark index={i} />
            </span>
            <span>
              <b>{percentage(rank.hits, rank.total)}</b>
              <small className="rate-detail">
                {t.rateShort.replace('{hits}', String(rank.hits)).replace('{total}', String(rank.total))}
              </small>
              <small className="rate-mini">
                {rank.hits}/{rank.total}
              </small>
            </span>
            <span className="money-cell">
              <b>
                {num(r.stakes[i])} <small>CKB</small>
              </b>
              <span className="meter">
                <i style={{ transform: 'scaleX(' + (r.fresh ? r.stakes[i] / r.fresh : 0) + ')' }} />
              </span>
            </span>
            <span className="radio">
              {open ? (
                index === i && <Icon name="check" size={14} />
              ) : (
                <Icon
                  name={selected === i && r.stage === 'settled' && r.outcome === 'prize' ? 'trophy' : 'right'}
                  size={14}
                />
              )}
            </span>
          </button>
          <button
            className="inspect"
            title={t.scripts}
            aria-label={t.scripts + ' ' + short(g.members[0].address, 8) + ' ' + g.name}
            onClick={() => inspect(i)}
          >
            <Icon name="info" size={14} />
          </button>
        </div>
      ))}
      <div className="panel-foot">
        <Rule r={t.tagNote} />
        <details className="rate-help">
          <summary>
            {t.howRate}
            <Icon name="down" size={14} />
          </summary>
          {currentRank.total > 0 && (
            <p>
              <b>{groups[currentRank.index].name}</b> · <Rule r={record} />
            </p>
          )}
          <p>
            <Rule r={t.rankRule} />
          </p>
        </details>
      </div>
    </section>
  )
}

function Checks({ r }: { r: RoundView }) {
  const t = useCopy()
  return (
    <details className="fold">
      <summary>
        <Icon name="shield" size={17} />
        {t.inChecks}
        <b>{r.checks.filter(Boolean).length}/9</b>
        <Icon name="down" size={14} />
      </summary>
      {t.checks.map((check, i) => (
        <p className="check" key={check.src}>
          <Icon name={r.checks[i] ? 'check' : 'x'} size={15} />
          <Rule r={check} />
        </p>
      ))}
    </details>
  )
}
export function BetForm({
  initialStake,
  r,
  index,
  online,
  save,
  play,
  inspect,
}: {
  r: RoundView
  index: number
  online: boolean
  initialStake?: bigint
  save: (d: Draft) => void
  play?: (stake: bigint) => void
  inspect: (i: number) => void
}) {
  const { groups, players, network, demo } = usePlayer()
  const t = useCopy(),
    g = groups[index]
  const [input, write] = useState(() =>
      initialStake === undefined ? '300' : formatCkb(initialStake).replaceAll(',', '').split(' ')[0],
    ),
    [review, show] = useState(false)
  if (!demo) return null
  const { stake, change, issue } = demo.quote(input),
    allowed = canEnter(r, online) && !issue
  const onClose = () => show(false)
  const error =
    issue === 'balance' ? t.insufficient : issue ? t[issue] : !canEnter(r, online) ? t.unavailable : null
  const preview = (
    <>
      <Line label={t.locked}>{formatCkb(stake)}</Line>
      <Line label={t.fee}>{formatCkb(demo.fee)}</Line>
      <Line label={t.change}>{formatCkb(change)}</Line>
      <Line label={t.risk}>{formatCkb(stake)}</Line>
    </>
  )
  return (
    <section className="panel ticket" data-ticket={r.event} id="ticket">
      <div className="panel-head">
        <h2>
          <Icon name="ticket" />
          {t.entry}
        </h2>
        <span className="soft">
          #{r.event} · {eventName(r, t.zh)}
        </span>
      </div>
      <div className="pad">
        <button className="choice" style={groupStyle(g.color)} onClick={() => inspect(index)}>
          <Crest key={g.id} index={index} />
          <span key={index}>
            {g.members.map((m) => (
              <code key={m.script}>{short(m.address, 11)}</code>
            ))}
            <small>{g.name}</small>
          </span>
          <Icon name="up" size={16} />
        </button>
        {r.outside.length > 0 && (
          <div className="play-bets">
            {r.outside.map((b) => (
              <Line key={b.outpoint} label={players[b.owner].name + ' · ' + t.state[b.state]}>
                {num(b.stake)} CKB
              </Line>
            ))}
          </div>
        )}
        <div className="spaced flex amount-label">
          <label htmlFor="stake">{t.amount}</label>
          <span>
            <Icon name="wallet" size={14} />
            {formatCkb(demo.balance)}
          </span>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (allowed) show(true)
          }}
        >
          <div className="amount">
            <input
              id="stake"
              autoComplete="off"
              inputMode="decimal"
              value={input}
              aria-invalid={!!error}
              onChange={(e) => write(e.target.value)}
            />
            <b>CKB</b>
          </div>
          <div className="quick">
            {[300, 600, 1200, 3000].map((n) => (
              <button
                type="button"
                key={n}
                aria-pressed={input === String(n)}
                onClick={() => write(String(n))}
              >
                {num(n)}
              </button>
            ))}
          </div>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <OperatorReport r={r} />
          <button type="submit" className="primary" disabled={!allowed}>
            {t.preview}
            <Icon name="arrow" size={19} />
          </button>
        </form>
        <div className="note">
          <Icon name="info" size={14} />
          {t.noSign}
        </div>
        {play && <p className="hint practice-hint">{t.practiceHint}</p>}
        <Line label={t.placesLeft}>
          {num(r.maxBets - r.entries.length)} / {num(r.maxBets)}
        </Line>
        <Checks r={r} />
        {!issue && <div className="costs">{preview}</div>}
      </div>
      {review && allowed && (
        <Modal title={t.reviewTitle} close={onClose}>
          <div className="flex spaced">
            <b>
              #{r.event} · {eventName(r, t.zh)}
            </b>
            <span>
              {network} · {t.target} #{num(r.height)}
            </span>
          </div>
          <GroupInfo index={index} />
          <p className="hint">
            <Rule r={t.tagNote} />
          </p>
          {preview}
          <p className="warning">
            <Rule r={t.riskRule} />
          </p>
          <Line label={t.payLock}>
            <code>{players[0].lock}</code>
          </Line>
          <Line label={t.fresh}>{num(r.fresh)} CKB</Line>
          <Line label={t.carried}>{num(pot(r) - r.fresh)} CKB</Line>
          {r.previousEvent && <Line label={t.prevPrize}>#{r.previousEvent}</Line>}
          <Line label={t.entryNum}>
            {r.entries.length} / {num(r.maxBets)}
          </Line>
          <Line label={t.operatorFee}>{t.feeDisplay}</Line>
          <OperatorReport r={r} />
          <p className="hint">
            <Rule r={t.feeShort} />
          </p>
          <details className="fold">
            <summary>
              {t.howFee}
              <Icon name="down" />
            </summary>
            <p>
              <Rule r={t.operatorRule} />
            </p>
            <p>
              <Rule r={t.payRule} />
            </p>
          </details>
          <Line label={t.deadline}>{time(r.opens + 3600, t.zh)} UTC</Line>
          <Line label={t.sealAt}>{time(r.opens + 5400, t.zh)} UTC</Line>
          <Line label={t.resultAt}>{time(r.opens + 59400, t.zh)} UTC</Line>
          <p className="hint">
            <Rule r={t.carryRule} />
          </p>
          <details className="fold">
            <summary>
              {t.limits}
              <Icon name="down" />
            </summary>
            <p>
              <Rule r={t.refRule} />
            </p>
            <p>
              <Rule r={t.readyRule} />
            </p>
            <p>
              <Rule r={t.independent} />
            </p>
            <p>
              <Rule r={t.waitRule} />
            </p>
          </details>
          <Checks r={r} />
          <p className="hint">{play ? t.practicePreview : t.draftNote}</p>
          {play && (
            <button
              className="primary"
              data-place-bet
              onClick={() => {
                if (allowed) play(stake)
              }}
            >
              {t.practiceStart}
              <Icon name="play" />
            </button>
          )}
          <button
            className={play ? 'secondary' : 'primary'}
            onClick={() => {
              if (canEnter(r, online)) {
                save({ event: r.event, pool: r.pool, period: r.period, index, stake })
                onClose()
              }
            }}
          >
            {t.ack}
            <Icon name="check" />
          </button>
          <button className="text-btn centered" onClick={onClose}>
            {t.cancel}
          </button>
        </Modal>
      )}
    </section>
  )
}
