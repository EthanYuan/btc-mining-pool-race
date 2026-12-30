import { ObserverContext, useObserver } from '../data/useObserver.ts'
import { ObserverNav } from './Transparency.tsx'
import { WalletButton, WalletScope } from './WalletScope.tsx'
import { canWrite } from '../wallet.ts'
import { Activity, useState, useSyncExternalStore } from 'react'
import { copies, CopyContext, useCopy } from '../copy/index.ts'
import type { Snapshot } from '../data/feed.ts'
import type { SyncIssue, TestnetSource } from '../data/testnet.ts'
import { formatInt } from '../lib/format.ts'
import { time } from '../lib/names.ts'
import { useLanguage, useTheme } from '../state.ts'
import { Horse, Icon } from './ui.tsx'
import { RaceQuestionsEntry } from './RaceQuestions.tsx'
import { Lookup, Races } from './LiveRounds.tsx'
import { LiveRankings } from './LiveStats.tsx'
import '../live.css'
import '../liveStats.css'

const navigation = [
  ['arena', 'flag'],
  ['trends', 'trend'],
  ['ranks', 'trophy'],
  ['bets', 'ticket'],
] as const
type Tab = (typeof navigation)[number][0]

export function LivePlayer({ source }: { source: TestnetSource }) {
  const connection = useSyncExternalStore(source.subscribe, source.getSnapshot, source.getSnapshot)
  const data = connection?.data
  const status = connection?.status ?? 'loading'
  const [language, setLanguage] = useLanguage()
  useTheme()
  const t = copies[language],
    f = t.feed
  const [tab, setTab] = useState<Tab>(() => {
    const view = new URLSearchParams(globalThis.location?.search).get('view')
    return navigation.find(([key]) => key === view)?.[0] ?? 'arena'
  })
  const go = (next: Tab) => {
    const url = new URL(window.location.href)
    if (next === 'arena') url.searchParams.delete('view')
    else url.searchParams.set('view', next)
    window.history.replaceState(window.history.state, '', url)
    setTab(next)
  }
  const main = source.profile?.mainnet ?? false
  const stale = status === 'stale'
  const observation = useObserver(data, stale || status !== 'ready')
  const hasRounds = !!(data?.lobby?.length || data?.rounds?.items.length || data?.plans?.length)
  const title = !data
    ? status === 'syncing'
      ? f.syncing
      : status === 'loading'
        ? f.loading
        : main
          ? t.zh
            ? '尚未连接主网'
            : 'Mainnet is not connected'
          : t.disconnected
    : !data.lobby
      ? f.unconfigured
      : f.empty

  return (
    <CopyContext value={t}>
      <WalletScope key={source.profile?.key} profile={source.profile}>
        <header>
          <div className="wrap offline-mast flex spaced">
            <div className="brand flex">
              <div className="race-symbol" aria-hidden="true">
                <i>₿</i>
                <Horse size={34} />
              </div>
              <span>
                BLOCK<em>RACE</em>
              </span>
            </div>
            <div className="tools">
              {data && canWrite(source.profile, stale || status !== 'ready') && <WalletButton />}
              <RaceQuestionsEntry />
              <button
                className="lang"
                onClick={() => setLanguage(t.zh ? 'en' : 'zh-CN')}
                aria-label={t.language}
              >
                <Icon name="globe" size={16} />
                {t.zh ? 'EN' : '中文'}
              </button>
            </div>
          </div>
        </header>
        <ObserverContext value={observation}>
          <main className="wrap live-player">
            <div className="chain-strip">
              {source.profile && (
                <select
                  className="feed-action"
                  value={source.profile.key}
                  aria-label={t.zh ? '数据来源' : 'Network source'}
                  onChange={(e) => location.assign('?lang=' + language + '&network=' + e.target.value)}
                >
                  <option value="testnet">Testnet4</option>
                  <option value="testnet3">Testnet3</option>
                  <option value="mainnet">{t.zh ? '主网 · 只读' : 'Mainnet · read only'}</option>
                </select>
              )}
              {data && (
                <ChainStatus data={data} issue={stale ? connection?.issue ?? 'ckb' : undefined}
                  httpStatus={connection?.httpStatus} />
              )}
              <button
                className="feed-action"
                onClick={() => void source.refresh()}
                disabled={status === 'loading'}
              >
                <Icon name="return" size={15} />
                {f.retry}
              </button>
            </div>
            {data?.lobby && (
              <div className="filters live-tabs">
                <nav className="live-navigation" aria-label={t.zh ? '比赛导航' : 'Race navigation'}>
                  {navigation.map(([key, icon]) => (
                    <button
                      key={key}
                      aria-current={tab === key ? 'page' : undefined}
                      className={tab === key ? 'active' : ''}
                      onClick={() => go(key)}
                    >
                      <Icon name={icon} size={17} />
                      {t[key]}
                    </button>
                  ))}
                </nav>
                <ObserverNav />
              </div>
            )}
            {data?.lobby && tab === 'bets' && (
              <Lookup stale={stale} key={data.network + ':' + data.genesis} source={source} data={data} />
            )}
            {data?.lobby && tab === 'ranks' && (
              <LiveRankings key={data.network + ':' + data.genesis} {...{ source, data, stale }} />
            )}
            {data && hasRounds ? (
              <Activity mode={tab === 'arena' || tab === 'trends' ? 'visible' : 'hidden'}>
                <Races
                  key={data.network + ':' + data.genesis}
                  source={source}
                  data={data}
                  stale={stale}
                  trends={tab === 'trends'}
                />
              </Activity>
            ) : (
              (!data?.lobby || tab === 'arena' || tab === 'trends') && (
                <section className="disconnected">
                  {status !== 'loading' && <div className="art" />}
                  <div className="offline-copy">
                    <span className="status">
                      <i />
                      {main || !source.profile?.manifest.deployment ? t.readOnly : title}
                    </span>
                    <h1 role="status">{title}</h1>
                    {data
                      ? !stale && <p>{data.lobby ? f.emptyHint : f.configHint}</p>
                      : status === 'offline' && <p>{t.noRounds}</p>}
                  </div>
                </section>
              )
            )}
          </main>
        </ObserverContext>
      </WalletScope>
    </CopyContext>
  )
}

function ChainStatus({ data, issue, httpStatus }: { data: Snapshot; issue?: SyncIssue; httpStatus?: number }) {
  const t = useCopy()
  const btc = data.bitcoin
  return (
    <>
      <span>
        <Icon name="layers" size={16} />
        CKB {data.network === 'Mainnet' ? 'Mainnet' : 'Testnet'} <b>#{formatInt(data.ckb.height)}</b>
      </span>
      <span>
        <Icon name="block" size={16} />
        Bitcoin · {data.network}
        {btc.height !== null && <b>#{formatInt(btc.height)}</b>}
      </span>
      {btc.status !== 'ready' && (
        <span className="status">{btc.status === 'stale' ? t.feed.btcStale : t.feed.btcMissing}</span>
      )}
      <small className="chain-sync">
        {issue && (
          <strong role="status">
            {t.feed.syncIssue[issue]}{issue === 'http' && httpStatus ? ' HTTP ' + httpStatus : ''}
            {' · '}{t.feed.autoRetry}
          </strong>
        )}
        <time
          dateTime={new Date(data.checkedAt * 1000).toISOString()}
          title={new Date(data.checkedAt * 1000).toUTCString()}
        >
          CKB {t.observed} · {time(data.checkedAt, t.zh)}
        </time>
      </small>
    </>
  )
}
