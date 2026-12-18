import { expect, it } from 'vitest'
import { paidFinish } from './finish.ts'
import { advance, raceState, skyAt, type Tips } from './gallop.ts'

const prize = { outcome: 'prize' as const, settlement: 's', fresh: 1000n, carry: 100n, remainingCarry: 0n, fee: 22n, stakes: [300n,700n], count: 3 }
const win = { state:'won' as const, choice:1, transaction:'s', paid:539n, stake:350n, outputIndex:0, outpoint:'a' }
const second = { ...win, outputIndex:1, outpoint:'b' }
const lost = { ...win, choice:0, outpoint:'c', outputIndex:null, paid:null, state:'lost' as const, stake:300n }
it('R-94: the paid outputs of this settlement identify the winner, not a recent hit or the largest bet', () => {
  expect(paidFinish(prize,[win,lost,second])).toEqual({winner:1, paid:1078n, tickets:2})
  expect(paidFinish({...prize, stakes:[700n,300n]},[{...win,choice:0}, {...lost,choice:1}, {...second,choice:0}])?.winner).toBe(0)
})
it('R-94: no winner on missing, repeated, conflicting, wrong-period or unbalanced evidence', () => {
  for (const patch of [{choice:0},{choice:2},{transaction:'old'},{paid:540n},{outputIndex:0},{outpoint:'a'},{stake:349n}])
    expect(paidFinish(prize,[win,lost,{...second,...patch}])).toBeUndefined()
  expect(paidFinish(prize,[win,lost])).toBeUndefined()
  for (const outcome of ['waiting','refund','carry','cancelled'] as const)
    expect(paidFinish({...prize,outcome},[win,lost,second])).toBeUndefined()
})
it('R-94: the winner stays ahead despite new blocks and replay boosts, including lane zero', () => {
  for (const winner of [0,1,2,3]){
    const race=raceState({})
    for(let n=0;n<800;n++){
      const tips:Tips={field:{rates:[0,0,0,1],hit:3},btc:100+Math.floor(n/120),finish:winner}
      advance(race,tips,1/30)
      expect(race.horses[winner].x).toBeGreaterThan(Math.max(...race.horses.filter((_,i)=>i!==winner).map(h=>h.x)))
    }
    expect(race.finishAge).toBeGreaterThan(20)
  }
})
it('R-96: a refunded field rests and never starts another race on a chain tick',()=>{
  const tips:Tips={finish:'pasture',field:{rates:[0,0],hit:null}}
  const r=raceState(tips)
  advance(r,tips,0)
  const positions=r.horses.map(h=>[h.x,h.stride])
  for(let n=0;n<600;n++)advance(r,{...tips,btc:n},1/30)
  expect(r.horses.map(h=>[h.x,h.stride])).toEqual(positions)
  expect(r.t).toBeGreaterThan(19)
})
it('R-94: sky follows local time across midnight without geolocation',()=>{
  expect(skyAt(13)).toBeGreaterThan(skyAt(6))
  expect(skyAt(6)).toBeGreaterThan(skyAt(1))
  expect(skyAt(0)).toBeCloseTo(skyAt(24))
})
