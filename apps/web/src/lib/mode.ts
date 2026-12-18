import type { Language } from '../copy/index.ts'
import type { PlayerSource } from '../data/index.ts'
import { restoreReplay } from './replay.ts'

// An old practice URL may contain a simulated event or player. Keep only
// the network and language, never a practice selection or ticket.
export function liveSearch(search: string) {
  const old = new URLSearchParams(search)
  if (!old.getAll('mode').includes('playground')) return search
  const network = old.get('network')
  const lang = old.get('lang')
  const live = new URLSearchParams({
    network: network === 'mainnet' || network === 'testnet' ? network : 'testnet3',
  })
  if (lang === 'en' || lang === 'zh-CN') live.set('lang', lang)
  return '?' + live
}

export async function loadSource(
  search: string,
  load = import.meta.env.DEV ? () => import('../data/sample/index.ts') : null,
  connect = () => import('../data/testnet.ts'),
): Promise<PlayerSource> {
  const modes = new URLSearchParams(search).getAll('mode')
  if (load && modes.length === 1 && modes[0] === 'playground') {
    const source = (await load()).createDemoSource()
    restoreReplay(search, source.demo.playback)
    return source
  }
  return (await connect()).connectNetwork(search)
}

// Keep safe return fields from bookmarked practice links, including older ones.
export function leavePlayground(search: string, lang: Language) {
  const from = new URLSearchParams(search)
  const params = new URLSearchParams({ lang })
  const network = from.get('network')
  if (network === 'mainnet' || network === 'testnet3') params.set('network', network)
  const view = from.get('fromView')
  const race = from.get('fromRace')
  if (view && ['trends', 'ranks', 'bets'].includes(view)) params.set('view', view)
  if (race && /^[1-9]\d*$/.test(race) && Number.isSafeInteger(Number(race))) params.set('race', race)
  return '?' + params
}
