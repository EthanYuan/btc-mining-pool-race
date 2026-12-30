import { describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { RaceWind } from './components/Motion.tsx'
import { paintRace, hoof, pulse, advance, raceState, blockSeed } from './lib/gallop.ts'

describe('6.3: the track illustrates chain activity and never predicts payouts', () => {
  it('plants each foot during stance, lifts it on recovery and loops without a jump', () => {
    for (const fore of [true, false]) {
      expect(hoof(0, fore)).toEqual(hoof(1, fore))
      expect(hoof(0.04, fore).x).toBeGreaterThan(hoof(0.14, fore).x)
      expect(hoof(0.04, fore).y).toBe(0)
      expect(hoof(0.14, fore).y).toBe(0)
      expect(hoof(0.5, fore).y).toBeLessThan(-15)
      for (let i = 0; i < 100; i++) {
        const a = hoof(i / 100, fore),
          b = hoof((i + 1) / 100, fore)
        expect(a.y).toBeLessThanOrEqual(0)
        expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(8)
      }
    }
  })
  it('only pulses for new heights, including simultaneous Bitcoin and CKB updates', () => {
    const before = { ckb: 10, btc: 20 }
    expect(pulse(before, before)).toBe(0)
    expect(pulse(before, { ckb: 9, btc: 19 })).toBe(0)
    expect(pulse(before, { ckb: 11, btc: 20 })).toBe(1)
    expect(pulse(before, { ckb: 11, btc: 21 })).toBe(2)
    expect(pulse({}, before)).toBe(0)
  })
  it('restores each camera and limb transform between frames', () => {
    let depth = 0
    const gradient = { addColorStop: () => {} }
    const pen = new Proxy(
      {
        save: () => {
          depth++
        },
        restore: () => {
          expect(--depth).toBeGreaterThanOrEqual(0)
        },
        createLinearGradient: () => gradient,
        createRadialGradient: () => gradient,
      },
      { get: (obj, k) => Reflect.get(obj, k) ?? (() => {}) },
    )
    vi.stubGlobal('Path2D', class {})
    try {
      for (const width of [375, 930]) {
        paintRace(pen as unknown as CanvasRenderingContext2D, width, 240, raceState({}))
        expect(depth).toBe(0)
      }
    } finally {
      vi.unstubAllGlobals()
    }
  })
  it('retains the underlying artwork until the canvas has actually painted', () => {
    const html = renderToStaticMarkup(<RaceWind ckb={33} btc={19} />)
    expect(html).toContain('<canvas')
    expect(html).toContain('data-ckb="33"')
    expect(html).toContain('data-btc="19"')
    expect(html).toContain('Pause')
    expect(html).not.toContain('data-painted')
  })

  it('turns the full Bitcoin block into a repeatable course and responds to a replacement at the same height', () => {
    const art = { hash: '0'.repeat(64), outputs: 2, total: 24720 }
    const tip = { btc: 12, art }
    expect(blockSeed(tip)).toEqual(blockSeed({ ...tip, ckb: 300 }))
    for (const change of [{ hash: '0'.repeat(63)+'1' },{ outputs: 3 },{ total: 24721 }])
      expect(blockSeed({ ...tip, art: { ...art, ...change } })).not.toBe(blockSeed(tip))
    const r = raceState(tip)
    advance(r,tip,0.03)
    const original = r.seed
    advance(r,{},0.03)
    expect(r.seed).toBe(original)
    advance(r,{ ...tip, art: { ...art, total: 24721 } },0.03)
    expect(r.seed).not.toBe(original)
    expect(r.surge).toBe(0)
    advance(r,{...tip,btc:13},0.03)
    expect(r.surge).toBeGreaterThan(0.9)
  })
  it('stages overtakes on a quiet chain, keeps the pack in view and preserves momentum on new blocks', () => {
    const a = raceState({ btc: 5416422 })
    const b = raceState({ btc: 5416422 })
    const leads = new Set<number>()
    const courses = new Set<number>()
    let peak = 0
    for(let k=0;k<3600;k++){
      const tip = { btc: k<3000 ? 5416422 : 5416423 }
      const before = a.horses.map(h=>h.x)
      advance(a,tip,1/30)
      advance(b,tip,1/30)
      const xx = a.horses.map(h=>h.x)
      leads.add(xx.indexOf(Math.max(...xx)))
      courses.add(a.scene)
      for(let i=0;i<3;i++) peak=Math.max(peak,Math.abs(xx[i]-before[i]))
      if(xx.some(x=>x<0.16 || x>0.85)) throw new Error('horse outside the frame')
    }
    expect(a).toEqual(b)
    expect(leads.size).toBe(3)
    expect(courses.size).toBeGreaterThan(3)
    expect(peak).toBeLessThan(0.018)
  })
})
