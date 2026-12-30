import { expect, it } from 'vitest'
import { assertTicketWindow } from './wallet.ts'

const check=(time:number, tip:number)=>assertTicketWindow({deadline:1000,seal:2200,lead:6,target:420},time,tip)
it('R-92: a signature returned during the final minute cannot broadcast the bet',()=>{
  expect(()=>check(939,410)).not.toThrow()
  for (const now of [940,999,1000,1200]) expect(()=>check(now,410)).toThrow()
})
it('R-92: a new BTC tip can expire an entry while a wallet is open',()=>{
  expect(()=>check(939,411)).toThrow()
  expect(()=>check(938,Number.NaN)).toThrow()
})
