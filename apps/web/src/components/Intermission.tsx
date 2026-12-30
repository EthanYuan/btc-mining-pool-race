import { useState } from 'react'
import encodeQR from 'qr'
import { useCopy } from '../copy/index.ts'
import type { Snapshot } from '../data/feed.ts'
import { time } from '../lib/names.ts'
import config from '../../../../deployments/testnet3-v4/assistance.json'
import './assist.css'

const qr = encodeQR(config.address, 'data-url', { scale: 4 })
export function Intermission({ data }: { data: Snapshot }) {
  const { zh } = useCopy()
  const [copied, set] = useState(false)
  const next = data.plans.filter((p) => p.opens > data.now).sort((a, b) => a.opens - b.opens)[0]
  const rounds = data.lobby ?? []
  const support = [...rounds, ...(data.rounds?.items ?? [])].some(
    (r) => r.observer?.operator === config.operator && r.observer.genesis === data.genesis,
  )
  const opening = rounds.some((r) => r.phase === 'open' && !r.openingConfirmed && data.now < r.terms.betDeadline)
  const waiting = rounds.filter((r) => r.phase === 'refundPending').length
  return (
    <section className="intermission">
      <div>
        <strong>{zh ? '暂无可下注的奖池' : 'No pools open for bets'}</strong>
        <span>
          {opening
            ? zh
              ? '新场次正在等待开局确认。'
              : 'A new race is awaiting opening confirmations.'
            : next
              ? (zh ? '下一场计划开局 · ' : 'Next scheduled opening · ') + time(next.opens, zh)
              : zh
                ? '主办方尚未公布下一场开局时间。'
                : 'No new opening has been scheduled.'}
          {waiting > 0 &&
            (zh
              ? `另有 ${waiting} 场待处理退款，可在对应场次查看进度。`
              : ` Refunds pending in ${waiting} races. See each race for details.`)}
        </span>
      </div>
      {support && (
        <details>
          <summary>{zh ? '支持测试网运营' : 'Support testnet operation'}</summary>
          <div className="support-body">
            <img width="136" height="136" alt="Bitcoin Testnet3" src={qr} />
            <div>
              <strong>Bitcoin Testnet3</strong>
              <p>
                {zh
                  ? '主办方公布的测试币地址，用于支付 BTC 封盘承诺手续费。仅限 Testnet3，请勿发送主网资产。自愿支持无回报，不保证开局时间。'
                  : 'The operator publishes this address for commitment fees. Only send Testnet3 coins. No rewards or guaranteed opening time.'}
              </p>
              <a
                target="_blank"
                rel="noreferrer"
                href={'https://blockstream.info/testnet/address/' + config.address}
              >
                {config.address} ↗
              </a>
              <button
                type="button"
                onClick={() =>
                  void navigator.clipboard?.writeText(config.address).then(
                    () => set(true),
                    () => set(false),
                  )
                }
              >
                {copied ? (zh ? '已复制' : 'Copied') : zh ? '复制地址' : 'Copy address'}
              </button>
            </div>
          </div>
        </details>
      )}
    </section>
  )
}
