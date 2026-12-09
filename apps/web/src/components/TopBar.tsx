import { useCopy, type Language } from '../copy/index.ts'
import { usePlayer } from '../data/index.ts'
import { enterPlayground, leavePlayground } from '../lib/mode.ts'
import { Horse, Icon } from './ui.tsx'

interface Props {
  tab: 'arena' | 'trends' | 'ranks' | 'bets'
  go: (tab: Props['tab']) => void
  setLanguage: (language: Language) => void
  settings: () => void
  help: () => void
  count: number
  event: number
  replay: boolean
  toggleReplay: () => void
}
const nav = [
  ['arena', 'flag'],
  ['trends', 'trend'],
  ['ranks', 'trophy'],
  ['bets', 'ticket'],
] as const
export function TopBar({ tab, go, setLanguage, settings, help, count, event, replay, toggleReplay }: Props) {
  const { demo } = usePlayer()
  const t = useCopy()
  const lang = t.zh ? 'zh-CN' : 'en'
  const settingsLabel = demo ? t.settings : t.display
  return (
    <header>
      <div className="wrap mast">
        <button className="brand" aria-label={t.app.documentTitle} onClick={() => go('arena')}>
          <Horse size={40} />
          <span>
            BLOCK<em>RACE</em>
          </span>
        </button>
        <nav>
          {nav.map(([key, icon]) => (
            <button
              key={key}
              className={tab === key ? 'active' : ''}
              aria-current={tab === key ? 'page' : undefined}
              onClick={() => go(key)}
            >
              <Icon name={icon} size={17} />
              {t[key]}
              {key === 'bets' && count > 0 && <i>{count}</i>}
            </button>
          ))}
        </nav>
        <div className="tools">
          {demo ? (
            <button
              data-replay-trigger
              className="sample"
              aria-pressed={replay}
              title={replay ? t.exit : t.playback}
              onClick={toggleReplay}
            >
              <Icon name={replay ? 'return' : 'play'} size={13} />
              {replay ? t.back : t.replayCta}
            </button>
          ) : (
            <a className="sample switch-link" href={enterPlayground(lang, tab, event)}>
              <Icon name="play" size={13} />
              {t.playground}
            </a>
          )}
          <button className="square" aria-label={t.help} title={t.help} onClick={help}>
            <Icon name="help" />
          </button>
          <button className="lang" onClick={() => setLanguage(t.zh ? 'en' : 'zh-CN')} aria-label={t.language}>
            <Icon name="globe" size={16} />
            {t.zh ? 'EN' : '中文'}
          </button>
          <button className="square" onClick={settings} title={settingsLabel} aria-label={settingsLabel}>
            <Icon name="settings" />
          </button>
        </div>
      </div>
      {demo && (
        <div className="practice-strip">
          <div className="wrap flex spaced">
            <span>
              <Icon name="play" size={12} />
              <b>{t.playground}</b> · {t.virtual}
            </span>
            <a className="switch-link" href={leavePlayground(globalThis.location?.search ?? '', lang)}>
              {t.leave}
              <Icon name="return" size={14} />
            </a>
          </div>
        </div>
      )}
    </header>
  )
}
