import { useState } from 'react'
import { useCopy } from '../copy/index.ts'
import { usePlayer, optionRanks, playerRanks, type RoundView } from '../data/index.ts'
import { formatCkb } from '../lib/format.ts'
import { num, percentage, short } from '../lib/market.ts'
import { eventName, time } from '../lib/names.ts'
import { Crest, GroupInfo, Icon, Line, Modal, Rule } from './ui.tsx'
import type { Draft } from './BetForm.tsx'

type PickRace = { pick: (r: RoundView) => void }
const days = { day: 1, week: 7, month: 30, allTime: Infinity }
export function Rankings({ inspect, pick }: PickRace & { inspect: (index: number) => void }) {
  const { groups, history, players, network, now, demo, account } = usePlayer()
  const t = useCopy()
  const [mode, set] = useState<'winBoard' | 'userBoard' | 'prizeBoard'>('winBoard')
  const [range, span] = useState<keyof typeof days>('allTime')
  const [who, profile] = useState<number | null>(null)
  const periods = history.filter((r) => now - r.now <= days[range] * 86400)
  const pools = mode === 'winBoard',
    paid = mode === 'prizeBoard'
  const ranking = pools ? optionRanks(periods, groups) : playerRanks(periods, players, paid)
  return (
    <section className="panel analysis">
      <div className="panel-head">
        <h2>
          <Icon name="trophy" />
          {t.ranks}
        </h2>
        <div className="tabs">
          {(['day', 'week', 'month', 'allTime'] as const).map((k) => (
            <button key={k} aria-pressed={range === k} onClick={() => span(k)}>
              {t[k]}
            </button>
          ))}
        </div>
      </div>
      <div className="filters inside">
        {(['winBoard', 'userBoard', 'prizeBoard'] as const).map((k) => (
          <button key={k} aria-pressed={k === mode} onClick={() => set(k)}>
            {t[k]}
          </button>
        ))}
      </div>
      <div className="subline">
        {network} · {demo && t.sampleTime} {time(now, t.zh)} UTC ·{' '}
        <details className="rate-help">
          <summary>
            {pools ? t.howRate : paid ? t.prizeBoard : t.userBoard}
            <Icon name="down" size={14} />
          </summary>
          <p>
            <Rule r={pools ? t.rankRule : paid ? t.prizeRule : t.playerRule} />
          </p>
        </details>
      </div>
      <div className="rank-row labels">
        <span>#</span>
        <span>{pools ? t.option : t.participant}</span>
        <span>{pools ? t.valid : t.hits}</span>
        <span>{pools ? t.trend : t.periods}</span>
        <span>{paid ? t.prize : pools ? t.rates : t.rate}</span>
      </div>
      {ranking.map(({ id, index: i, hits, total, rounds, wins, amount }, pos) => {
        const g = groups[i],
          p = players[i]
        return (
          <button key={id} className="rank-row" onClick={() => (pools ? inspect(i) : profile(i))}>
            <strong className={'place p' + (pos + 1)}>{pos + 1}</strong>
            <span className="group-cell">
              {pools ? <Crest index={i} /> : <span className="avatar">{p.name[0]}</span>}
              <span>
                <b>
                  {pools
                    ? short(g.members[0].address, 8)
                    : p.name + (p.lock === account?.lock ? ' · ' + t.user : '')}
                </b>
                <small>{pools ? g.name : short(p.lock, 8)}</small>
              </span>
            </span>
            <b>
              {hits} / {total}
            </b>
            {pools ? (
              <span className="form-dots">
                {periods
                  .filter((r) => r.valid && r.groupIds.includes(id))
                  .slice(0, 10)
                  .reverse()
                  .map((r) => (
                    <i
                      key={r.event}
                      style={{
                        background: r.groupIds[r.blocks.at(-1)?.hit ?? -1] === g.id ? g.color : undefined,
                      }}
                    />
                  ))}
              </span>
            ) : (
              <span>
                {wins} / {rounds}
              </span>
            )}
            <strong>{!total ? t.unknown : paid ? num(amount) + ' CKB' : percentage(hits, total)}</strong>
          </button>
        )
      })}
      {who !== null && (
        <Modal title={players[who].name} close={() => profile(null)}>
          <small>{t.payLock}</small>
          <code>{players[who].lock}</code>
          <h3>{t.history}</h3>
          {periods.flatMap((r) =>
            r.entries
              .filter((b) => b.owner === who)
              .map((b) => (
                <button className="story" key={b.outpoint} onClick={() => pick(r)}>
                  #{r.event} · {groups[b.choice].name}
                  <span>
                    {r.outcome === 'refund'
                      ? t.refund
                      : r.outcome === 'carry'
                        ? t.state.rolled
                        : b.choice === (r.original ?? r.blocks).at(-1)?.hit
                          ? t.hit
                          : t.state.lost}
                  </span>
                  <b>{num(b.stake)} CKB</b>
                  <Icon name="right" />
                </button>
              )),
          )}
        </Modal>
      )}
    </section>
  )
}
export function Bets({ drafts, pick, restore }: PickRace & { drafts: Draft[]; restore: (d: Draft) => void }) {
  const { groups, players, account, network, demo } = usePlayer()
  const t = useCopy()
  if (!account) return <section className="panel pad">{t.readOnly}</section>
  const myBets = account.bets
  const closed = myBets.filter(({ r }) => r.stage === 'settled')
  const stakes = closed.reduce((s, { b }) => s + b.stake, 0)
  const received = (kind: 'refund' | 'prize') =>
    closed
      .filter(({ r }) => r.outcome === kind)
      .reduce((s, { r, b }) => s + (r.payments.find((o) => o.bet === b.outpoint)?.amount ?? 0), 0)
  const unresolved = myBets.reduce((s, { b }) => s + b.stake, 0) - stakes
  return (
    <section className="panel analysis">
      <div className="panel-head">
        <h2>
          <Icon name="ticket" />
          {t.bets}
          {demo && <span className="soft"> · {t.sampleHistory}</span>}
        </h2>
        <span className="soft">
          {network} · {short(account.lock)}
        </span>
      </div>
      <div className="pad">
        {drafts.length > 0 && (
          <>
            <h3>{t.draft}</h3>
            <p className="hint">{t.draftNote}</p>
            {drafts.map((d, i) => (
              <button key={i} className="story" onClick={() => restore(d)}>
                #{d.event} · {eventName(d, t.zh)} · {short(groups[d.index].members[0].address, 6)} ·{' '}
                {groups[d.index].name} <b>{formatCkb(d.stake)}</b>
                <Icon name="right" />
              </button>
            ))}
          </>
        )}
        <div className="summary-grid">
          {(
            [
              [t.totalStaked, stakes],
              [t.prize, received('prize')],
              [t.refund, received('refund')],
              [t.net, received('prize') + received('refund') - stakes],
              [t.unsettled, unresolved],
            ] as const
          ).map(([label, amount]) => (
            <div key={label}>
              <small>{label}</small>
              <b>
                {num(amount)} <small>CKB</small>
              </b>
            </div>
          ))}
        </div>
        <Line label={t.fee}>{num(account.fees)} CKB</Line>
        {myBets.map(({ r, b }) => {
          const payment = r.payments.find((o) => o.bet === b.outpoint)
          const label =
            r.stage !== 'settled'
              ? t.state[b.state]
              : r.outcome === 'refund'
                ? t.state.returned
                : r.outcome === 'carry'
                  ? t.state.rolled
                  : payment
                    ? t.state.won
                    : t.state.lost
          return (
            <details className="fold" key={b.outpoint}>
              <summary>
                <span>
                  #{r.event} · <span className="mono">{short(groups[b.choice].members[0].address, 7)}</span>
                  <small>{groups[b.choice].name}</small>
                </span>
                <b>
                  {num(b.stake)} CKB · {label}
                </b>
                <Icon name="down" />
              </summary>
              <GroupInfo index={b.choice} />
              <code>{b.outpoint}</code>
              <Line label={t.payout}>
                {payment && r.stage === 'settled' ? num(payment.amount) + ' CKB' : '—'}
              </Line>
              <Line label={t.payLock}>
                <code>{players[b.owner].lock}</code>
              </Line>
              <button className="link" onClick={() => pick(r)}>
                {eventName(r, t.zh)} · {t.details}
                <Icon name="up" size={14} />
              </button>
            </details>
          )
        })}
      </div>
    </section>
  )
}
