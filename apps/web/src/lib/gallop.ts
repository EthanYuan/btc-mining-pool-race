import { silks, silk, subject, followed, type Field } from './runners.ts'

// Distances are in track coordinates. Positive x is down the track, y=0 is the ground.
type Point = { x: number; y: number }
// This seed drives the illustration only. No wager, roster or settlement data enters it.
export type BlockArt = { hash: string; outputs: number; total: number }
export type Tips = { finish?: number | "pasture"; hour?: number; scenery?: number; ckb?: number; btc?: number | null; art?: BlockArt; field?: Field }
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const clamp = (x: number) => min(1, max(0, x))
function noise(n: number) {
  n = Math.imul(n ^ (n >>> 16), 0x7feb352d)
  n = Math.imul(n ^ (n >>> 15), 0x846ca68b)
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296
}
export function blockSeed({ btc, art }: Tips) {
  let n = (btc ?? 7813) ^ 0x811c9dc5
  if (art) for (const ch of art.hash + '/' + art.outputs + '/' + art.total)
    n = Math.imul(n ^ ch.charCodeAt(0), 16777619)
  return n >>> 0
}
function horse(lane: number, count: number) {
  return { sx: (lane+0.5)/count, depth: depthAt(lane,count), focus: 0, follow: 0,
    x: 0.24 + lane * 0.47 / max(1,count-1), v: 0, stride: lane * 0.33, effort: 0, reach: 1 }
}
export function raceState(tips: Tips) {
  const seed = blockSeed(tips)
  return {
    seed, tips, finishAge:0, previous: seed, age: 6, t: 0, distance: 0, speed: 1, surge: 0, spark: 0,
    camera: 0.5, close: 0, scene: 0, elapsed: 0, duration: 5 + 4 * noise(seed), zoom: 1,
    horses: Array.from({length: tips.field?.rates.length || 3},(_,i) => horse(i,tips.field?.rates.length || 3)),
  }
}
type Race = ReturnType<typeof raceState>

// Each leg of the pursuit has a new pace setter, gaps and camera distance. The horses
// keep their momentum, contact phase and lane through cuts in the input stream.
export function advance(r: Race, tips: Tips, dt: number) {
  const count = tips.field?.rates.length || 3
  if (r.horses.length !== count)
    r.horses = Array.from({length:count},(_,i) => horse(i,count))
  const event = pulse(r.tips, tips)
  if (event === 2) r.surge = 1
  if (event === 1) r.spark = 1
  if (tips.btc != null && (tips.btc !== r.tips.btc || tips.art !== r.tips.art)) {
    const seed = blockSeed(tips)
    if (r.seed !== seed) {
      r.previous = r.seed
      r.seed = seed
      r.age = 0
      r.elapsed = 0
      r.scene = 0
      r.duration = 5 + 4 * noise(seed)
    }
  }
  r.finishAge = tips.finish === r.tips.finish ? r.finishAge + dt : 0
  if (tips.ckb != null || tips.btc != null || tips.field || tips.finish!==undefined || r.tips.finish!==undefined || tips.hour!==undefined)
    r.tips = { finish:tips.finish, hour:tips.hour, scenery:tips.scenery, field: tips.field, ckb: tips.ckb ?? r.tips.ckb, btc: tips.btc ?? r.tips.btc, art: tips.btc == null ? r.tips.art : tips.art }
  r.age += dt
  r.t += dt
  const finish=tips.finish
  if(finish !== undefined){
    r.surge=0
    r.spark=0
    const resting=finish==='pasture'
    const progress=1-Math.exp(-r.finishAge*1.9)
    r.zoom=resting?0.98:0.94
    r.distance+=resting?0:dt*(1.16-0.41*progress)
    for(let i=0;i<count;i++){
      const h=r.horses[i]
      h.v=0
      h.x=resting ? 0.24+0.49*((i%2)*Math.ceil(count/2)+Math.floor(i/2))/max(1,count-1) :
        i===finish ? 0.606+0.126*progress+0.012*sin(r.t*1.7) :
        0.483-0.228*((i-finish+count-1)%count)/max(1,count-2)+0.017*sin(r.t+i*2.7)
      if(!resting){
        h.effort=i===finish?0.92:0.45
        h.stride+=dt*(1.68-progress*0.54+sin(i+0.8*r.t)*0.047)
      }
    }
    compose(r,dt)
    return
  }
  r.surge = max(0, r.surge - dt / 4.5)
  r.spark = max(0, r.spark - dt / 1.5)
  r.elapsed += dt
  if (r.elapsed >= r.duration) {
    r.scene++
    r.elapsed -= r.duration
    r.duration = 4.8 + 5.4 * noise(r.seed + r.scene * 67)
  }
  const key = r.seed + r.scene * 313
  const heat = r.seed + Math.floor(r.scene / count) * 177
  const leader = (Math.floor(noise(heat) * count) + (r.scene % count) * (noise(heat + 7) > 0.5 ? 1 : count-1)) % count
  const direction = noise(key + 17) > 0.5 ? 1 : -1
  const close = noise(key + 10)
  const pace = 0.81 + 0.35 * noise(key + 20) + 0.23 * r.surge + 0.07 * r.spark
  r.speed = lerp(r.speed, pace, 1 - Math.exp(-1.9 * dt))
  r.distance += dt * r.speed
  r.zoom = lerp(r.zoom, 0.84 + 0.23 * close + 0.055 * sin(r.t * 0.31), 1 - Math.exp(-0.8 * dt))
  for (let i = 0; i < count; i++) {
    const h = r.horses[i]
    const rank = (count + direction * (i - leader)) % count
    const gap = rank === 0 ? 0 : count === 3 && !tips.field ?
      (rank === 1 ? 0.08 + 0.15 * (1 - close) : 0.31 + 0.14 * noise(key + 2)) :
      (0.34 + 0.095 * (1 - close)) * rank / max(1,count-1)
    // Long-term form shifts the baseline a little. The payment in the displayed
    // block gives a short chase independent of the rotating leader.
    const form = tips.field
    const lift = (form?.rates[i] ?? 0) * 0.047 + (form?.hit === i ? 0.135 : 0)
    const target = min(0.815,0.712 - gap + 0.027 * sin(r.t * (0.69 + i * 0.09) + i * 3) +
      0.011 * sin(r.t * 1.82 + i) + (i === leader ? 0.032 * r.surge : 0) + lift)
    const accel = (target - h.x) * (1.4 + noise(key + 28 + i)) - 2.58 * h.v
    h.v += dt * accel
    h.x += dt * h.v
    h.effort = lerp(h.effort, clamp(0.3 + h.v * 3.4 + r.surge * 0.22 + (rank === 0 ? 0.15 : 0)), min(1, 3 * dt))
    h.reach = 0.91 + 0.18 * h.effort
    h.stride += dt * (1.49 * r.speed + 1.93 * h.v + 0.04 * sin(i * 2 + r.t * 0.5)) / h.reach
  }
  compose(r,dt)
}

// Keep the race simulation in track space. A second, damped projection lets runners
// pass each other in depth without snapping to a different lane or changing pace.
function depthAt(i:number, count:number) {
  if (count<2) return 0.5
  const rows = count <= 6 ? count : Math.ceil(Math.sqrt(count * 1.12))
  // Stagger adjacent numbers between the back and front of the field.
  const slot=i%rows, half=Math.ceil(rows/2)
  return (slot<half ? 2*slot : 2*(slot-half)+1)/(rows-1)
}

// A still frame uses the same lens and markings, with no time step or easing.
export function stillRace(r: Race, tips: Tips) {
  advance(r,{hour:r.tips.hour,scenery:r.tips.scenery,...tips},0)
  frameCamera(r,1,1)
}

function frameCamera(r: Race, lens:number, blend:number) {
  const { field, finish } = r.tips
  const pin = subject(field,finish)
  const wide = field?.view === 'wide' || finish === 'pasture'
  const tx = pin === null ? (wide ? 0.5 : 0.5 + 0.15*sin(r.t*0.29)) : r.horses[pin].sx
  r.camera = lerp(r.camera,tx,lens)
  r.close = lerp(r.close,typeof finish === 'number' ? 1 : wide ? 0 : pin === null ? 0.32 : 0.94,lens)
  const target = followed(field,finish)
  for(const [i,h] of r.horses.entries()) {
    h.focus = lerp(h.focus,Number(pin===i),blend)
    h.follow = lerp(h.follow,Number(target===i),1-(1-blend)**3)
  }
}

function compose(r: Race, dt:number) {
  const horses = r.horses, count = horses.length
  const { finish } = r.tips
  const winner = typeof finish === 'number' ? finish : null
  const blend = 1 - Math.exp(-dt * 1.68)
  frameCamera(r,1-Math.exp(-dt*1.8),blend)
  const lead = horses.reduce((best,h)=>max(best,h.x),0)
  for (let i=0;i<count;i++) {
    const h = horses[i]
    if(finish !== undefined) {
      const rank = winner === null ? i : (i-winner+count-1)%count
      h.depth = i === winner ? 0.85 : depthAt(rank,count)
      h.sx = winner === null ? (rank+0.5)/count : i === winner ? 1 :
        0.67 * (rank+0.5) / (count-1) + 0.018*sin(r.t+i)
    } else {
      // Ease outward for a pass. Leave the leading runner room to break clear
      // instead of pinning it behind the previous row of projected saddles.
      const passing = count > 6 ? clamp(h.v*6) : 0
      const head = Math.exp((h.x-lead)*42)
      const lane = depthAt(i,count)
      const sway = count > 6 ? sin(i*3.7 + r.t*0.59)*0.115 : 0
      const dest = count > 6 ? clamp((h.x-0.251)/0.53)*0.63 + head*0.37 : clamp((h.x-0.226)/0.57)
      h.sx = lerp(h.sx,dest,blend)
      h.depth = lerp(h.depth,clamp(lerp(lane,1,passing)+sway),1-Math.exp(-dt*1.45))
    }
  }
  if(count<=4) return
  // Separate projected saddle centres on a shallow ellipse. Reuse the previous
  // positions so crossing neighbours slide around one another, also on mobile.
  const gapX = min(0.3,0.67/Math.sqrt(count))
  const gapZ = min(0.43,1.23/Math.sqrt(count))
  for(let pass=0;pass<8;pass++) for(let i=0;i<count;i++){
    const a=horses[i]
    for(let j=i+1;j<count;j++) {
      const b=horses[j]
      const dx=(a.sx-b.sx)/gapX, dz=(a.depth-b.depth)/gapZ
      const distance=dx*dx+dz*dz
      if(distance>=1) continue
      const push=0.5*(1/Math.sqrt(max(1e-8,distance))-1)
      const x=distance ? dx*push*gapX : gapX/2
      const z=dz*push*gapZ
      const bias=finish===undefined && count>6 ? Math.tanh(8*(b.x-a.x))*0.13 : 0
      a.sx=clamp(a.sx+x*(1+bias))
      b.sx=clamp(b.sx-x*(1-bias))
      a.depth=clamp(a.depth+z*(1+bias))
      b.depth=clamp(b.depth-z*(1-bias))
    }
  }
}

// Ground contact for the distant fence in the same 244-unit plane as the hooves.
export function railBase(count:number) {
  return count>6 ? 79 : 100
}

// A banked side view: the near rail moves farther than the skyline. The lens
// magnifies the tracked runner while reserving space for both ends of the field.
export function projectField(r:Race,w:number) {
  const n = r.horses.length
  const packed = n>6
  const span = min(w,1160)
  const size = min(1,span/(packed?470:620))*min(1,1.49/Math.sqrt(n))
  const tracking = r.horses.reduce((v,h)=>v+h.follow,0)
  const pan = (0.5-r.camera)*(0.105+0.22*tracking)*r.close
  const resting = r.tips.finish==='pasture'
  return r.horses.map((h,i) => {
    const z = h.depth
    const normal = size*(0.80 + z*0.25)*(0.89 + 0.12*r.zoom + 0.21*h.focus)
    // Enlarge the subject around its saddle. Preserve the order in track space.
    const k = lerp(normal,max(normal,min(1,span/380)*(packed ? 0.57+z*0.07 : 0.94)),h.follow)
    const spread = (packed?0.76:0.53) + 0.042*r.close
    const track = 0.5 + (h.sx-0.5)*spread*(0.95+0.05*z)
    // Pan further in the middle, tapering off before the frame edges.
    const u = track + pan*(0.78+0.22*z)*lerp(1,4*track*(1-track),tracking)
    const guard = 127*k+3
    const x = w-span+max(guard,min(span-guard,span*u))
    const centre = (packed ? 87+z*98 : 86+z*71) + (resting?0:1.3*sin(r.t*0.46+i))
    // Ease the farthest saddle down enough to clear the name and camera controls.
    const saddle = lerp(centre,max(centre,103),h.follow)
    const y = min(226,max(railBase(n)+15,saddle+78*k))
    return {i,x,y,k,z}
  }).sort((a,b)=>a.z-b.z)
}

type Paint = string | CanvasGradient
type Pen = CanvasRenderingContext2D
const { sin, cos, PI, min, max } = Math
const turn = 2 * PI
const wrap = (t: number, length = 1) => t - length * Math.floor(t / length)
export function pulse(before: Tips, after: Tips) {
  if (before.btc != null && after.btc != null && after.btc > before.btc) return 2
  if (before.ckb != null && after.ckb != null && after.ckb > before.ckb) return 1
  return 0
}

// A transverse gallop. The toe travels back with the ground, then folds, swings and extends.
// Each sample is a tenth of one stride. Interpolate across the end just like any other joint.
const front = [
  [32, 0],
  [0, 0],
  [-32, 0],
  [-49, -14],
  [-35, -35],
  [-9, -44],
  [32, -39],
  [60, -31],
  [73, -18],
  [62, -5],
]
const back = [
  [34, 0],
  [2, 0],
  [-30, 0],
  [-60, -10],
  [-74, -26],
  [-58, -31],
  [-29, -29],
  [9, -23],
  [37, -16],
  [51, -7],
]
export function hoof(t: number, fore: boolean): Point {
  const poses = fore ? front : back
  const pos = wrap(wrap(t) * poses.length, poses.length),
    i = Math.floor(pos),
    u = pos - i
  function axis(j: number) {
    const get = (k: number) => poses[wrap(i + k, poses.length)][j]
    const a = get(0),
      b = get(1)
    const m = (b - get(-1)) / 2,
      n = (get(2) - a) / 2
    return a + u * (m + u * (3 * (b - a) - 2 * m - n + u * (m + n - 2 * (b - a))))
  }
  return { x: axis(0), y: min(0, axis(1)) }
}
const paths = new Map<string, Path2D>()
function shape(c: Pen, d: string, paint: Paint, edge?: string, width = 1) {
  let path = paths.get(d)
  if (!path) {
    path = new Path2D(d)
    paths.set(d, path)
  }
  c.fillStyle = paint
  c.fill(path)
  if (edge) {
    c.lineWidth = width
    c.strokeStyle = edge
    c.stroke(path)
  }
}
function gradient(c: Pen, x: number, y: number, dx: number, dy: number, ...colors: string[]) {
  const g = c.createLinearGradient(x, y, dx, dy)
  colors.forEach((color, i) => g.addColorStop(i / (colors.length - 1), color))
  return g
}
function ellipse(c: Pen, p: Point, w: number, h: number, paint: Paint) {
  c.fillStyle = paint
  c.beginPath()
  c.ellipse(p.x, p.y, w, h, 0, 0, turn)
  c.fill()
}
function line(c: Pen, x: number, y: number, u: number, v: number, paint: Paint, width = 1) {
  c.strokeStyle = paint
  c.lineWidth = width
  c.beginPath()
  c.moveTo(x, y)
  c.lineTo(u, v)
  c.stroke()
}

// Taper each segment along its local axis. The joints use a fixed bend direction:
// the front knee folds forward, the rear hock folds back, the stifle points forward.
function segment(c: Pen, a: Point, b: Point, w: number, h: number, base: Paint, rim: string) {
  const d = Math.hypot(b.x - a.x, b.y - a.y)
  c.save()
  c.translate(a.x, a.y)
  c.rotate(Math.atan2(b.y - a.y, b.x - a.x))
  c.beginPath()
  c.moveTo(0, -w)
  c.quadraticCurveTo(0.54 * d, -0.72 * w - 0.45 * h, d, -h)
  c.arc(d, 0, h, -PI / 2, PI / 2)
  c.bezierCurveTo(0.56 * d, h, 0.44 * d, 1.16 * w, 0, w)
  c.arc(0, 0, w, PI / 2, 1.5 * PI)
  c.fillStyle = base
  c.fill()
  c.lineWidth = 0.85
  c.strokeStyle = rim
  c.stroke()
  c.beginPath()
  c.moveTo(-1, -w * 0.8)
  c.quadraticCurveTo(0.45 * d, -w * 0.9, d - 1, -h * 0.7)
  c.quadraticCurveTo(d * 0.4, -w * 0.25, -1, -w * 0.8)
  c.fillStyle = rim
  c.fill()
  c.restore()
}
function leg(c: Pen, root: Point, phase: number, fore: boolean, near: boolean, color: string, mid: string, reach: number, resting=false) {
  const shoe = resting ? {x: (near?10:-9)+(fore?1:-5),y:0} : hoof(phase, fore)
  shoe.x = shoe.x * reach + (fore ? 39 : -43)
  const swing = max(0, -shoe.y / 42)
  const ankle = { x: shoe.x - 3 + 9 * swing, y: shoe.y - 9 }
  const bend = fore ? 1 : -1
  const a = { x: root.x + (fore ? -10 : 15) + (ankle.x - root.x) * 0.21, y: root.y + (fore ? 19 : 23) }
  const dx = ankle.x - a.x,
    dy = ankle.y - a.y,
    d = max(1, Math.hypot(dx, dy))
  const lift = resting ? (fore ? 2 : 8) : Math.sqrt(max(0, 31 * 31 - (d * d) / 4))
  const b = { x: a.x + dx * 0.5 + (dy / d) * lift * bend, y: a.y + dy * 0.5 - (dx / d) * lift * bend }
  const edge = color + (near ? 'a6' : '53')
  const base = near ? gradient(c, root.x, root.y, ankle.x, ankle.y, mid, '#101925', '#040a12') : '#0b1621'
  segment(c, root, a, fore ? 12 : 16, fore ? 7 : 10, base, edge)
  segment(c, a, b, fore ? 7 : 8, 4, base, edge)
  segment(c, b, ankle, 3.05, 2.65, base, edge)
  segment(c, ankle, { x: shoe.x, y: shoe.y - 4 }, 3, 2.5, base, edge)
  c.save()
  c.translate(shoe.x, shoe.y)
  c.rotate(swing * 0.88)
  shape(c, 'M-4 0 L-3 -6 Q0 -7 3 -6 L7 -1 L6 0 Z', '#111923', edge)
  line(c, -3, 0, 6, 0, near ? color : edge, 1.3)
  c.restore()
}
function hair(c: Pen, x: number, y: number, t: number, color: string, tail: boolean, distant: boolean) {
  const count = distant ? 5 : tail ? 12 : 18
  for (let i = 0; i < count; i++) {
    const v = i / count,
      f = t * 8 - v * 2.6
    const sx = x - (tail ? 2 : 38) * v,
      sy = y + v * (tail ? 10 : 33)
    const len = (tail ? 109 : 89) * (1 - 0.27 * sin(i * 4.8) ** 2) + 9 * sin(f * 0.4)
    const end = sy + (tail ? 15 : 0) + 14 * sin(f + 1) + 6 * cos(3.5 * i + t)
    c.beginPath()
    c.moveTo(sx, sy)
    c.bezierCurveTo(sx - 24, sy - 13 + 7 * sin(f), sx - len * 0.67, end + 17 * cos(f), sx - len, end)
    c.bezierCurveTo(sx - len * 0.62, end + 12 * cos(f), sx - 20, sy - 3 + 5 * sin(f), sx + 3, sy + 5)
    c.fillStyle = i % 4 === 0 ? color + 'cc' : i % 2 ? '#09161be3' : color + '68'
    c.fill()
    c.lineWidth = 0.65
    c.strokeStyle = color + (i % 3 ? '50' : 'df')
    c.stroke()
  }
}
const coats = silks.map(({color})=>[
  color, tint(color,'#081722',0.38), tint(color,'#04121a',0.75), tint(color,'#ffffff',0.56),
])
// Settled runners drop their tails and manes with gravity. The head can
// turn independently while the hooves keep contact with the same turf.
function restingHair(c:Pen,x:number,y:number,time:number,edge:string,tail:boolean,angle=0) {
  for(let i=0;i<14;i++){
    const v=i/14
    const u=tail ? x-4*v : x-31*v
    const h=tail ? y+5*v : y+20*v
    c.save()
    c.translate(u,h)
    c.rotate(-angle)
    const wind=sin(time*1.3+v*1.5)*5
    const dx=(tail?-15:7)+wind-v*6
    const dy=(tail?73:23)*(0.76+0.32*noise(i*71))
    c.beginPath()
    c.moveTo(0,0)
    c.bezierCurveTo(dx,dy*0.14,dx+wind*2,dy*0.73,dx+wind,dy)
    c.bezierCurveTo(dx+5,dy*0.73,dx+10,dy*0.32,3,0)
    c.fillStyle=i%3?edge+'99':'#061520b0'
    c.fill()
    c.restore()
  }
}

function runner(c: Pen, lane: number, time: number, step: number, effort = 0.5, reach = 1, resting=false, distant=false) {
  const [edge, mid, shade, light] = coats[lane]
  const f = step * turn,
    rise = resting ? 1.1*sin(time*1.5) : -(5.2 - 2.3 * effort) * cos(f - 0.75),
    pitch = resting ? 0.018*sin(time*1.5) : sin(f - 1.5) * 0.065 + 0.054 * (effort - 0.4)
  const hip = { x: -43, y: -78 + rise - pitch * 43 },
    shoulder = { x: 39, y: -78 + rise + pitch * 39 }
  c.lineJoin = 'round'
  c.lineCap = 'round'
  leg(c, hip, step, false, false, edge, mid, reach, resting)
  leg(c, shoulder, step - 0.31, true, false, edge, mid, reach, resting)
  c.save()
  c.translate(0, rise)
  c.rotate(pitch)
  if(resting)restingHair(c,-59,-87,time,edge,true)
  else hair(c, -59, -87, time, edge, true,distant)
  const coat = gradient(c, -8, -106, 0, -51, edge, mid, shade, '#081221')
  // Croup, barrel and withers.
  shape(
    c,
    'M-65 -82 C-63 -102 -45 -106 -26 -99 C-4 -94 7 -100 23 -103 Q49 -105 58 -85 C65 -60 32 -50 7 -53 C-12 -54 -24 -66 -36 -60 Q-66 -49 -65 -82Z',
    coat,
    edge + 'c9',
    1.3,
  )
  shape(
    c,
    'M-62 -85 Q-47 -109 -18 -95 Q-29 -88 -34 -72 Q-33 -91 -62 -85 M-20 -93 Q1 -87 30 -98 Q4 -78 -20 -93',
    light + '65',
  )
  shape(c, 'M-33 -90 Q-22 -60 21 -62 L42 -74 C32 -46 -22 -49 -33 -90', '#030d185e')
  shape(c, 'M-22 -82 Q6 -73 25 -91 Q9 -62 -22 -82', edge + '30')
  // A neck reaching forward on each beat, with the head nodding independently.
  c.save()
  c.translate(30, -88)
  const nibble=1.695+0.031*sin(time*4.4)-0.87*Math.pow(max(0,sin(time*0.51+lane)),7)
  c.rotate(resting ? nibble : 0.055 * cos(f) + 0.043 * sin(time * 1.1) + 0.22 * (effort - 0.42))
  if(resting)restingHair(c,44,-47,time,edge,false,nibble)
  else hair(c, 44, -47, time + 0.5, edge, false,distant)
  const neck = gradient(c, 21, -43, 43, 3, edge, mid, shade, '#08111c')
  shape(c, 'M-15 -12 C6 -23 14 -58 46 -49 L56 -38 Q39 -29 29 5 C23 25 2 26 -8 16 Q9 -8 -15 -12Z', neck)
  shape(c, 'M-13 -12 C11 -33 20 -57 47 -49 Q26 -50 14 -27Z M12 -17 L40 -43 Q27 -24 18 -4Z', light + 'b5')
  shape(c, 'M6 11 Q32 -7 41 -35 Q36 -6 26 5 L19 13Z', edge + '68')
  c.translate(44, -40)
  c.rotate(resting ? 0.53-nibble+0.05*sin(time*4.4) : 0.09 * sin(f + 0.8) - 0.11 * (effort - 0.42))
  // Ears, forehead, cheek, blaze, soft muzzle, eye and nostril.
  shape(
    c,
    'M-4 -4 Q-9 -14 -4 -22 L3 -11 L9 -21 Q11 -13 8 -9 Q19 -6 20 0 L39 18 Q41 26 33 30 Q28 31 23 25 L12 18 Q1 21 -6 10 Q-11 5 -4 -4Z',
    gradient(c, 12, -10, 2, 19, mid, shade, '#061019'),
    edge,
    1.25,
  )
  shape(c, 'M5 -10 Q19 -9 21 1 L36 16 L26 11 L17 2 L14 -3Z M-6 2 Q-2 17 12 14 Q4 20 -3 13Z', light + 'd8')
  shape(c, 'M-3 -2 Q-2 -5 9 0 Q13 5 7 11 Q-4 11 -3 -2Z', edge + '43')
  shape(c, 'M7 0 L17 1 Q14 7 7 0', light)
  ellipse(c, { x: 13, y: 2 }, 1.5, 1.5, '#ffffff')
  ellipse(c, { x: 33, y: 21 }, 2.2, 1.65, '#000')
  line(c, 27, 25, 36, 26, edge + 'af')
  c.restore()
  c.restore()
  leg(c, hip, step - 0.15, false, true, edge, mid, reach, resting)
  leg(c, shoulder, step - 0.46, true, true, edge, mid, reach, resting)
  // Blend the upper limbs back into the coat.
  c.save()
  c.translate(0, rise)
  c.rotate(pitch)
  shape(
    c,
    'M-59 -77 Q-60 -103 -30 -92 Q-43 -85 -29 -63 Q-59 -54 -59 -77 M24 -80 Q29 -100 51 -87 Q57 -72 31 -61Z',
    coat,
  )
  shape(c, 'M-58 -80 Q-52 -98 -33 -92 Q-53 -89 -58 -67 M29 -73 Q34 -97 48 -90 Q36 -85 29 -73', light + '97')
  c.restore()
  if(resting || distant)return
  for (let i = 0; i < 14; i++) {
    const age = wrap(step + i / 14),
      x = 38 - 308 * age
    ellipse(
      c,
      { x, y: -age * (1 - age) * (15 + ((i * 43) % 118)) },
      1.4 + 0.75 * sin(i),
      0.9,
      edge + (age < 0.35 ? 'b0' : '50'),
    )
  }
}

// A moving horizon with several depth planes. Heights and gradients stay continuous
// as the camera moves, including when the feed replaces the block at the same height.
const skies = [
  ['#03091f','#18426b','#73ffe1','#367c97','#0b253e'],
  ['#0d0a28','#594085','#ffa685','#933861','#231631'],
  ['#070625','#203994','#9cdfff','#6144b2','#151649'],
  ['#0a111c','#196267','#e9f997','#237764','#0c353e'],
  ['#17091f','#913455','#ffce6e','#c45930','#331427'],
  ['#090922','#49378b','#f6acff','#3485c8','#181d47'],
]
function tint(a: string, b: string, f: number) {
  let out = '#'
  for (let i=1; i<=5; i+=2) {
    const ch = (s: string) => parseInt(s.slice(i,i+2),16)
    out += Math.round(lerp(ch(a),ch(b),f)).toString(16).padStart(2,'0')
  }
  return out
}
function palette(seed: number, t: number) {
  const a = Math.floor(noise(seed + 49)*skies.length)
  const b = (a + 1 + Math.floor(noise(seed + 64)*(skies.length-1))) % skies.length
  const mix = 0.44 - 0.44 * cos(t * (0.105 + 0.088 * noise(seed + 1)))
  return skies[a].map((c,i) => tint(c,skies[b][i],mix))
}
function halo(c: Pen,x: number,y: number,r: number,color: string) {
  const g = c.createRadialGradient(x,y,0,x,y,r)
  g.addColorStop(0,color+'c7')
  g.addColorStop(0.42,color+'55')
  g.addColorStop(1,color+'00')
  ellipse(c,{x,y},r,r,g)
}
// Daily light follows the viewer's clock. A time zone only selects scenery,
// never a position request, a remote map or an input to the race result.
export function skyAt(hour:number) {
  return clamp(0.5 - 0.82*cos(hour*turn/24))
}
function landscape(c: Pen,w:number,t:number,variant:number,ridge:string,light:string) {
  // Pagoda eaves, a wind farm and a distant city share the existing parallax.
  const step=variant===2?24:157
  for(let i=0;i<w/step+2;i++) {
    const x=i*step-wrap(t*15,step)
    const k=Math.floor(t*15/step)+i
    const y=97+noise(k*13)*22
    c.save()
    c.translate(x,y)
    c.fillStyle=ridge
    if(variant===0) {
      line(c,0,0,0,47,ridge,2)
      for(let j=0;j<3;j++){
        c.save()
        c.rotate(j*turn/3+t*0.92+k)
        line(c,0,0,15,0,ridge,1.6)
        c.restore()
      }
    } else if(variant===1){
      c.fillRect(-5,0,10,45)
      for(let j=0;j<3;j++){
        const v=8+j*3
        c.beginPath()
        c.moveTo(-v,1+6*j)
        c.quadraticCurveTo(-5,4+6*j,0,-4+6*j)
        c.quadraticCurveTo(5,4+6*j,v,1+6*j)
        c.fill()
        line(c,-3,4+6*j,3,4+6*j,light,0.8)
      }
    } else {
      const size=11+noise(k+4)*12
      c.fillRect(-2,0,size,44)
      for(let j=0;j<4;j++)line(c,0,4+j*5,size-5,4+j*5,light+'66',1)
    }
    c.restore()
  }
}
function meadow(c:Pen,w:number,r:Race) {
  c.fillStyle=gradient(c,0,125,0,244,'#699572','#2e6156','#0c3a37','#062427')
  c.fillRect(0,128,w,116)
  for (let k=0;k<Math.ceil(w*0.54);k++){
    const x=noise(k+35)*w,y=129+noise(k+3)*116
    const h=(y-119)*0.087
    line(c,x,y,x+sin(r.t*1.8+x/55)*h*0.5,y-h,k%2?'#9dda9280':'#bcf47a7a',1)
    if(k%11===0)ellipse(c,{x,y:y-h},1.7,1.2,k%3?'#f0ce8b':'#d1ffdf')
  }
  for(let j=0;j<22;j++) {
    const x=wrap(noise(j)*w+r.t*6,w),y=112+33*sin(j*14+r.t*0.52)
    halo(c,x,y,2+1.6*cos(j+r.t*1.3),'#f2ff95')
  }
}

function fireworks(c:Pen,w:number,t:number,color:string) {
  if(t>4.6)return
  for(let j=0;j<5;j++){
    const age=t-0.35-j*0.48
    if(age<0||age>2.1)continue
    const x=w*(0.42+noise(j+7)*0.51), y=36+noise(j+3)*50
    const tint=j%2?color:'#ffde80'
    if(age<0.25){
      const h=y+(1-age*4)*102
      line(c,x,h,x,h+12,'#fff6c8',1.8)
      continue
    }
    const u=age-0.25, radius=(1-Math.exp(-u*2.9))*43
    c.save()
    c.globalAlpha=clamp(1-u/1.85)
    if(u<0.5)halo(c,x,y,33*(1-u*2),tint)
    for(let i=0;i<36;i++){
      const angle=turn*i/36, scale=radius*(0.48+noise(i+41)*0.67)
      const dx=cos(angle)*scale,dy=sin(angle)*scale
      const sy=y+u*u*17
      line(c,x+dx*0.83,sy+dy*0.83-3*u,x+dx,sy+dy,i%4?tint:'#ffffff',1.18)
      ellipse(c,{x:x+dx,y:sy+dy},1.2,1.2,'#fffbee')
    }
    c.restore()
  }
}
function horizon(c: Pen,w: number,r: Race) {
  const edge = railBase(r.horses.length)
  const skyline = (edge-9)/131
  c.save()
  c.scale(1,skyline)
  const fade = clamp(r.age/4)
  const at = (k: number) => lerp(noise(r.previous+k),noise(r.seed+k),fade)
  const prior = palette(r.previous,r.t)
  const daylight=skyAt(r.tips.hour ?? 0)
  const day=['#155590','#4bb8cf','#fff2b8','#458494','#134154']
  const dusk=['#3e225d','#d35d67','#ffda86','#a54f64','#492749']
  const [night,sky,light,ridge,rock] = palette(r.seed,r.t).map((v,i)=>{
    const base=tint(prior[i],v,fade)
    return tint(tint(base,day[i],daylight*0.94),dusk[i],daylight*(1-daylight)*3.4)
  })
  const t=r.distance
  c.fillStyle=gradient(c,0,0,0,157,night,sky,light)
  c.fillRect(0,0,w,160)
  // Stars and a drifting curtain of light. The coinbase output count controls its folds.
  const folds = min(9,r.tips.art?.outputs ?? 3)
  c.save()
  c.globalAlpha=1-daylight*0.97
  for(let i=0;i<94;i++){
    const x = wrap(i*163.9 + i*i*0.82-t*(0.9+i%3),w)
    const y = 4+noise(i*41+7)*88
    const length = i%7 ? 0.6 : 1.25+0.6*sin(i+t)
    line(c,x-length,y,x+length,y,'#e7ffffaa',0.8)
    if(i%7===0)line(c,x,y-length,x,y+length,'#ffffffbb',0.9)
  }
  c.restore()
  c.save()
  c.globalAlpha=1-daylight*0.82
  c.globalCompositeOperation='lighter'
  for(let i=0;i<9;i++){
    c.beginPath()
    for(let x=-8;x<w+16;x+=10){
      const p=x/w
      const y= 38+14*sin(p*(4+folds*0.57)+t*0.32+i*0.15) + 11*cos(11*p-t*0.14+i*0.25) +
        12*sin(p*3+at(38)*5)+i*2.5
      if(x===-8)c.moveTo(x,y)
      else c.lineTo(x,y)
    }
    c.strokeStyle=light+(i===0?'56':'18')
    c.lineWidth=i===0?0.82:3.7
    c.stroke()
  }
  c.restore()
  // Eclipse, orbit and a separate, smaller satellite.
  const x=w*(0.44+0.33*at(4)+0.13*sin(t*0.084+at(0)*6))
  const y=65+11*cos(t*0.11)
  const rad=24+17*at(9)+5*sin(t*0.135)
  halo(c,x,y,rad*3.4,light)
  ellipse(c,{x,y},rad,rad,gradient(c,x,y-rad,x,y+rad,'#fffcde',light,ridge))
  for(let i=0;i<6;i++) {
    const h=rad*(0.13+0.14*i), dx=Math.sqrt(rad*rad-h*h)
    line(c,x-dx,y+h,x+dx,y+h,sky+'a0',0.7+0.65*i)
  }
  c.save()
  c.beginPath()
  c.arc(x,y,rad,0,turn)
  c.clip()
  c.globalAlpha=1-daylight
  const shift=cos(t*0.085 + at(17)*turn)*1.7
  ellipse(c,{x:x+rad*shift,y:y-rad*0.34},rad*0.95,rad*0.97,gradient(c,x,y-rad,x,y+rad,night,sky+'c9'))
  c.restore()
  for(let j=0;j<3;j++) {
    c.beginPath()
    c.ellipse(x,y,rad+20+j*15,rad*(0.35+j*0.11),-0.42+0.23*sin(0.1*t),0,turn)
    c.strokeStyle=light+(j===0?'c4':'4f')
    c.lineWidth=j===0?1:0.66
    c.stroke()
  }
  ellipse(c,{x:x+cos(0.24*t)*rad*2.03,y:y-sin(t*0.24+1)*rad},3.1,3.1,'#ffffee')
  // Varying ridges and rock faces. The horizon changes more slowly than the rail.
  for(let j=0;j<3;j++){
    if(j===2)landscape(c,w,t,r.tips.scenery??0,rock,light)
    const span=49-12*j, speed=11+j*j*10
    const offset=t*speed
    const base=104+j*12
    c.fillStyle=gradient(c,0,64,0,146,...(j===0?[ridge,light]:j===1?[rock,ridge]:[night,rock]))
    const h=(k: number)=>base-(0.14+noise(k*71+j*17+13)*0.86)*(24+22*at(j+3)-j*9) - 6*cos(k*0.5+t*0.13)
    c.beginPath()
    c.moveTo(-span,160)
    const first=Math.floor(offset/span)
    for(let k=first;k<=first+Math.ceil(w/span)+1;k++){
      const q=k*span-offset
      c.lineTo(q,h(k))
      c.lineTo(q+span*0.36,lerp(h(k),h(k+1),0.34)+5*sin(k*71))
    }
    c.lineTo(w+span,160)
    c.closePath()
    c.fill()
    c.lineJoin='round'
    c.strokeStyle=light+(j===0?'cf':'6a')
    c.lineWidth=0.75
    c.stroke()
  }
  c.restore()
  c.translate(0,131*skyline)
  c.scale(1,(244-131*skyline)/113)
  c.translate(0,-131)
  c.fillStyle=gradient(c,0,131,0,244,rock,night,rock,night)
  c.fillRect(0,131,w,113)
  if(r.tips.finish==='pasture'){ meadow(c,w,r);return }
  // Reflections shimmer underneath the projected moon.
  for(let i=0;i<78;i++){
    const depth=noise(i+10)
    const u=x+sin(i*412+t*0.31)*(25+60*depth)
    line(c,u-5,133+depth*111,u+noise(i+3)*41,133+depth*111,light+'38',0.45+depth*0.75)
  }
  // Keep the rail and every post at the far edge, behind every racing line.
  const base = 131 + (edge-131*skyline)*113/(244-131*skyline)
  for(let k=-wrap(t*206,86);k<w+14;k+=86)line(c,k,131,k-1,base,light+'79',1.25)
  line(c,0,131,w,131,light+'ad',1.1)
  line(c,0,base,w,base,night+'87',0.8)
  // Gates reveal a moving rhythm even during quiet blocks.
  for (let p=-wrap(t*107,330);p<w+40;p+=330) {
    const q=0.5+0.5*sin(0.68*t)
    line(c,p,128,p+18,87,light+'85',1.7)
    line(c,p+7,124,p+20,96,light+'ea',2)
    halo(c,p+18,87,14+8*q,light)
    ellipse(c,{x:p+18,y:87},1.4,1.4,'#ffffff')
  }
  for(let i=0;i<98;i++){
    const depth=noise(i+49)
    const u=wrap(i*251-t*(240+352*depth),w+124)
    const v=145+98*depth
    line(c,u-(18+55*depth),v,u,v,i%3?light+'28':'#daffff3d',0.5+depth)
  }
  // A new Bitcoin height sweeps a bright portal across the field. A CKB pulse stays low.
  if(r.surge || r.spark){
    const u=(1-(r.surge || r.spark))*(w+310)-155
    if(r.surge){
      halo(c,u,76,139,'#ffbb59')
      for(let i=0;i<3;i++) {
        c.beginPath()
        c.ellipse(u+12*i,105,18+4*i,98+6*i,0.32,0,turn)
        c.strokeStyle=i?'#ffe5988a':'#fff5b8'
        c.lineWidth=i?1.1:2
        c.stroke()
      }
    }
    line(c,u,134,u-54,244,light+'b5',2)
    line(c,u-92,132,u+60,132,'#fffcd6',2)
  }
}


// A stable nameplate in the sky points to the saddle, even during a crossing.
function locator(c:Pen,w:number,x:number,y:number,i:number,zh:boolean,packed:boolean) {
  const color = coats[i][0]
  const title = '#'+(i+1)+' '+silk(i,zh)
  const half = zh ? 37 : 50
  // The left edge blends into the pot on desktop.
  const cx = max(half+max(6,w*0.13),min(w-half-6,x))
  // Stay below the toolbar at the two minimum canvas heights (220 and 192 px).
  const cy = packed ? 58 : 67
  c.save()
  c.lineCap='round'
  line(c,cx,cy,x,y-13,'#061423c9',3.8)
  line(c,cx,cy,x,y-13,'#ffffff',1.6)
  c.fillStyle = '#071323'
  c.beginPath()
  c.roundRect(cx-half,cy-11,2*half,22,7)
  c.fill()
  c.lineWidth=1.6
  c.strokeStyle=color
  c.stroke()
  c.fillStyle='#ffffff'
  c.font='800 12px system-ui'
  c.textAlign='center'
  c.textBaseline='middle'
  c.fillText(title,cx,cy,half*2-6)
  c.restore()
}

export function paintRace(c: Pen, width: number, height: number, r: Race, zh=false) {
  const w = 244*width/height
  c.save()
  c.scale(height / 244, height / 244)
  c.save()
  horizon(c,w,r)
  c.restore()
  const span = min(w,1160)
  const field = projectField(r,w)
  const resting=r.tips.finish==='pasture'
  const champion=typeof r.tips.finish==='number'?r.tips.finish:null
  if(champion!==null) {
    fireworks(c,w,r.finishAge,coats[champion][0])
    const x=w-span+span*(0.95-0.82*clamp(r.finishAge/2.55))
    if(r.finishAge<2.55)for(let i=0;i<20;i++)for(let j=0;j<2;j++){
      c.fillStyle=(i+j)%2?'#fff6d485':'#0d172e9a'
      c.fillRect(x-i*0.7+j*6,128+6*i,6,6)
    }
  }
  const target=followed(r.tips.field,r.tips.finish)
  // Ground effects stay behind the entire field, even when a far runner
  // moves into the foreground for a close-up.
  for (const {i,x,y,k} of field) {
    const color=coats[i][0]
    const focus=r.horses[i].focus
    if(focus>0.01) {
      c.save()
      c.globalAlpha=focus
      ellipse(c,{x,y:y+k},116*k,7*k,color+'70')
      c.restore()
    }
    ellipse(c,{x,y:y+k},123*k,5*k,'#020612bd')
    if(!resting) line(c,x-210*k,y+2*k,x+92*k,y+2*k,color+'57',1.5*k)
  }
  type Position = (typeof field)[number]
  function paintHorse({i,x,y,k}:Position) {
    const h = r.horses[i]
    c.save()
    c.translate(x,y)
    c.scale(k,k)
    const color = coats[i][0]
    if(h.focus>0.01) {
      c.save()
      c.globalAlpha=h.focus
      halo(c,0,-65,150,color)
      c.restore()
    }
    if(resting){
      runner(c,i,r.t+i*4.33,h.stride,0.15,1,true)
      c.restore()
      return
    }
    const power = h.effort
    for(let j=0;j<4;j++) {
      const start = -30 - j*18
      const end = start-85-power*145
      const sy = -68+j*3
      const ey = sy+16*sin(j*1.7+r.t*3)
      c.beginPath()
      c.moveTo(start,sy)
      c.bezierCurveTo(start-52,sy-8,end+29,ey+13,end,ey)
      c.strokeStyle=gradient(c,end,ey,start,sy,color+'00',color+(power>0.52?'d7':'68'))
      c.lineWidth=0.9+j*0.35
      c.stroke()
    }
    runner(c,i,r.distance + i*1.28,h.stride,h.effort,h.reach,false,k<0.43)
    c.restore()
  }
  function paintBadge(pos:Position) {
    if (!r.tips.field) return
    const {i,k}=pos
    const x=pos.x-13*k, y=pos.y-78*k
    const focus=r.horses[i].focus
    const mine=r.tips.field.mine?.includes(i)
    const color=coats[i][0], boost=champion===i || (!resting && champion===null && r.tips.field.hit===i)
    c.save()
    c.translate(x,y)
    const locked=i===target
    const radius=locked ? 12 : min(13,max(7.5,12*k))+focus*1.5
    if(mine || focus>0.04) {
      c.save()
      c.globalAlpha=mine?1:focus
      if(mine) {
        c.beginPath()
        c.arc(0,0,radius+2.7,0,turn)
        c.strokeStyle='#ffe88b'
        c.lineWidth=1.7
        c.stroke()
      }
      if(champion!==i && target===null && focus>0.04){
        c.globalAlpha=focus
        c.translate(0,-radius-7+sin(r.t*3))
        shape(c,'M-6 -5 L0 0 L6 -5 L6 -1 L0 4 L-6 -1 Z','#ffffff','#071629',1)
      }
      c.restore()
    }
    if (champion===i) {
      c.save()
      c.translate(0,-radius-12)
      shape(c,'M-11 -6 L-5 -1 L0 -9 L5 -1 L11 -6 L8 4 H-8Z','#ffe181','#70501e')
      c.restore()
    }
    if (locked) {
      ellipse(c,{x:0,y:0},radius+3.5,radius+3.5,'#071222')
      ellipse(c,{x:0,y:0},radius+2.5,radius+2.5,mine?'#ffe88b':'white')
    } else if (boost) {
      halo(c,0,0,36,color)
      c.beginPath()
      c.arc(0,0,radius+4+sin(6*r.t),0,turn)
      c.strokeStyle='#ffffff'
      c.lineWidth=1.5
      c.stroke()
    }
    ellipse(c,{x:0,y:0},radius+1.4,radius+1.4,'#071222')
    ellipse(c,{x:0,y:0},radius,radius,color)
    c.fillStyle='#071222'
    c.font='italic 900 '+(radius*(i<9?1.32:1.08))+'px system-ui'
    c.textAlign='center'
    c.textBaseline='middle'
    c.fillText(String(i+1),0,0.3)
    c.restore()
  }
  // Keep all numbers above the pack. In a close-up the subject must also
  // clear its neighbours' badges when two runners cross.
  for(const pos of field) if(pos.i!==target) paintHorse(pos)
  for(const pos of field) if(pos.i!==target) paintBadge(pos)
  const tracked=target===null ? undefined : field.find(p=>p.i===target)
  if(tracked) {
    c.fillStyle=gradient(c,0,25,0,225,'#06132800','#03112666','#03112660')
    c.fillRect(0,0,w,244)
    paintHorse(tracked)
    paintBadge(tracked)
    locator(c,w,tracked.x-13*tracked.k,tracked.y-78*tracked.k,tracked.i,zh,field.length>6)
  }
  c.restore()
}
