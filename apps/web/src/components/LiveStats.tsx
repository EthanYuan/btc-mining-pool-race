import { useMemo, useState } from 'react'
import { useCopy } from '../copy/index.ts'
import { readRankings, readTrends, type RoundSummary, type Snapshot } from '../data/feed.ts'
import type { TestnetSource } from '../data/testnet.ts'
import { useRead } from '../data/useRead.ts'
import { formFor } from '../lib/form.ts'
import { formatCkb, formatInt } from '../lib/format.ts'
import { percentage, short } from '../lib/market.ts'
import { silk, silks } from '../lib/runners.ts'
import { useWallet } from '../walletContext.ts'
import { TrendPanel } from './Charts.tsx'
import { Icon, Modal, Rule } from './ui.tsx'

type Props = { source: TestnetSource; data: Snapshot; stale: boolean }

export function LiveTrends({ r, data, source, stale }: Props & { r: RoundSummary }) {
  const t = useCopy()
  const [selected, inspect] = useState<number | null>(null)
  const btc = data.bitcoin
  const head = !stale && btc.status === 'ready' ? btc.trail[0] : undefined
  const result = useRead(head?.hash ?? null, data, async (signal) =>
    readTrends(await source.get('trends', signal), data),
  )
  const blocks = result?.value?.length && result.value.length >= btc.trail.length ? result.value : btc.trail
  const series = useMemo(() => {
    const { hits } = formFor(r.groups, blocks)
    return blocks.map(({ height }, i) => ({ height, hit: hits[i] })).reverse()
  }, [r.groups, blocks])
  const groups = r.groups.map((g, i) => ({
    id: g.scripts[0],
    name: '#' + (i + 1) + ' ' + silk(i, t.zh),
    color: silks[i].color,
    members: g.scripts.map((address) => ({ address })),
  }))
  if (!head || series.length < 6)
    return (
      <p className="panel feed-panel" role="status">
        {stale
          ? t.feed.stale
          : !head
            ? t.feed.btcMissing
            : result?.failed
              ? t.feed.failed
              : t.zh
                ? '正在同步连续的 BTC 区块…'
                : 'Syncing consecutive Bitcoin blocks…'}
      </p>
    )
  return (
    <>
      {result?.failed && (
        <p className="warning" role="status">
          {t.zh
            ? '长区间数据暂不可用，仅显示已核对的连续区块。'
            : 'Longer history unavailable. Showing only previously checked consecutive blocks.'}
        </p>
      )}
      <TrendPanel
        {...{ groups, inspect }}
        network={data.network}
        tip={head.height}
        initial={0}
        mappingHash={r.mappingHash}
        series={(n) => series.slice(-n)}
      />
      {selected !== null && groups[selected] && (
        <Modal title={groups[selected].name} close={() => inspect(null)}>
          <div className="group-info">
            <b>{r.groups[selected].name}</b>
            {r.groups[selected].scripts.map((script) => (
              <code key={script}>{script}</code>
            ))}
            {r.mappingHash && (
              <>
                <small>{t.map}</small>
                <code>{r.mappingHash}</code>
              </>
            )}
          </div>
        </Modal>
      )}
    </>
  )
}

const ranges = { day: 1, week: 7, month: 30, allTime: 0 }
type Board = 'winBoard' | 'userBoard' | 'prizeBoard'
type Score = { id: string; hits: number; total: number }
function byRate(a: Score, b: Score) {
  const diff = BigInt(b.hits) * BigInt(a.total) - BigInt(a.hits) * BigInt(b.total)
  return Number(diff) || b.total - a.total || a.id.localeCompare(b.id)
}

export function LiveRankings({ source, data, stale }: Props) {
  const t = useCopy()
  const { current } = useWallet()
  const [mode, setMode] = useState<Board>('winBoard')
  const [days, setDays] = useState(0)
  const [limit, show] = useState(25)
  const path = 'rankings' + (days ? '?days=' + days : '')
  const read = useRead(stale ? null : path, data, async (signal) =>
    readRankings(await source.get(path, signal), data, days),
  )
  const ranks = read?.failed ? undefined : read?.value
  const groups = mode === 'winBoard',
    paid = mode === 'prizeBoard'
  const rows = useMemo(
    () =>
      !ranks
        ? []
        : groups
          ? [...ranks.groups].sort(byRate)
          : ranks.players
              .filter((p) => !paid || p.paid > 0n)
              .sort((a, b) => (paid ? Number(b.paid - a.paid) : 0) || byRate(a, b)),
    [ranks, groups, paid],
  )
  return (
    <section className="panel analysis standings">
      <div className="panel-head">
        <h2>
          <Icon name="trophy" />
          {t.ranks}
        </h2>
        <div className="tabs">
          {(['day', 'week', 'month', 'allTime'] as const).map((k) => (
            <button
              key={k}
              aria-pressed={days === ranges[k]}
              onClick={() => {
                setDays(ranges[k])
                show(25)
              }}
            >
              {t[k]}
            </button>
          ))}
        </div>
      </div>
      <div className="filters inside">
        {(['winBoard', 'userBoard', 'prizeBoard'] as const).map((k) => (
          <button
            key={k}
            aria-pressed={mode === k}
            onClick={() => {
              setMode(k)
              show(25)
            }}
          >
            {t[k]}
          </button>
        ))}
      </div>
      <div className="subline">
        {data.network} · {t.zh ? '按开局时间统计' : 'By opening time'} · {data.confirmations}{' '}
        {t.zh ? '次 CKB 确认' : 'CKB confirmations'}
        {ranks && (
          <>
            {' '}
            · {ranks.periods} {t.zh ? '场有效比赛' : 'valid races'} · CKB #{formatInt(ranks.at.height)}
          </>
        )}
      </div>
      <p className="hint">
        <Rule r={groups ? t.rankRule : paid ? t.prizeRule : t.playerRule} />
      </p>
      {!ranks || !rows.length ? (
        <p className="subline" role="status">
          {stale
            ? t.feed.stale
            : read?.failed
              ? t.feed.failed
              : !ranks
                ? t.feed.loadingPage
                : t.zh
                  ? '暂无数据'
                  : 'No data yet'}
        </p>
      ) : (
        <>
          <div className="standing labels">
            <span>#</span>
            <span>{groups ? t.option : t.participant}</span>
            <span>{groups ? t.valid : t.hits}</span>
            <span>{paid ? t.prize : t.rate}</span>
          </div>
          {rows.slice(0, limit).map((row, i) => (
            <details className="score" key={row.id}>
              <summary className="standing">
                <strong className={'place p' + (i + 1)}>{i + 1}</strong>
                <span>
                  {'name' in row ? row.name || short(row.scripts[0], 10) : short(row.id, 6)}
                  {!groups && current?.lockHash === row.id && <em> · {t.user}</em>}
                  {'name' in row && <small>{short(row.id, 6)}</small>}
                  {'wins' in row && (
                    <small>
                      {t.periods} {row.wins}/{row.rounds}
                    </small>
                  )}
                </span>
                <span>
                  {row.hits}/{row.total}
                </span>
                <strong>
                  {paid && 'paid' in row ? formatCkb(row.paid) : percentage(row.hits, row.total)}
                </strong>
              </summary>
              <code>{row.id}</code>
              {'scripts' in row && row.scripts.map((s) => <code key={s}>{s}</code>)}
            </details>
          ))}
          {rows.length > limit && (
            <button className="feed-action" onClick={() => show(limit + 25)}>
              {t.zh ? '显示更多' : 'Show more'}
            </button>
          )}
        </>
      )}
    </section>
  )
}
