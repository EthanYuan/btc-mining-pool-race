import { useEffect, useState } from 'react'
import { useCopy } from '../copy/index.ts'
import { useWallet } from '../walletContext.ts'
import type { RoundSummary, Snapshot } from '../data/feed.ts'
import type { SourceConfig } from '../data/networks.ts'
import { formatCkb } from '../lib/format.ts'
import { actions, isPublicRace, situation, type Kind } from '../lib/assist.ts'
import type { Observed, Preview } from '../assistTransactions.ts'
import config from '../../../../deployments/testnet3-v4/assistance.json'
import { canWrite } from '../wallet.ts'

type Props = { data: Snapshot; r: RoundSummary; profile?: SourceConfig; stale: boolean }
export function Assistance({ data, r, profile, stale }: Props) {
  if (
    !canWrite(profile, stale) ||
    !isPublicRace(profile, data) ||
    data.status !== 'ready' ||
    data.bitcoin.status !== 'ready' ||
    r.observer?.operator !== config.operator ||
    r.observer.genesis !== data.genesis ||
    !r.count ||
    r.outcome !== 'waiting' ||
    !r.termsHash ||
    !data.ckb.medianMs
  )
    return null
  const median = Math.floor(data.ckb.medianMs / 1000)
  if (r.phase === 'open' && median < r.terms.sealDeadline) return null
  return <Checks key={r.roundRef} {...{ r, profile, median, tip: data.bitcoin.height }} />
}
function Checks({
  r,
  profile,
  median,
  tip,
}: {
  r: RoundSummary
  profile: SourceConfig
  median: number
  tip: number | null
}) {
  const { zh } = useCopy()
  const [observed, set] = useState<Observed>()
  const [failed, fail] = useState(false)
  const [nonce, refresh] = useState(0)
  const basis = situation(r, median, tip)
  const needsProof = r.phase !== 'open' && tip !== null && (tip >= basis.depth || tip < basis.last)
  const manualOnly = r.phase === 'refundPending' && basis.refund !== null && median >= basis.refund
  const [manual, scan] = useState(false)
  const auto = needsProof && (!manualOnly || manual)
  const [request] = useState({ r, profile })
  useEffect(() => {
    if (!auto) return
    let stop = false
    async function check() {
      try {
        const result = await (await import('../assistTransactions.ts')).observe(request.profile, request.r)
        if (!stop) {
          set(result)
          fail(false)
        }
      } catch {
        if (!stop) {
          set(undefined)
          fail(true)
        }
      }
    }
    void check()
    const timer = setInterval(check, 90000)
    return () => {
      stop = true
      clearInterval(timer)
    }
  }, [auto, request, nonce, tip])
  const verified = auto && observed && observed.state.tip === tip ? observed : undefined
  const choices = actions({
    ...basis,
    ...(verified
      ? {
          confirmedAt: verified.state.confirmedAt,
          commitment: verified.state.commitment,
          proofAt: verified.state.proofAt,
        }
      : {}),
  })
  const { current, connect } = useWallet()
  const [proposal, show] = useState<{ kind: Kind; plan: Preview }>()
  const [busy, wait] = useState(false)
  const [error, problem] = useState('')
  const [sent, record] = useState('')
  const valid =
    proposal &&
    choices.some((v) => v.kind === proposal.kind) &&
    (proposal.plan.asset === 'BTC' || current?.lockHash === proposal.plan.address)
      ? proposal
      : undefined
  const names = zh
    ? {
        seal: '封盘',
        commit: '提交 BTC 承诺',
        settle: '按证明结算',
        request: '申请整局退款',
        refund: '执行整局退款',
      }
    : {
        seal: 'Seal roster',
        commit: 'Commit on Bitcoin',
        settle: 'Settle with proofs',
        request: 'Request round refund',
        refund: 'Refund all admitted bets',
      }
  async function run(kind: Kind, plan?: Preview) {
    if (busy) return
    wait(true)
    problem('')
    show(undefined)
    try {
      if (plan) {
        record(await plan.send())
        return
      }
      const { prepare } = await import('../assistTransactions.ts')
      show({ kind, plan: await prepare(profile, r, kind, current) })
    } catch (e) {
      const code = e instanceof Error ? e.message : ''
      problem(
        code === 'UniSat' || code === 'UTXO'
          ? zh
            ? '请使用 UniSat 的 Testnet3 原生隔离见证地址，至少需要一笔 455 测试聪的已确认余额。'
            : 'Use a native SegWit UniSat Testnet3 account with a confirmed input of at least 455 sats.'
          : plan
            ? zh
              ? '未收到广播确认。请先在钱包或浏览器核对交易，再决定是否重试。'
              : 'Submission unconfirmed. Check wallet history before retrying.'
            : zh
              ? '暂时无法生成预览。请检查钱包余额、网络和本场最新状态。'
              : 'Preview unavailable. Check the wallet balance, network and latest round.',
      )
    } finally {
      wait(false)
    }
  }
  const highlight = choices.some((v) => v.highlight)
  const status = verified?.state.commitment
  if (!choices.length && !sent && !error && !busy) {
    // The race header already shows the refund request and its deadline.
    if (r.phase === 'refundPending') return null
    if (status === 'pending')
      return (
        <p className="assistance">
          {zh ? '已发现待确认的 BTC 承诺，无需重复提交。' : 'Commitment pending. No further submission needed.'}
        </p>
      )
    if (!(failed || verified?.unknown)) return null
  }
  return (
    <section className={'assistance' + (highlight ? ' urgent' : '')}>
      <div className="assist-title">
        <strong>
          {r.phase === 'refundPending'
            ? manualOnly
              ? zh ? '退款等待期已结束' : 'Refund wait ended'
              : zh ? '已有有效结算证明' : 'Settlement proofs verified'
            : zh ? '协助推进比赛' : 'Help advance this race'}
        </strong>
        {choices.map(({ kind }) => (
          <span key={kind}>{names[kind]}</span>
        ))}
      </div>
      {sent ? (
        <p role="status">
          {zh ? '已提交，等待链上确认' : 'Submitted, awaiting confirmation'} · {sent}
        </p>
      ) : (
        <>
          {choices.some((v) => v.kind === 'refund') && (
            <p>
              {zh
                ? `退款等待期已结束。按原收款地址退回 ${r.count} 笔，共 ${formatCkb(r.fresh)}。若有效结算先确认，以结算为准。`
                : `The wait has ended. Return ${formatCkb(r.fresh)} to ${r.count} original payouts. A settlement confirmed first takes precedence.`}
            </p>
          )}
          {choices.some((v) => v.kind === 'request') && (
            <p>
              {zh
                ? '结果已过截止时间。申请只启动等待期，期间仍可凭有效证明结算。'
                : 'The result deadline passed. This starts the waiting period. Valid proofs can still settle the race.'}
            </p>
          )}
          {choices.some((v) => v.kind === 'seal') && (
            <p>
              {zh
                ? '只锁定当前入围名单。未归集的注单可在「我的下注」单独退款。'
                : 'Freeze the current roster. Uncollected tickets can be refunded under My bets.'}
            </p>
          )}
          {choices.some((v) => v.kind === 'commit') && (
            <p>
              {zh ? '承诺最晚入块高度' : 'Latest commitment block'} #{basis.last} ·{' '}
              {zh ? '剩余区块' : 'Blocks left'} {basis.last - tip!} · UniSat Testnet3
            </p>
          )}
          {auto && (
            <small role="status">
              {failed || verified?.unknown
                ? zh
                  ? '暂时无法核实 BTC 承诺或结算证明。'
                  : 'Unable to verify the commitment or proofs.'
                : !verified
                  ? zh
                    ? '正在核对 BTC 承诺和区块确认…'
                    : 'Checking Bitcoin commitments and confirmations…'
                  : status === 'pending'
                    ? zh
                      ? '已发现待确认的 BTC 承诺，无需重复提交。'
                      : 'Commitment pending. No further submission needed.'
                    : status === 'confirmed'
                      ? zh
                        ? '已核实 BTC 承诺。'
                        : 'Bitcoin commitment verified.'
                      : status === 'absent'
                        ? zh
                          ? '未在有效区间查到承诺。'
                          : 'No commitment found in the eligible range.'
                        : zh
                          ? '封盘交易等待 24 个 CKB 确认。'
                          : 'Waiting for 24 CKB confirmations.'}
            </small>
          )}
          {manualOnly && !manual && (
            <button type="button" onClick={() => scan(true)}>
              {zh ? '检查能否凭证明结算' : 'Check settlement proofs'}
            </button>
          )}
          {auto && (failed || verified?.unknown) && (
            <button type="button" onClick={() => refresh((n) => n + 1)}>
              {zh ? '重新核对' : 'Retry check'}
            </button>
          )}
          {choices.length > 0 && (
            <details open={highlight || !!valid || busy || !!error}>
              <summary>{zh ? '查看协助方式与费用' : 'Review actions and fees'}</summary>
              <p>
                {zh
                  ? '协助者自付网络费，无额外奖励。钱包确认后才会提交。'
                  : 'You pay the network fee and receive no reward. Submission requires wallet confirmation.'}
              </p>
              {valid ? (
                <Review
                  {...valid}
                  cancel={() => show(undefined)}
                  submit={() => void run(valid.kind, valid.plan)}
                  label={names[valid.kind]}
                />
              ) : busy ? (
                <p role="status">
                  {zh ? '正在核对链上状态，请留意钱包提示…' : 'Checking the chain. Watch for wallet prompts…'}
                </p>
              ) : (
                choices.map(({ kind }) => (
                  <button
                    key={kind}
                    type="button"
                    onClick={() => (kind !== 'commit' && !current ? connect() : void run(kind))}
                  >
                    {kind !== 'commit' && !current
                      ? zh
                        ? '连接钱包'
                        : 'Connect wallet'
                      : zh
                        ? '预览'
                        : 'Preview'}{' '}
                    · {names[kind]}
                  </button>
                ))
              )}
              {error && <p role="alert">{error}</p>}
            </details>
          )}
        </>
      )}
    </section>
  )
}
function Review({
  label,
  plan,
  cancel,
  submit,
}: {
  label: string
  plan: Preview
  cancel: () => void
  submit: () => void
}) {
  const { zh } = useCopy()
  return (
    <div className="assist-review">
      <b>
        {label} · {zh ? '由你支付网络费' : 'Your fee'}{' '}
        {plan.asset === 'BTC' ? plan.fee + ' sats' : formatCkb(plan.fee)}
      </b>
      <code>{plan.address}</code>
      {plan.asset === 'BTC' ? (
        <p>
          {zh ? '找零退回原地址' : 'Change to the same address'} · {String(plan.change)} sats
        </p>
      ) : (
        <>
          <p>
            {zh ? '主办方分成' : 'Operator share'} {formatCkb(plan.share)} · {zh ? '历史及滚存奖金' : 'Carry'}{' '}
            {formatCkb(plan.carry)}
          </p>
          {plan.payouts.length > 0 && (
            <ol>
              {plan.payouts.map((p, i) => (
                <li key={i}>
                  <b>{formatCkb(p.amount)}</b> · <code>{p.lock}</code>
                </li>
              ))}
            </ol>
          )}
        </>
      )}
      <button type="button" onClick={submit}>
        {zh ? '在钱包确认并提交' : 'Confirm in wallet and submit'}
      </button>
      <button type="button" onClick={cancel}>
        {zh ? '取消' : 'Cancel'}
      </button>
    </div>
  )
}
