import type { Language } from '../copy/index.ts'
import type { PlayerSource } from '../data/index.ts'
import { restoreReplay } from './replay.ts'

export async function loadSource(
  search: string,
  load = () => import('../data/sample/index.ts'),
  connect = () => import('../data/testnet.ts'),
): Promise<PlayerSource> {
  const modes = new URLSearchParams(search).getAll('mode')
  if (modes.length !== 1 || modes[0] !== 'playground') {
    const mod = await connect()
    return mod.connectNetwork ? mod.connectNetwork(search) : mod.testnet
  }
  const source = (await load()).createDemoSource()
  restoreReplay(search, source.demo.playback)
  return source
}

// Only copy navigation state across modes. Never pass through a redirect URL,
// wallet identity, live action, or the simulated round selected in Playground.
export function enterPlayground(lang: Language, view = 'arena', race?: number) {
  const params = new URLSearchParams({ mode: 'playground', lang })
  if (['trends', 'ranks', 'bets'].includes(view)) params.set('fromView', view)
  if (race !== undefined && Number.isSafeInteger(race) && race > 0) params.set('fromRace', String(race))
  return '?' + params
}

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
