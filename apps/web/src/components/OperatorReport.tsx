import { useState } from 'react'
import { useCopy } from '../copy/index.ts'
import { usePlayer, type RoundView } from '../data/index.ts'
import { num, short } from '../lib/market.ts'
import { Icon, Line, Modal, Rule } from './ui.tsx'

const evidenceUrl =
  'https://github.com/EthanYuan/btc-mining-pool-race/blob/e126ccab33dd6c26e4fc48c25e8d913adc6f0854/tools/omission-report/example/evidence.json'

export function OperatorReport({ r }: { r: RoundView }) {
  const { demo } = usePlayer()
  const t = useCopy()
  const [expanded, show] = useState(false)
  if (!demo) return null
  const linked = demo.reportFor(r)
  const report = linked ?? demo.observerExample
  const { summary: totals, periods } = report
  const scope = t.reportDisplay
    .replace('{n}', String(report.pools.length))
    .replace('{start}', String(periods[0].period))
    .replace('{end}', String(periods[periods.length - 1].period))
  const fraction = totals.missed + ' / ' + totals.expected
  return (
    <div className="observer">
      <button type="button" className="report-button" onClick={() => show(true)} aria-haspopup="dialog">
        <span>
          <Icon name="shield" size={15} />
          {t.omissionRate}
        </span>
        <b>{linked ? totals.rate_percent + '%' : t.unknown}</b>
        <span className="report-link">
          {t.reportExample}
          <Icon name="up" size={13} />
        </span>
      </button>
      {linked ? (
        <div className="report-summary">
          <small>
            {scope} · {t.sealedPeriods} {totals.sealed}
          </small>
          <small>
            {t.reportFraction} <b>{fraction}</b>
          </small>
        </div>
      ) : (
        <small className="report-status">{t.reportEmpty}</small>
      )}
      {expanded && (
        <Modal title={t.reportTitle} close={() => show(false)}>
          <p className={linked ? 'hint' : 'warning'}>{linked ? t.reportSampleOnly : t.noOperator}</p>
          <div className="report-hero">
            <div>
              <small>{t.omissionRate}</small>
              <b>{totals.rate_percent}%</b>
            </div>
            <div>
              <small>{t.reportFraction}</small>
              <b>{fraction}</b>
            </div>
            <div>
              <small>{t.sealedPeriods}</small>
              <b>{totals.sealed}</b>
            </div>
          </div>
          <p>
            <Rule r={t.reportHow} />
          </p>
          <Line label={t.reportScope}>{scope}</Line>
          <Line label={t.snapshot}>
            #{num(report.height)} · {report.confirmations} {t.blocks}
          </Line>
          <Line label={t.observerKey}>
            <code>{short(report.operator)}</code>
          </Line>
          <div className="report-rows">
            {periods.map((p) => (
              <div key={p.open_tx} className="report-period">
                <b>{t.perLabel.replace('{n}', String(p.period))}</b>
                {p.status === 'sealed' ? (
                  <>
                    <span>
                      {t.reportFraction}{' '}
                      <strong>
                        {p.missed} / {p.expected}
                      </strong>
                    </span>
                    <span className={p.missed ? 'report-miss' : ''}>{p.rate_percent}%</span>
                  </>
                ) : (
                  <span>{t.reportExpired}</span>
                )}
              </div>
            ))}
          </div>
          <Line label={t.reportLate}>{totals.late}</Line>
          <Line label={t.reportSame}>{totals.tie_excess}</Line>
          <Line label={t.reportOpen}>{totals.pending}</Line>
          <Line label={t.reportExpired}>{totals.unsealed}</Line>
          <p>
            <Rule r={t.reportTie} />
          </p>
          <p className="hint">
            <Rule r={t.reportNote} />
          </p>
          <details className="fold">
            <summary>
              {t.reportRaw}
              <Icon name="down" size={15} />
            </summary>
            <small>{t.observerKey}</small>
            <code>{report.operator}</code>
            <small>{t.observerPool}</small>
            <code>{periods[0].pool}</code>
            <small>CKB · Genesis</small>
            <code>{report.genesis}</code>
            <small>CKB · #{num(report.height)}</small>
            <code>{report.block_hash}</code>
            {periods.map((p) => (
              <div className="receipt" key={p.open_tx}>
                <b>{t.perLabel.replace('{n}', String(p.period))}</b>
                <small>{t.stepNames.opened}</small>
                <code>{p.open_tx}</code>
                {p.seal_tx && (
                  <>
                    <small>{t.sealTx}</small>
                    <code>{p.seal_tx}</code>
                  </>
                )}
                {p.evidence.map((b) => (
                  <div key={b.outpoint}>
                    <small>
                      #{num(b.height)} · {num(Number(b.stake_shannons) / 1e8)} CKB ·{' '}
                      {t.evidenceStatus[b.status as keyof typeof t.evidenceStatus] ?? b.status}
                    </small>
                    <code>{b.outpoint}</code>
                  </div>
                ))}
              </div>
            ))}
            <a className="link" href={evidenceUrl} target="_blank" rel="noreferrer">
              {t.reportSource}
              <Icon name="up" size={14} />
            </a>
          </details>
        </Modal>
      )}
    </div>
  )
}
