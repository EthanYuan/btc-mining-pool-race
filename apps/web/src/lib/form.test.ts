import { expect, it } from 'vitest'
import { formFor, readTrail } from './form.ts'
import { advance, raceState } from './gallop.ts'
const groups = [{ scripts: ['0x51','0x52'] }, { scripts: ['0x53'] }]
const block = (height: number, amounts: number[]) => ({
  height, hash: String(height).padStart(64,'0'), parent: String(height-1).padStart(64,'0'),
  outputs: amounts.map((sats,i) => ({sats:String(sats),script:['0x51','0x52','0x53','0x54'][i]})),
  total:String(amounts.reduce((a,b)=>a+b,0)),
})
it('6.4: accepts 144 consecutive blocks and rejects a gap or an oversized response', () => {
  const chain = Array.from({length:144}, (_,i)=>block(145-i,[10]))
  expect(readTrail(chain[0],chain)).toHaveLength(144)
  expect(readTrail(chain[0],chain.filter((_,i)=>i!==100))).toHaveLength(1)
  expect(readTrail(chain[0],[...chain,block(1,[10])])).toHaveLength(1)
})
it('R-94: combines scripts per horse with a 90% threshold over ALL outputs and counts misses', () => {
  const chain=[block(5,[80,10,0,10]),block(4,[80,9,0,11]),block(3,[0,0,0,0]),block(2,[0,0,11,1])]
  const form=formFor(groups, readTrail(chain[0],chain))
  expect(form.hits).toEqual([0,null,null,1])
  expect(form.counts).toEqual([1,1])
  expect(form.paid[0]).toEqual([90n,0n])
  expect(formFor([{scripts:['0x54']}],readTrail(chain[0],chain)).hits).toEqual([null,null,null,null])
})
it('R-94: discards detached or malformed history without losing a usable live block', () => {
  const head=block(2,[1]), tail=block(1,[2])
  expect(readTrail(head,[head,tail])).toHaveLength(2)
  for(const broken of [[tail], [head,head],[head,{...tail,total:'5'}],[head,{...tail,hash:'a'.repeat(64)}],{}]){
    expect(readTrail(head,broken)).toHaveLength(1)
  }
  expect(readTrail({...head,total:'-7'},[])).toEqual([])
  expect(readTrail(null,[head])).toEqual([])
})
it('R-94: drives two or four actual runners and gives a trailing horse a chance to pass', () => {
  for(const n of [2,4]){
    const rates=Array.from({length:n},(_,i)=>i===0?1:0)
    const tips={btc:42,field:{rates,hit:null as number|null}}
    const race=raceState(tips)
    const leaders=new Set<number>()
    expect(race.horses).toHaveLength(n)
    for(let t=0;t<3600;t++) {
      advance(race,tips,1/30)
      const positions=race.horses.map(h=>h.x)
      expect(positions.every(x=>x>0&&x<1)).toBe(true)
      leaders.add(positions.indexOf(Math.max(...positions)))
    }
    expect(leaders.size).toBe(n)
    const a=raceState(tips),b=raceState(tips)
    for(let i=0;i<90;i++){
      advance(a,{...tips,field:{rates,hit:0}},1/30)
      advance(b,tips,1/30)
    }
    expect(a.horses[0].x).toBeGreaterThan(b.horses[0].x)
  }
})
