import { useState } from 'react'
import { useCopy } from '../copy/index.ts'
import { stakeAmount } from '../wallet.ts'
import type { SourceConfig } from '../data/networks.ts'
import type { RoundSummary } from '../data/feed.ts'

type Action = { round: RoundSummary } | { point: string } | { lookup: (hash: string) => void }
export function RaceWallet(props: Action & { profile: SourceConfig }) {
  const zh = useCopy().zh
  const [busy, wait] = useState(false),
    [status, set] = useState('')
  const [choice, pick] = useState(0),
    [amount, edit] = useState('')
  const round = 'round' in props ? props.round : undefined
  async function handle() {
    if (busy) return
    wait(true)
    set('')
    try {
      const wallet = await import('../transactions.ts')
      if ('lookup' in props) props.lookup(await wallet.account(props.profile))
      else
        set(
          'point' in props
            ? await wallet.refund(props.profile, props.point)
            : await wallet.place(props.profile, props.round, choice, stakeAmount(amount)),
        )
    } catch (err) {
      set(err instanceof Error ? err.message : zh ? '钱包连接失败' : 'Wallet unavailable')
    } finally {
      wait(false)
    }
  }
  return (
    <div className="panel feed-panel">
      {round && (
        <>
          <label>
            {zh ? '选择矿池' : 'Choose a group'}
            <select disabled={busy} value={choice} onChange={(e) => pick(Number(e.target.value))}>
              {round.groups.map((g, i) => (
                <option key={i} value={i}>
                  {i + 1} · {g.name || g.scripts[0].slice(0, 14)}
                </option>
              ))}
            </select>
          </label>
          <label>
            {zh ? '下注金额（CKB）' : 'Stake (CKB)'}
            <input
              disabled={busy}
              inputMode="decimal"
              value={amount}
              onChange={(e) => edit(e.target.value)}
            />
          </label>
          <small>
            {zh
              ? '下注可能全部损失。请核对钱包中的金额和收款地址。'
              : 'You may lose the full stake. Check the amount and payout address in your wallet.'}
          </small>
        </>
      )}
      <button className="feed-action" disabled={busy || (!!round && !amount)} onClick={() => void handle()}>
        {'lookup' in props
          ? zh
            ? '用 UniSat 查注单'
            : 'Look up with UniSat'
          : 'point' in props
            ? zh
              ? '取回这笔下注'
              : 'Refund this bet'
            : zh
              ? '在 UniSat 核对并下注'
              : 'Review bet in UniSat'}
      </button>
      {status && <code role="status">{status}</code>}
    </div>
  )
}
