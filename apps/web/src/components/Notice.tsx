import { useState } from 'react'
import { useCopy } from '../copy/index.ts'
import { usePlayer, type RoundView } from '../data/index.ts'
import { num, percentage, pot } from '../lib/market.ts'
import { time } from '../lib/names.ts'
import { Confirmations } from './Motion.tsx'
import { OperatorReport } from './OperatorReport.tsx'
import { Icon, Line, Modal, Rule } from './ui.tsx'

export function Notice({ r, details, open }: { r: RoundView; details: () => void; open: () => void }) {
  const { groups, players, demo } = usePlayer()
  const t = useCopy(),
    [recover, set] = useState(false),
    done = r.stage === 'settled'
  const last = r.blocks.at(-1),
    hit = last?.hit,
    watch = r.stage === 'watch'
  const refund = ['request', 'wait', 'returnable'].includes(r.stage)
  const refundable = r.outside.filter((x) => x.state === 'returnable')
  const hasIndividualRefund = refundable.length > 0
  const reason = r.outside[0]?.reason
  const readyToSeal = r.stage === 'collect' && r.now >= r.opens + 5400 && r.entries.length > 0
  const action = !hasIndividualRefund && r.stage === 'request' ? t.refundRequest : t.publicRefund
  return (
    <section className="panel notice">
      <div className="panel-head">
        <h2>
          <Icon name="block" />
          {t.status}
        </h2>
        <span className="soft">{t.stage[r.stage]}</span>
      </div>
      <div className="pad">
        {r.stage === 'planned' ? (
          <p>
            <Rule r={t.forecast} />
          </p>
        ) : (
          <>
            {!last && !done && <Line label={t.target}>#{num(r.height)}</Line>}
            {last && (
              <Line label={done ? t.currentChain : t.provisional}>
                #{num(last.height)} · {hit == null ? t.skip : groups[hit].name}
              </Line>
            )}
            {last && hit != null && (
              <Line label={t.shareOfReward}>{percentage(last.shares[hit], last.total)}</Line>
            )}
            {last?.hit === null && <p>{t.noHit}</p>}
            {watch && (
              <p>
                <Rule r={t.waiting} />
              </p>
            )}
            {r.original && (
              <p className="warning">
                <Rule r={t.reorg} />
              </p>
            )}
            {(r.stage === 'depth' || r.stage === 'spv') && (
              <>
                <Line label={t.depth}>{r.depth} / 5</Line>
                <Confirmations depth={r.depth} />
              </>
            )}
            {r.stage === 'collect' && (
              <>
                <Line label={t.deadline}>{time(r.opens + 3600, t.zh, false)} UTC</Line>
                <Line label={t.sealAt}>{time(r.opens + 5400, t.zh, false)} UTC</Line>
                <Line label={t.entries}>
                  {r.entries.length} / {num(r.maxBets)}
                </Line>
                {readyToSeal ? (
                  <p className="warning">
                    <b>{t.freezeTitle}</b> <Rule r={t.freezePending} />
                  </p>
                ) : (
                  r.now < r.opens + 5400 && (
                    <p>
                      <Rule r={t.sealWhen} />
                    </p>
                  )
                )}
              </>
            )}
            {r.sealedAt && r.stage === 'seal' && (
              <Line label={t.frozen}>{time(r.sealedAt, t.zh, false)} UTC</Line>
            )}
            {reason === 'tie' && (
              <p className="warning">
                <b>{t.tieHeading}</b> <Rule r={t.reportTie} />
              </p>
            )}
            {reason === 'late' && (
              <p className="warning">
                <b>{t.lateHeading}</b> <Rule r={t.lateRule} />
              </p>
            )}
            {reason === 'uncollected' && r.sealedAt && (
              <p className="warning">
                <b>{t.uncollectedHeading}</b> <Rule r={t.omittedRule} />
              </p>
            )}
            {r.entries.length === 0 && r.stage === 'collect' && (
              <p>
                <Rule r={t.noRoster} />
              </p>
            )}
            <h3>
              {t.funds} · {done ? t.confirmed : t.unpaid}
            </h3>
            {r.review !== 'clear' && (
              <p className="warning">
                <Rule r={t.review[r.review]} />
              </p>
            )}
            {r.outcome !== 'waiting' && (
              <>
                {r.entries.length ? (
                  <Line label={(done ? '' : t.estimated + ' · ') + t[r.outcome]}>
                    {num(r.outcome === 'carry' ? pot(r) : r.payments.reduce((s, p) => s + p.amount, 0))} CKB
                  </Line>
                ) : (
                  <p>
                    <Rule r={t.noRoster} />
                  </p>
                )}
                {r.outcome === 'carry' && (
                  <>
                    <Line label={t.to}>
                      {r.pool} · {r.period + 1}
                    </Line>
                    <p>
                      <Rule r={t.noAdvance} />
                    </p>
                  </>
                )}
                {r.outcome === 'refund' && last?.hit === null && (
                  <p>
                    <Rule r={t.noneLeft} />
                  </p>
                )}
                {r.outcome === 'refund' && r.carry > 0 && (
                  <>
                    <Line label={t.retained}>{num(r.carry)} CKB</Line>
                    {!r.entries.length && (
                      <p>
                        <Rule r={t.readyRule} />
                      </p>
                    )}
                  </>
                )}
              </>
            )}
            {r.outcome === 'waiting' && <Line label={t.heldPot}>{num(pot(r))} CKB</Line>}
            {r.outcome === 'prize' && (
              <Line label={done ? t.commission : t.feeEstimate}>{num(r.fee)} CKB</Line>
            )}
            {refund && (
              <>
                <p>
                  <Rule r={t.waitRule} />
                </p>
                <Line label={t.resultAt}>{time(r.opens + 59400, t.zh)} UTC</Line>
                {r.requestAt && (
                  <>
                    <Line label={t.confirmedAt}>{time(r.requestAt, t.zh)} UTC</Line>
                    <Line label={t.returnAt}>{time(r.requestAt + 7200, t.zh)} UTC</Line>
                  </>
                )}
              </>
            )}
            {r.outcome === 'prize' &&
              r.payments.map((p) => (
                <Line key={p.bet} label={players[p.owner].name + ' · ' + (done ? t.payout : t.estimated)}>
                  {num(p.amount)} CKB
                </Line>
              ))}
            {r.outside.length > 0 && (
              <h3>
                {t.outsideTitle} · {r.outside.length}
              </h3>
            )}
            {r.outside.map((b) => (
              <Line key={b.outpoint} label={players[b.owner].name + ' · ' + t.state[b.state]}>
                {num(b.stake)} CKB
              </Line>
            ))}
            {r.outside.length > 0 && <OperatorReport r={r} />}
            {(hasIndividualRefund || refund) && (
              <button className="primary" onClick={() => set(true)}>
                {t.exitAction}
                <Icon name="right" />
              </button>
            )}
          </>
        )}
        <div className="stamp">Bitcoin / CKB · {time(r.now, t.zh)} UTC</div>
        <button className="secondary" onClick={details}>
          {t.details}
          <Icon name="right" />
        </button>
        <button className="text-btn centered" onClick={open}>
          {t.playNow}
          <Icon name="arrow" />
        </button>
      </div>
      {recover && (
        <Modal title={t.recovery} close={() => set(false)}>
          <h3>{r.stage === 'wait' ? t.stage.wait : action}</h3>
          <p>
            <Rule r={hasIndividualRefund ? t.independent : t.waitRule} />
          </p>
          {hasIndividualRefund ? (
            <>
              <Line label={t.readyReturn}>{time(r.opens + 5400, t.zh)} UTC</Line>
              {refundable.map((b) => (
                <div className="receipt" key={b.outpoint}>
                  <Line label={players[b.owner].name}>{num(b.stake)} CKB</Line>
                  <small>{t.refundTo}</small>
                  <code>{players[b.owner].lock}</code>
                  <small>{t.ref}</small>
                  <code>{b.outpoint}</code>
                </div>
              ))}
              <p>
                <Rule r={t.notInPool} />
              </p>
            </>
          ) : (
            <>
              <Line label={t.ref}>
                <code>{r.roundRef}</code>
              </Line>
              <Line label={t.resultAt}>{time(r.opens + 59400, t.zh)} UTC</Line>
            </>
          )}
          {r.requestAt && <Line label={t.returnAt}>{time(r.requestAt + 7200, t.zh)} UTC</Line>}
          <p className="hint">
            <Rule r={t.recheck} />
          </p>
          {demo && <p className="hint">{t.noSign}</p>}
        </Modal>
      )}
    </section>
  )
}
