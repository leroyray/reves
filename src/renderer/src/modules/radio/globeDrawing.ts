import land from 'world-atlas/land-110m.json'

/** Points on the globe are unit vectors, so turning it needs no trigonometry per point */
export type Vec = [number, number, number]
export interface LatLon {
  lat: number
  lon: number
}

const RAD = Math.PI / 180
export const toVec = ({ lat, lon }: LatLon): Vec => {
  const c = Math.cos(lat * RAD)
  return [c * Math.cos(lon * RAD), c * Math.sin(lon * RAD), Math.sin(lat * RAD)]
}
export const toLatLon = ([x, y, z]: Vec): LatLon => ({ lat: Math.asin(Math.max(-1, Math.min(1, z))) / RAD, lon: Math.atan2(y, x) / RAD })
export const angle = (a: Vec, b: Vec): number => Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])))

/** The point a share `t` of the way along the shortest path from a to b */
export function between(a: Vec, b: Vec, t: number): Vec {
  const w = angle(a, b)
  if (w < 1e-4) return a
  const p = Math.sin((1 - t) * w) / Math.sin(w)
  const q = Math.sin(t * w) / Math.sin(w)
  return [a[0] * p + b[0] * q, a[1] * p + b[1] * q, a[2] * p + b[2] * q]
}

// Coastlines from Natural Earth. Lines along the edge of the flat map are not coasts.
const { scale, translate } = land.transform
const COASTS: Vec[][] = land.arcs.flatMap((arc) => {
  const lines: Vec[][] = [[]]
  let x = 0
  let y = 0
  let wasEdge = false
  for (const [dx, dy] of arc) {
    x += dx
    y += dy
    const lon = x * scale[0] + translate[0]
    const lat = y * scale[1] + translate[1]
    const edge = Math.abs(lon) > 179.9 || lat < -85.5
    if (edge && wasEdge) lines.push([])
    lines[lines.length - 1].push(toVec({ lat, lon }))
    wasEdge = edge
  }
  return lines.filter((l) => l.length > 1)
})

const GRID: Vec[][] = []
for (let lon = -180; lon < 180; lon += 20) GRID.push(Array.from({ length: 33 }, (_, i) => toVec({ lat: -80 + i * 5, lon })))
for (let lat = -60; lat <= 60; lat += 20) GRID.push(Array.from({ length: 73 }, (_, i) => toVec({ lat, lon: -180 + i * 5 })))

export interface View {
  center: LatLon
  /** Middle and radius on the canvas */
  x: number
  y: number
  r: number
}

/** On the canvas: x, y, and how far the point is towards the viewer (below 0 is the far side) */
export function projector({ center, x, y, r }: View): (p: Vec) => [number, number, number] {
  const cl = Math.cos(center.lon * RAD)
  const sl = Math.sin(center.lon * RAD)
  const cp = Math.cos(center.lat * RAD)
  const sp = Math.sin(center.lat * RAD)
  return ([a, b, c]) => {
    const front = a * cl + b * sl
    return [x + r * (b * cl - a * sl), y - r * (c * cp - front * sp), front * cp + c * sp]
  }
}

export function trace(lines: Vec[][], project: ReturnType<typeof projector>): { front: Path2D; back: Path2D } {
  const front = new Path2D()
  const back = new Path2D()
  for (const line of lines) {
    let from = project(line[0])
    let on: Path2D | null = null
    for (let i = 1; i < line.length; i++) {
      const to = project(line[i])
      const path = from[2] + to[2] > 0 ? front : back
      if (path !== on) path.moveTo(from[0], from[1])
      path.lineTo(to[0], to[1])
      on = path
      from = to
    }
  }
  return { front, back }
}

export interface GlobeInk {
  /** Glow, sphere and lines. Written as #rrggbb. */
  accent: string
  /** Coastlines: the accent, towards the text colour */
  coast: string
  /** The connection and both ends of it */
  signal: string
  label: string
  /** Whether lines need a dark or light edge to stand out from what is below them */
  edged: boolean
}

/** How far the glow reaches: up to the edge of the picture */
const GLOW = 1.13

/** The light around the globe */
export function drawHalo(ctx: CanvasRenderingContext2D, { x, y, r }: View, ink: GlobeInk): void {
  const halo = ctx.createRadialGradient(x, y, r * 0.94, x, y, r * GLOW)
  halo.addColorStop(0, ink.accent)
  halo.addColorStop(1, `${ink.accent}00`)
  ctx.globalAlpha = 0.3
  ctx.fillStyle = halo
  ctx.beginPath()
  ctx.arc(x, y, r * GLOW, 0, Math.PI * 2)
  ctx.arc(x, y, r, 0, Math.PI * 2, true)
  ctx.fill()
  ctx.globalAlpha = 1
}

export interface Stroke {
  /** As #rrggbb */
  color: string
  alpha: number
  width: number
}
/** Lines lit like a neon tube, over a picture made of characters. The lowest stroke comes first. */
export const neonStrokes = (ink: GlobeInk, width: number): Stroke[] => [
  // The dark edge keeps the characters from swallowing the glow
  { color: ink.label, alpha: 0.3, width: width + 1.5 },
  { color: ink.accent, alpha: 0.07, width: width + 3.5 },
  { color: ink.accent, alpha: 0.14, width: width + 1.2 },
  { color: ink.signal, alpha: 0.68, width: width * 0.8 }
]
export function strokeNeon(ctx: CanvasRenderingContext2D, path: Path2D, ink: GlobeInk, width: number): void {
  for (const stroke of neonStrokes(ink, width)) {
    ctx.strokeStyle = stroke.color
    ctx.globalAlpha = stroke.alpha
    ctx.lineWidth = stroke.width
    ctx.stroke(path)
  }
  ctx.globalAlpha = 1
}

/** For borders in dispute */
export const DASH = [5, 4]

/** The sphere, its grid and the coastlines, or other lines in their place. A solid globe hides its far side. */
export function drawEarth(ctx: CanvasRenderingContext2D, view: View, ink: GlobeInk, small: boolean, lines = COASTS, solid = false, dashed: Vec[][] = []): void {
  const { x, y, r } = view
  const project = projector(view)
  const disc = new Path2D()
  disc.arc(x, y, r, 0, Math.PI * 2)

  drawHalo(ctx, view, ink)
  const body = ctx.createRadialGradient(x - r * 0.25, y - r * 0.25, 0, x, y, r)
  body.addColorStop(0, ink.accent)
  body.addColorStop(1, `${ink.accent}00`)
  ctx.globalAlpha = 0.24
  ctx.fillStyle = body
  ctx.fill(disc)

  ctx.lineJoin = 'round'
  const stroke = (path: Path2D, color: string, alpha: number, width: number): void => {
    ctx.globalAlpha = alpha
    ctx.strokeStyle = color
    ctx.lineWidth = width
    ctx.stroke(path)
  }
  const coast = trace(lines, project)
  const grid = trace(GRID, project)
  if (!solid) stroke(coast.back, ink.accent, 0.2, small ? 0.6 : 1)
  if (!small && !solid) stroke(grid.back, ink.accent, 0.07, 1)
  stroke(grid.front, ink.accent, small ? 0.2 : 0.28, small ? 0.6 : 1)
  stroke(coast.front, ink.accent, 0.3, small ? 3 : 5)
  stroke(coast.front, ink.coast, 1, small ? 1 : 1.5)
  if (dashed.length > 0) {
    ctx.setLineDash(DASH)
    stroke(trace(dashed, project).front, ink.coast, 1, 1.5)
    ctx.setLineDash([])
  }
  stroke(disc, ink.coast, 0.75, small ? 1 : 1.5)
  ctx.globalAlpha = 1
}

/** A dashed line from one place to another, rising above the ground on longer ways */
export function drawConnection(ctx: CanvasRenderingContext2D, view: View, a: Vec, b: Vec, ink: GlobeInk, shift: number, small: boolean): void {
  const project = projector(view)
  const height = Math.min(0.28, angle(a, b) * 0.16)
  const path = new Path2D()
  let drawing = false
  for (let i = 0; i <= 80; i++) {
    const t = i / 80
    const lift = 1 + height * Math.sin(Math.PI * t)
    const p = between(a, b, t)
    const [x, y, depth] = project([p[0] * lift, p[1] * lift, p[2] * lift])
    // Hidden only where the globe itself is in front of it
    if (depth < 0 && Math.hypot(x - view.x, y - view.y) < view.r) drawing = false
    else if (drawing) path.lineTo(x, y)
    else {
      path.moveTo(x, y)
      drawing = true
    }
  }
  ctx.save()
  if (ink.edged) {
    ctx.globalAlpha = 0.65
    ctx.strokeStyle = ink.label
    ctx.lineWidth = small ? 4 : 7
    ctx.stroke(path)
    ctx.globalAlpha = 1
  }
  ctx.strokeStyle = ink.signal
  ctx.lineWidth = small ? 1.2 : 2
  ctx.setLineDash(small ? [3, 3] : [6, 5])
  ctx.lineDashOffset = -shift
  ctx.stroke(path)
  ctx.restore()
}
