import '../practice.css'
import { useCopy } from '../copy/index.ts'
import { type PracticeRound, usePlayer } from '../data/index.ts'
import { formatCkb } from '../lib/format.ts'
import { num, short } from '../lib/market.ts'
import { Confirmations } from './Motion.tsx'
import { Crest, Icon, Line } from './ui.tsx'

export interface PracticeState {
  round: PracticeRound
  step: number
}

interface Props {
  game: PracticeState
  jump: (step: number) => void
  reset: () => void
  details: () => void
}

export function PracticeTicket({ game: { round, step }, jump, reset, details }: Props) {
  const { groups, demo } = usePlayer()
  const t = useCopy()
  if (!demo) return null
  const { steps, index, stake, net, paid } = round
  const { view, id } = steps[step]
  const last = steps.length - 1
  const done = step === last
  const picked = groups[index]
  const hit = view.blocks[0]?.hit
  const title = view.outcome === 'refund' ? t.state.returned : paid ? t.state.won : t.state.lost
  return (
    <section className="panel notice practice-ticket" data-practice-step={id}>
      <div className="panel-head">
        <h2>
          <Icon name="ticket" />
          {t.myPractice}
        </h2>
        <span className="soft">#{view.event}</span>
      </div>
      <div className="pad">
        <div className="practice-pick flex">
          <Crest index={index} />
          <span>
            <b>{picked.name}</b>
            <small>{short(picked.members[0].address, 8)}</small>
          </span>
          <b>{formatCkb(stake)}</b>
        </div>
        <div className="practice-progress" aria-hidden="true">
          {steps.map(({ id: key }, i) => (
            <i key={key} data-reached={i <= step} />
          ))}
        </div>
        <div className="flex spaced" role="status">
          <b>{t.stepNames[id]}</b>
          <span className="soft">
            {step + 1} / {steps.length}
          </span>
        </div>
        <Line label={t.target}>#{num(view.height)}</Line>
        <Line label={t.status}>{done ? title : step === 0 ? t.state.queued : t.state.included}</Line>
        {hit !== undefined && (
          <Line label={done ? t.confirmedResult : t.provisional}>
            {hit === null ? t.noResult : groups[hit].name}
          </Line>
        )}
        {view.stage === 'depth' || view.stage === 'spv' ? <Confirmations depth={view.depth} /> : null}
        <Line label={t.fee}>{formatCkb(demo.fee)}</Line>
        {view.outcome !== 'waiting' && (
          <Line label={done ? t.yourReturn : t.estimated}>{formatCkb(paid)}</Line>
        )}
        {done && (
          <div className="practice-result" role="status" data-net={net.toString()}>
            <span>{t.netAfterFee}</span>
            <b>
              {net > 0n && '+'}
              {formatCkb(net)}
            </b>
            <Line label={t.practiceBalance}>{formatCkb(demo.balance + net)}</Line>
          </div>
        )}
        <div className="practice-actions">
          <button className="square" aria-label={t.prevStep} disabled={!step} onClick={() => jump(step - 1)}>
            <Icon name="left" />
          </button>
          <button className="primary" onClick={done ? reset : () => jump(step + 1)}>
            {done ? t.again : t.nextStep + ' · ' + t.stepNames[steps[step + 1].id]}
            <Icon name={done ? 'return' : 'right'} />
          </button>
        </div>
        <div className="flex spaced">
          <button className="text-btn" onClick={details}>
            {t.details}
          </button>
          {!done && (
            <button className="text-btn" onClick={() => jump(last)}>
              {t.skipDraw}
            </button>
          )}
        </div>
        <p className="hint">{t.fixedDraw}</p>
        {!done && (
          <button className="text-btn centered" onClick={reset}>
            {t.endPractice}
          </button>
        )}
      </div>
    </section>
  )
}

export function PracticeReceipt({
  game: { round, step },
  resume,
}: {
  game: PracticeState
  resume: () => void
}) {
  const { groups } = usePlayer()
  const t = useCopy()
  const { view, id } = round.steps[step]
  return (
    <section className="panel pad practice-receipt">
      <div className="flex spaced">
        <h2>
          <Icon name="ticket" />
          {t.myPractice}
        </h2>
        <button className="text-btn" onClick={resume}>
          {t.resume}
          <Icon name="right" />
        </button>
      </div>
      <Line label={'#' + view.event + ' · ' + groups[round.index].name}>{formatCkb(round.stake)}</Line>
      <Line label={t.status}>{t.stepNames[id]}</Line>
      {view.stage === 'settled' && <Line label={t.netAfterFee}>{formatCkb(round.net)}</Line>}
    </section>
  )
}
