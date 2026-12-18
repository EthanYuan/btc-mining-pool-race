import { useCopy } from '../copy/index.ts'
import { short } from '../lib/market.ts'

type Receipts = { hashes: string[]; roster?: string[]; closed: boolean }
export function SubmittedBets({ hashes, roster, closed }: Receipts) {
  const { zh } = useCopy()
  if (!hashes.length) return null
  return (
    <section className="panel feed-panel sent-bets" role="status">
      <h2>{zh ? '本页提交的下注' : 'Bets sent from this page'}</h2>
      {hashes.map((hash) => {
        const included = roster?.includes(hash + ':0')
        const status = included
          ? zh
            ? '已入名单'
            : 'In roster'
          : closed && roster
            ? zh
              ? '未入名单，请查注单'
              : 'Outside roster · check bet history'
            : zh
              ? '已提交，等待名单核实'
              : 'Submitted · checking roster'
        return (
          <div key={hash} className="feed-pair">
            <span>{status}</span>
            <a
              href={'https://pudge.explorer.nervos.org/transaction/' + hash}
              target="_blank"
              rel="noopener noreferrer"
              title={hash}
            >
              {short(hash, 8)} ↗
            </a>
          </div>
        )
      })}
    </section>
  )
}
