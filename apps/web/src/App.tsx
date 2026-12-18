import { LivePlayer } from './components/LivePlayer.tsx'
import { PlayerContext, type PlayerSource } from './data/index.ts'

export default function App({ source }: { source: PlayerSource }) {
  if (source.kind === 'testnet') return <LivePlayer source={source} />
  const { Playground } = source.demo
  return (
    <PlayerContext value={{ ...source.getSnapshot(), demo: source.demo }}>
      <Playground />
    </PlayerContext>
  )
}
