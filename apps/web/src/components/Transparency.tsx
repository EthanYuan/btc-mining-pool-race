import { refundRecords } from '../../../../deployments/testnet3-v4/assistance.json'
import { useContext, useEffect, useRef } from 'react'
import { useCopy } from '../copy/index.ts'
import { type RoundSummary, type Snapshot } from '../data/feed.ts'
import { confirmedRefunds, ratio } from '../data/observer.ts'
import { formatCkb } from '../lib/format.ts'
import { time } from '../lib/names.ts'
import './transparency.css'

import { ObserverContext, observerBase as base } from '../data/useObserver.ts'
const code =
  'https://github.com/Chengxing-Alter-Ego/btc-mining-pool-race/tree/feat/race-live-panel/tools/omission-report'
export function ObserverNav() {
  const t = useCopy(),
    c = t.observer
  const value = useContext(ObserverContext)
  const enabled = !!value
  const menu = useRef<HTMLDetailsElement>(null)
  useEffect(() => {
    const el = menu.current
    if (!el) return
    function close(e: Event) {
      if (el?.open && e.target instanceof Node && !el.contains(e.target)) el.open = false
    }
    function key(e: KeyboardEvent) {
      if (el?.open && e.key === 'Escape') {
        el.open = false
        el.querySelector('summary')?.focus()
      }
    }
    document.addEventListener('pointerdown', close)
    document.addEventListener('focusin', close)
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('pointerdown', close)
      document.removeEventListener('focusin', close)
      document.removeEventListener('keydown', key)
    }
  }, [enabled])
  if (!value) return null
  const { report, unavailable } = value
  return (
    <>
      <a className="observer-link" href={base} target="_blank" rel="noreferrer">
        {c.link} ↗
      </a>
      <details className="observer-menu" ref={menu}>
        <summary aria-label={c.history + ' ' + (report ? ratio(report.missed, report.expected) : '—')}>
          <span className="rate-label">{c.history}</span>
          <span className="rate-short">{t.zh ? '漏单率' : 'Missed'}</span>
          <b>{report ? ratio(report.missed, report.expected) : '—'}</b>
          <svg aria-hidden="true" viewBox="0 0 12 12" width="12" height="12">
            <path d="m2 4 4 4 4-4" stroke="currentColor" strokeWidth="1.5" fill="none" />
          </svg>
        </summary>
        <section className="panel transparency">
          <h2>{c.title}</h2>
          {report ? (
            <>
              <dl>
                {(
                  [
                    [c.all, report],
                    [c.early, report.early],
                  ] as const
                ).map(([label, v]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>
                      <small>
                        {v.missed} / {v.expected}
                      </small>{' '}
                      {ratio(v.missed, v.expected)}
                    </dd>
                  </div>
                ))}
                <div>
                  <dt>{c.unsealed}</dt>
                  <dd>{report.unsealed}</dd>
                </div>
              </dl>
              {confirmedRefunds(report.periods, refundRecords).map(({ event, count, refund }) => (
                <small key={refund}>
                  {t.zh
                    ? `第 ${event} 场未能完成封盘，${count} 笔下注均已全额退回。`
                    : `Race ${event} ended without sealing. All ${count} bets were refunded in full.`}{' '}
                  <a
                    href={'https://pudge.explorer.nervos.org/transaction/' + refund}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {t.zh ? '查看退款记录' : 'View refund transaction'} ↗
                  </a>
                </small>
              ))}
              <small>{c.basis}</small>
              <small>
                {c.pools} {report.pools.length} · {c.sealed} {report.sealed} · {c.pending} {report.pending}
              </small>
              <small>
                CKB #{report.height} · {time(report.timestamp, t.zh)}
              </small>
            </>
          ) : (
            <small role="status">{unavailable ? c.unavailable : c.loading}</small>
          )}
          <nav>
            <a href={base} target="_blank" rel="noreferrer">
              {c.report} ↗
            </a>
            <a href={code} target="_blank" rel="noreferrer">
              {c.verify} ↗
            </a>
          </nav>
        </section>
      </details>
    </>
  )
}

export function RoundCosts({ r, data, stale }: { r: RoundSummary; data: Snapshot; stale: boolean }) {
  const c = useCopy().observer
  const observation = useContext(ObserverContext)
  if (data.network !== 'Testnet3' || !r.observer || r.observer.genesis !== data.genesis || r.outcome === 'waiting')
    return null
  const report = !stale && observation?.report?.operator === r.observer.operator ? observation.report : undefined
  const row = report?.periods.find(
    (x) => x.pool === r.pool && x.period === r.period && x.open === r.openingRef?.split(':')[0],
  )
  const costs =
    row &&
    row.settlement === r.settlement &&
    row.share === String(r.fee ?? 0n) &&
    (r.outcome !== 'cancelled' || row.status === 'unsealed')
      ? row
      : null
  return (
    <section className="panel feed-panel transparency">
      <div className="observed-cost">
        <h2>{c.cost}</h2>
        <dl>
          <div>
            <dt>{c.share}</dt>
            <dd>{formatCkb(r.fee ?? 0n)}</dd>
          </div>
          <div>
            <dt>{c.ckb}</dt>
            <dd>{costs ? formatCkb(costs.ckb.reduce((n, x) => n + BigInt(x.fee), 0n)) : c.unknown}</dd>
          </div>
          <div>
            <dt>{c.btc}</dt>
            <dd>
              {costs?.btc ? (
                <a href={'https://blockstream.info/testnet/tx/' + costs.btc.tx} target="_blank" rel="noreferrer">
                  {costs.btc.fee} sats ↗
                </a>
              ) : (
                c.unknown
              )}
            </dd>
          </div>
        </dl>
        {costs && (
          <details>
            <summary>
              {c.transactions} · {costs.ckb.length}
            </summary>
            {costs.ckb.map((x) => (
              <a
                href={'https://pudge.explorer.nervos.org/transaction/' + x.tx}
                key={x.tx}
                target="_blank"
                rel="noreferrer"
              >
                {x.tx.slice(0, 10)}…{x.tx.slice(-6)} · {formatCkb(BigInt(x.fee))} ↗
              </a>
            ))}
          </details>
        )}
        <small>{c.note}</small>
      </div>
    </section>
  )
}
