import { entryFits } from './wallet.ts'
import { describe, it, expect } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { SubmittedBets } from './components/SubmittedBets.tsx'

describe('R-94: the current round owns its receipts and BTC entry window', () => {
  const txid = '0x' + 'a'.repeat(64)
  const hashes = [txid]
  it('does not accept a height past the last usable commitment slot', () => {
    expect(entryFits(100, 75, 6, 1000, 2200)).toBe(true)
    expect(entryFits(100, 91, 6, 1000, 2200)).toBe(true)
    expect(entryFits(100, 92, 6, 1000, 2200)).toBe(false)
    expect(entryFits(100, null, 6, 1000, 2200)).toBe(false)
    expect(entryFits(100, 91, undefined, 1000, 2200)).toBe(false)
  })
  it('only reports an exact output-zero roster entry on the current snapshot', () => {
    const render = (roster?: string[], closed = false) =>
      renderToStaticMarkup(<SubmittedBets {...{ hashes, roster, closed }} />)
    expect(render()).toContain('Submitted')
    expect(render([txid + ':1'])).not.toContain('In roster')
    expect(render([txid + ':0'])).toContain('In roster')
    expect(render([txid + ':0'])).toContain('/transaction/' + txid)
    expect(render([], true)).toContain('Outside roster')
    expect(render(undefined, true)).not.toContain('Outside roster')
    expect(renderToStaticMarkup(<SubmittedBets hashes={[]} closed={false} />)).toBe('')
  })
})
