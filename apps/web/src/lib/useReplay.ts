import { useEffect, useState, useRef } from 'react'
import type { Form } from './form.ts'

export function useReplay(form: Form, paused: boolean) {
  const [cursor, set] = useState({ tip: '', index: 0, hold: false })
  const tip = form.blocks[0]?.hash ?? ''
  const length = form.blocks.length
  const index = cursor.tip === tip && cursor.index < length ? cursor.index : 0
  const hold = cursor.tip === tip && cursor.hold
  const strip = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (length < 2 || paused || hold || !window.matchMedia) return
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
    const timer = window.setInterval(() => {
      if (document.hidden || motion.matches || !strip.current) return
      const box = strip.current.getBoundingClientRect()
      if (box.bottom < 0 || box.top > window.innerHeight) return
      set(last => ({ tip, index: ((last.tip === tip ? last.index : 0)+length-1)%length, hold:false }))
    }, 7200)
    return () => window.clearInterval(timer)
  }, [tip, length, paused, hold])
  return { index, hold, strip, select: (i:number, freeze:boolean) => set({tip,index:i,hold:freeze}) }
}
