import type { useReplay } from '../lib/useReplay.ts'
import { useCopy } from '../copy/index.ts'
import type { Form } from '../lib/form.ts'
import { kit, silk } from '../lib/runners.ts'
import { formatInt, formatShare } from '../lib/format.ts'

export function BlockPlayback({form,replay}: {form:Form;replay: ReturnType<typeof useReplay>}) {
  const { zh } = useCopy()
  const {index,hold,strip,select} = replay
  const block = form.blocks[index]
  if (!block) return null
  const hit = form.hits[index]
  const last = form.blocks.length-1
  const headline = hit === null ? (zh ? '无马命中' : 'No match') :
    '#' + (hit+1) + ' ' + silk(hit,zh) + (zh ? ' 加速' : ' surges')
  return (
    <div className="block-playback" ref={strip}>
      <span className="play-height">{index === 0 ? (zh ? '最新块' : 'Latest') : (zh ? '回放' : 'Replay')} #{formatInt(block.height)}</span>
      <div className="block-sequence" role="group" aria-label={zh ? '回看 BTC 区块' : 'Replay BTC blocks'}>
        {form.blocks.map((_,j) => {
          const i = last-j, n = form.hits[i]
          const label = 'BTC #' + formatInt(form.blocks[i].height) + ' · ' +
            (n === null ? (zh ? '无命中' : 'No match') : silk(n,zh))
          return <button key={form.blocks[i].hash} aria-pressed={index===i} aria-label={label}
            title={label} style={kit(n)} onClick={()=>select(i,true)}>
            {n===null?'–':n+1}
          </button>
        })}
      </div>
      <span className="block-runner" style={kit(hit)}>
        <b>{headline}</b>
        {hit!==null && ' · ' + formatShare(form.paid[index][hit],block.total)}
      </span>
      {last>0 && <button className="follow-block" onClick={()=>select(0,!hold)}>
        {hold ? (zh ? '继续回放' : 'Resume') : (zh ? '查看最新' : 'Latest only')}
      </button>}
      <details>
        <summary>{zh ? '怎么看' : 'How to read'}</summary>
        <p>{zh ? '每格是一个 BTC 区块。按本场登记的脚本回看，收到该块 coinbase 总额至少 90% 的马获得短时加速。横线代表无命中。历史命中率略微影响配速，本场结果只看指定目标块和链上结算。' :
          'Each tile replays a BTC block against the registered scripts. A horse that received at least 90% of the coinbase gets a short boost. A dash means no match. Historical hit rate affects pace a little. Only the target block and on-chain settlement decide the result.'}</p>
        <small>BTC #{formatInt(block.height)} · Coinbase {block.total.toLocaleString('en-US')} sat</small>
        {form.paid[index].map((amount,i)=><p key={i} style={kit(i)}><b className="runner-key">#{i+1} {silk(i,zh)}</b> · {amount.toLocaleString('en-US')} sat · {formatShare(amount,block.total)}</p>)}
      </details>
    </div>
  )
}
