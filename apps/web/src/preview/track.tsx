import { createRoot } from 'react-dom/client'
import { useState } from 'react'
import { CopyContext, copies } from '../copy/index.ts'
import { RaceWind } from '../components/Motion.tsx'
import { kit, silk, subject, type View } from '../lib/runners.ts'
import { formFor } from '../lib/form.ts'
import '../styles.css'
import '../motion.css'
import '../live.css'
import './track.css'

// Local visual fixtures use the live renderer and payment classifier, without a feed or signer.
const params = new URLSearchParams(location.search)
const lang = params.get('lang') === 'en' ? 'en' : 'zh-CN'
const zh = lang === 'zh-CN'
const sizes = [2,4,5,6,8,12,16,24,32]

function Fixture({n}:{n:number}) {
  const [block,setBlock]=useState(0)
  const [view,follow]=useState<View>('auto')
  const [mine,mark]=useState<number[]>([])
  const [outcome,finish]=useState<'live'|'paid'|'rest'>('live')
  const [paused,pause]=useState(false)
  const groups=Array.from({length:n},(_,i)=>({scripts:['script-'+i]}))
  const blocks=Array.from({length:12},(_,j)=>{
    const height=1200+block-j
    const i=((height*7+3)%n)
    return {height,hash:height.toString(16).padStart(64,'0'),parent:undefined,total:100n,
      outputs:[{script:groups[i].scripts[0],amount:height%5===3?80n:96n},{script:'unlisted',amount:height%5===3?20n:4n}]}
  })
  const form=formFor(groups,blocks)
  const field={rates:form.rates,hit:form.hits[0],view,mine}
  const target=subject(field)
  const winner=target??field.hit??n-1
  const selected=target??winner
  const live=outcome==='live'
  const result=live?undefined:outcome==='rest'?'pasture':winner
  const label=(i:number)=>'#'+(i+1)+' '+silk(i,zh)
  const focus=outcome==='paid'?label(winner):outcome==='rest'?(zh?'草场':'Pasture'):
    target===null?(zh?'全景':'Wide'):label(target)
  const tag=live?(zh?'竞速中':'Racing'):outcome==='paid'?(zh?'已分奖':'Paid'):(zh?'已退款':'Refunded')
  const back=()=>{finish('live');if(outcome!=='live')pause(false)}
  return <>
    <section className="hero">
      <RaceWind key={outcome} field={field} finish={result} follow={follow} onPause={pause}
        resultLabel={live?undefined:tag+' · '+focus}
        btc={live?blocks[0].height:undefined}
        art={live?{hash:blocks[0].hash,outputs:2,total:100}:undefined}/>
      <div className="speed"/>
      <div className="hero-content">
        <div className="lab-eyebrow">{tag}　/　{n}{zh?' 匹':' horses'}</div>
        <h1>{focus}</h1>
        <div>{zh?'模拟区块':'Simulated block'} #{blocks[0].height} · {field.hit===null?(zh?'无命中':'No match'):label(field.hit)+(zh?' 命中':' hit')}</div>
        <div>{zh?'我的马':'Mine'}　{mine.length?mine.map(i=>'#'+(i+1)).join(' · '):'—'}</div>
      </div>
    </section>
    <div className="lab-actions">
      <button disabled={paused&&live} aria-pressed={live&&view==='auto'} onClick={()=>{back();follow('auto')}}>{zh?'自动运镜':'Auto'}</button>
      <button aria-pressed={live&&view==='wide'} onClick={()=>{back();follow('wide')}}>{zh?'全景':'Wide'}</button>
      <button disabled={paused&&live} onClick={()=>{back();mark(mine.includes(selected)?mine.filter(i=>i!==selected):[selected,...mine]);follow('auto')}}>
        {(mine.includes(selected)?(zh?'取消标记 ':'Unmark '):(zh?'标为我的马 ':'Mark mine '))+'#'+(selected+1)}
      </button>
      <button disabled={paused} onClick={()=>{back();setBlock(block+1)}}>{zh?'模拟出块':'Next block'}</button>
      <button aria-pressed={outcome==='paid'} onClick={()=>{pause(false);finish('paid')}}>{zh?'模拟分奖':'Payout'}</button>
      <button aria-pressed={outcome==='rest'} onClick={()=>{pause(false);finish('rest')}}>{zh?'模拟退款':'Refund'}</button>
    </div>
    <p>{zh?'点马名切换跟拍。标为我的马后，自动镜头优先跟拍它。模拟分奖让当前跟拍的马夺冠。':
      'Select a horse to follow it. Mark it as yours for auto tracking. A simulated payout crowns the tracked horse.'}</p>
    <div className="lab-field">
      {field.rates.map((_,i)=><button key={i} style={kit(i)} aria-pressed={live&&view===i} disabled={paused}
        onClick={()=>{back();follow(i)}}>
        <b className="silk">{i+1}</b>{silk(i,zh)}{mine.includes(i)&&<i>★</i>}
      </button>)}
    </div>
  </>
}

export function Preview() {
  const count=Number(params.get('size'))
  const [n,setSize]=useState(sizes.includes(count)?count:16)
  return <CopyContext value={copies[lang]}>
    <main className="live-player wrap track-lab">
      <div className="lab-brand"><b>BLOCK<span>RACE</span></b><span>{zh?'本地赛道预览 · 模拟数据 · 不连接钱包':'Local track preview · fixtures · no wallet'}</span></div>
      <div className="lab-actions">{sizes.map(size=><button key={size} aria-pressed={n===size} onClick={()=>setSize(size)}>{size}{zh?' 匹':''}</button>)}</div>
      <Fixture key={n} n={n}/>
    </main>
  </CopyContext>
}

if(import.meta.env.DEV) createRoot(document.getElementById('root')!).render(<Preview/>)
