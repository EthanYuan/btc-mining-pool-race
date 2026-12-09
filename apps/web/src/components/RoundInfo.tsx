import { OperatorReport } from './OperatorReport.tsx'
import { useCopy } from '../copy/index.ts'
import { usePlayer, type Block, type Entry, type RoundView } from '../data/index.ts'
import { num, percentage, pot, short } from '../lib/market.ts'
import { eventName, time } from '../lib/names.ts'
import { GroupInfo, Icon, Line, Modal, Rule } from './ui.tsx'

export function Help({ close }: { close: () => void }) {
  const { demo } = usePlayer()
  const t = useCopy()
  return (
    <Modal title={t.help} close={close}>
      <div className="help-art" />
      <h3>{t.howWin}</h3>
      <p>
        <Rule r={t.window} />
      </p>
      <div className="story-blocks">
        <div>
          <small>{t.first}</small>
          <strong>{t.groupA} · 80%</strong>
          <span>{t.refund}</span>
        </div>
        <span aria-hidden="true">/</span>
        <div>
          <small>{t.second}</small>
          <strong>{t.groupB} · 92%</strong>
          <span>{t.hit}</span>
        </div>
      </div>
      <p>
        <Rule r={t.blockExample} />
      </p>
      <p className="hint">
        <Rule r={t.tagNote} />
      </p>
      <h3>{t.howSplit}</h3>
      <p>
        <Rule r={t.payRule} />
      </p>
      <p className="example">
        <Rule r={t.splitExample} />
      </p>
      <h3>{t.howCollection}</h3>
      <p>
        <Rule r={t.collectionRule} />
      </p>
      <h3>{t.howFee}</h3>
      <p>
        <Rule r={t.operatorRule} />
      </p>
      <details className="fold">
        <summary>
          {t.howCarry}
          <Icon name="down" />
        </summary>
        <p>
          <Rule r={t.carryRule} />
        </p>
        <p>
          <Rule r={t.refRule} />
        </p>
        <p>
          <Rule r={t.readyRule} />
        </p>
      </details>
      <details className="fold">
        <summary>
          {t.howRefund}
          <Icon name="down" />
        </summary>
        <p>
          <Rule r={t.independent} />
        </p>
        <p>
          <Rule r={t.missRule} />
        </p>
        <p>
          <Rule r={t.waitRule} />
        </p>
      </details>
      {demo && <p className="hint">{t.noSign}</p>}
    </Modal>
  )
}
function Evidence({ b }: { b: Block }) {
  const { groups } = usePlayer()
  const t = useCopy()
  return (
    <details className="fold">
      <summary>
        #{num(b.height)} · {b.hit === null ? t.skip : groups[b.hit].name}
        <Icon name="down" />
      </summary>
      <small>Block hash</small>
      <code>{b.hash}</code>
      <small>Coinbase txid</small>
      <code>{b.tx}</code>
      {b.outputs.map((o, i) => (
        <div className="receipt" key={i}>
          <Line label={'vout ' + i + (o.group === null ? '' : ' · ' + groups[o.group].name)}>
            {num(o.sats)} sat
          </Line>
          <code>{o.script}</code>
        </div>
      ))}
      {b.shares.map((s, i) => (
        <Line label={groups[i].name} key={i}>
          {num(s)} sat · {percentage(s, b.total)}
        </Line>
      ))}
    </details>
  )
}
function BetLine({ b, r }: { b: Entry; r: RoundView }) {
  const { players, groups } = usePlayer()
  const t = useCopy(),
    p = players[b.owner]
  const paid = r.payments.find((o) => o.bet === b.outpoint)
  return (
    <details className="fold">
      <summary>
        {p.name} · {groups[b.choice].name}
        <b>{num(b.stake)} CKB</b>
        <Icon name="down" />
      </summary>
      <p>{t.state[b.state]}</p>
      <code>{b.outpoint}</code>
      <small>{t.payLock}</small>
      <code>{p.lock}</code>
      {paid && (
        <Line label={(r.stage === 'settled' ? t.confirmed : t.estimated) + ' · ' + t[r.outcome]}>
          {num(paid.amount)} CKB
        </Line>
      )}
    </details>
  )
}
export function Details({
  r,
  close,
  pick,
}: {
  r: RoundView
  close: () => void
  pick: (r: RoundView) => void
}) {
  const { lobby, players, groups, mappingBytes, mappingHash, network, demo } = usePlayer()
  const t = useCopy()
  const dest = lobby.find((x) => x.event === r.next)
  const source = lobby.find((x) => x.event === r.previousEvent)
  return (
    <Modal close={close} title={'#' + r.event + ' · ' + eventName(r, t.zh)}>
      <div className="kicker">
        {network} · {t.stage[r.stage]} · {demo ? t.clock : t.sourceTime} {time(r.now, t.zh)} UTC
      </div>
      <Line label={t.target}>#{num(r.height)}</Line>
      {r.stage === 'planned' ? (
        <>
          <Line label={t.starts}>{time(r.opens, t.zh)} UTC</Line>
          <Rule r={t.forecast} />
        </>
      ) : (
        <>
          <h3>{t.source}</h3>
          <Line label={t.carried}>
            {source ? (
              <button className="link" onClick={() => pick(source)}>
                #{source.event} · {num(r.carry)} CKB <Icon name="up" size={14} />
              </button>
            ) : (
              num(r.carry) + ' CKB'
            )}
          </Line>
          <Line label={t.fresh}>{num(r.fresh)} CKB</Line>
          <Line label={t.total}>{num(pot(r))} CKB</Line>
          <Line label={t.entryNum}>
            {r.entries.length} / {num(r.maxBets)}
          </Line>
          {dest && (
            <button className="link" onClick={() => pick(dest)}>
              {t.to} · #{dest.event} {eventName(dest, t.zh)} <Icon name="up" size={14} />
            </button>
          )}
          {r.outcome === 'carry' && (
            <p>
              <Rule r={t.noAdvance} /> <Rule r={t.readyRule} />
            </p>
          )}
          {r.outcome === 'refund' && r.carry > 0 && <Line label={t.retained}>{num(r.carry)} CKB</Line>}
          <h3>
            {t.funds} · {r.stage === 'settled' ? t.confirmed : t.unpaid}
          </h3>
          <OperatorReport r={r} />
          <Line label={t.operatorFee}>{t.feeDisplay}</Line>
          <p className="hint">
            <Rule r={t.collectionRule} />
          </p>
          <p className="hint">
            <Rule r={t.operatorRule} />
          </p>
          {r.stage === 'settled' && <Line label={t.commission}>{num(r.fee)} CKB</Line>}
          {r.stage !== 'settled' && r.outcome === 'prize' && (
            <Line label={t.feeEstimate}>{num(r.fee)} CKB</Line>
          )}
          {r.payments.map((o) => (
            <div key={o.bet} className="receipt">
              <Line
                label={players[o.owner].name + ' · ' + eventName({ pool: r.pool, period: o.period }, t.zh)}
              >
                {r.stage !== 'settled' && t.estimated + ' '}
                {r.outcome === 'waiting' ? t.unpaid : t[r.outcome]} · {num(o.amount)} CKB
              </Line>
              <code>{o.bet}</code>
            </div>
          ))}
          <small>{r.settlement ? 'CKB tx' : t.ref}</small>
          <code>{r.settlement || r.roundRef}</code>
          <h3>{t.evidence} · Bitcoin</h3>
          <p className="hint">
            <Rule r={t.window} />
          </p>
          {r.original && (
            <>
              <p className="warning">
                <Rule r={t.reorg} />
              </p>
              <b>{t.original}</b>
              {r.original.map((b) => (
                <Evidence key={b.hash} b={b} />
              ))}
              <b>{t.currentChain}</b>
            </>
          )}
          {r.blocks.length === 0 && (
            <p className="hint">
              {t.waitingBlock} #{num(r.height)}
            </p>
          )}
          {r.blocks.map((b) => (
            <Evidence key={b.hash} b={b} />
          ))}
          <h3>
            {t.roster} · {r.entries.length}
          </h3>
          {r.entries.map((b) => (
            <BetLine key={b.outpoint} r={r} b={b} />
          ))}
          {r.outside.length > 0 && (
            <h3>
              {t.outsideTitle} · {r.outside.length}
            </h3>
          )}
          {r.outside.map((b) => (
            <BetLine key={b.outpoint} r={r} b={b} />
          ))}
          <h3>{t.schedule} · UTC</h3>
          {(
            [
              [t.deadline, r.opens + 3600],
              [t.sealAt, r.opens + 5400],
              [t.sealTx, r.sealedAt],
              [t.resultAt, r.opens + 59400],
              [t.confirmedAt, r.requestAt],
              [t.returnAt, r.requestAt && r.requestAt + 7200],
            ] as const
          ).map(([label, ts], i) =>
            !ts && i > 3 ? null : (
              <Line key={label} label={label}>
                {ts ? time(ts, t.zh) : '—'}
              </Line>
            ),
          )}
          <p className="hint">
            <Rule r={t.waitRule} />
          </p>
          <p className="hint">
            <Rule r={t.missRule} />
          </p>
          <details className="fold">
            <summary>
              {t.map}
              <Icon name="down" />
            </summary>
            <small>ckbhash</small>
            <code>{mappingHash}</code>
            <details className="fold">
              <summary>
                PoolMap · hex
                <Icon name="down" />
              </summary>
              <code>{mappingBytes}</code>
            </details>
            {groups.map((g, i) => (
              <GroupInfo key={g.id} index={i} />
            ))}
          </details>
        </>
      )}
    </Modal>
  )
}
export function Inspect({ index, close, trend }: { index: number; close: () => void; trend: () => void }) {
  const { network, mappingHash } = usePlayer()
  const t = useCopy()
  return (
    <Modal title={t.scripts + ' · ' + String(index + 1).padStart(2, '0')} close={close}>
      <p className="hint">
        {network} · choice {index} · {t.map} {short(mappingHash)}
      </p>
      <GroupInfo index={index} />
      <p className="hint">
        <Rule r={t.tagNote} /> <Rule r={t.groupRule} />
      </p>
      <button className="secondary" onClick={trend}>
        <Icon name="trend" />
        {t.trend}
        <Icon name="arrow" />
      </button>
    </Modal>
  )
}
