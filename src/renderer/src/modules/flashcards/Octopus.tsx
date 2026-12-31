import { useEffect, useRef } from 'react'
import { noise, useAccent, useCyber, wantsStillness } from '@/theme/cyber'
import { CELL_H, CELL_W, makeSheet, mix, rgb, SHADES, type Rgb } from '@/theme/glyphSheet'

/** From faint to bright */
const RAMP = '.:-+*xXZE08#%@'
const FRAME = 1000 / 24

/** Rows of the palette */
const HEAD = 0
const PALE = 1
const ROOT = 2
const MIDDLE = 3
const TIP = 4

function paletteOf(accent: string, cyber: boolean, light: boolean): Rgb[] {
  if (cyber) return ['#f07cc0', '#ffc2ea', '#e667c8', '#b48cff', '#9a5cf5'].map(rgb)
  const main = rgb(accent)
  const far = light ? rgb('#1a1c21') : rgb('#ffffff')
  return [main, mix(main, far, light ? 0.45 : 0.7), mix(main, far, 0.12), mix(main, far, 0.28), mix(main, rgb('#7b8291'), 0.4)]
}

/** Arms from back to front: where they start and how far they fan out (radians), length in head sizes, and their own rhythm */
const ARMS = [
  { at: -0.4, fan: -1.35, long: 3, beat: 0.7, light: 0.7 },
  { at: 0.4, fan: 1.35, long: 2.9, beat: 1.9, light: 0.7 },
  { at: -0.3, fan: -0.85, long: 3.2, beat: 3.1, light: 0.82 },
  { at: 0.3, fan: 0.85, long: 3.1, beat: 4.2, light: 0.82 },
  { at: -0.17, fan: -0.42, long: 2.8, beat: 5.2, light: 1 },
  { at: 0.17, fan: 0.42, long: 3, beat: 0.2, light: 1 },
  { at: -0.06, fan: -0.12, long: 2.5, beat: 2.4, light: 1 },
  { at: 0.08, fan: 0.14, long: 2.6, beat: 3.7, light: 1 }
]

/** Brightness and palette row of every character on the page. 0 is empty. */
interface Cells {
  cols: number
  rows: number
  light: Float32Array
  colour: Uint8Array
}

interface Pose {
  x: number
  y: number
  size: number
  /** Direction it swims in, 0 is up */
  tilt: number
  /** 0 with the arms open, 1 when they have just snapped shut */
  squeeze: number
  time: number
}

/** Calls `paint` for every character within `reach` pixels, with its distance to the point */
function around(cells: Cells, x: number, y: number, reach: number, paint: (at: number, dx: number, dy: number) => void): void {
  const { cols, rows } = cells
  for (let row = Math.max(0, Math.floor((y - reach) / CELL_H)); row < Math.min(rows, (y + reach) / CELL_H); row++) {
    for (let col = Math.max(0, Math.floor((x - reach) / CELL_W)); col < Math.min(cols, (x + reach) / CELL_W); col++) {
      paint(row * cols + col, (col + 0.5) * CELL_W - x, (row + 0.5) * CELL_H - y)
    }
  }
}

/** An arm is a chain of short steps whose direction bends. Each step paints a slice across it. */
function drawArm(cells: Cells, { x: left, y: top, size, tilt, squeeze, time }: Pose, arm: (typeof ARMS)[number]): void {
  const side = Math.sign(arm.fan)
  const steps = Math.ceil((arm.long * size) / 4)
  const step = (arm.long * size) / steps
  const direction = tilt + Math.PI / 2 - arm.fan * (0.95 - 0.75 * squeeze)
  const curl = -side * 1.5 * (1 - squeeze) * (1 + 0.35 * Math.sin(time * 0.45 + arm.beat))
  const wave = 0.42 - 0.2 * squeeze
  let x = left + (arm.at * Math.cos(tilt) - 0.1 * Math.sin(tilt)) * size
  let y = top + (arm.at * Math.sin(tilt) + 0.1 * Math.cos(tilt)) * size
  for (let i = 0; i < steps; i++) {
    const s = i / steps
    const angle = direction + curl * s ** 1.7 + wave * (0.25 + s) * Math.sin(s * 5.2 - time * 2.1 + arm.beat)
    const [ax, ay] = [Math.cos(angle), Math.sin(angle)]
    x += ax * step
    y += ay * step
    const radius = size * (0.18 * (1 - s) ** 0.85 + 0.018)
    around(cells, x, y, radius + CELL_H, (at, dx, dy) => {
      if (Math.abs(dx * ax + dy * ay) > 6) return
      const across = (dy * ax - dx * ay) / Math.max(radius, 4.2)
      if (Math.abs(across) > 1) return
      let light = (0.24 + 0.62 * Math.sqrt(1 - across * across) - 0.16 * across * Math.sign(ax || 1)) * arm.light * (1 - 0.35 * s)
      let colour = s < 0.3 ? ROOT : s < 0.68 ? MIDDLE : TIP
      if (radius > 9) {
        // A dark edge keeps crossing arms apart, and suckers run along the inside
        if (Math.abs(across) > 0.8) light *= 0.4
        const inner = -across * side
        if (inner > 0.2 && inner < 0.8) {
          if (((s * arm.long * size) / (radius * 0.5 + 9)) % 1 < 0.5) {
            light = Math.min(0.86, light + 0.16)
            colour = PALE
          } else light *= 0.7
        }
      }
      cells.light[at] = light
      cells.colour[at] = colour
    })
  }
}

/** The round mantle and the smaller head below it. It has no eyes on purpose. */
function drawHead(cells: Cells, { x, y, size, tilt, squeeze, time }: Pose): void {
  const [sin, cos] = [Math.sin(tilt), Math.cos(tilt)]
  const puff = 1.03 + 0.035 * Math.sin(time * 1.5) - 0.07 * squeeze
  around(cells, x, y, size * 1.9, (at, dx, dy) => {
    const u = (dx * cos + dy * sin) / size
    const v = (dy * cos - dx * sin) / size
    const mantle = 1 - Math.hypot((u - 0.05 * Math.sin(time * 0.7)) / (0.76 * puff), (v + 0.88) / (0.8 * puff))
    const head = 1 - Math.hypot(u / 0.56, (v + 0.12) / 0.42)
    const inside = Math.max(mantle, head)
    if (inside <= 0) return
    let light = 0.2 + 0.52 * Math.sqrt(Math.min(1, inside * 1.7)) - 0.2 * u - 0.1 * (v + 0.6) + 0.1 * Math.sin(u * 7 + Math.sin(v * 6 + time * 0.6) * 1.6)
    if (inside > 0.15 && noise(Math.floor(u * 9 + 40), Math.floor(v * 7 + 40)) > 0.8) light += 0.2
    if (v > -0.34 && v < -0.22 && Math.abs(u) < 0.42) light *= 0.6
    cells.light[at] = Math.max(0.03, Math.min(1, light))
    cells.colour[at] = HEAD
  })
}

/** An octopus of characters that swims behind the flashcards, over and over */
export function Octopus(): JSX.Element {
  const ref = useRef<HTMLCanvasElement>(null)
  const accent = useAccent()
  const cyber = useCyber()
  /** Kept when the colours change, so that it does not start over */
  const swim = useRef<{ x: number; y: number; side: 1 | -1; phase: number; time: number; trip: number } | null>(null)

  useEffect(() => {
    const canvas = ref.current!
    const ctx = canvas.getContext('2d')!
    const isLight = (): boolean => !cyber && document.documentElement.dataset.theme === 'light'
    let light = isLight()
    let ratio = 0
    let sheet: HTMLCanvasElement | null = null
    let cells: Cells | null = null
    let frame = 0
    let last = 0

    const draw = (passed: number): void => {
      const { clientWidth: W, clientHeight: H } = canvas
      if (!W || !H) return
      const now = Math.min(2, window.devicePixelRatio || 1)
      if (ratio !== now || !sheet) {
        ratio = now
        sheet = makeSheet(RAMP, paletteOf(accent, cyber, light), light, cyber, ratio)
      }
      const [cw, ch] = [Math.round(CELL_W * ratio), Math.round(CELL_H * ratio)]
      const [pw, ph] = [Math.round(W * ratio), Math.round(H * ratio)]
      if (canvas.width !== pw || canvas.height !== ph) {
        canvas.width = pw
        canvas.height = ph
      }
      const cols = Math.ceil(pw / cw)
      const rows = Math.ceil(ph / ch)
      if (cells?.cols !== cols || cells.rows !== rows) {
        cells = { cols, rows, light: new Float32Array(cols * rows), colour: new Uint8Array(cols * rows) }
      }
      cells.light.fill(0)

      const size = Math.max(60, Math.min(125, W * 0.12, H * 0.17))
      const s = (swim.current ??= { x: W * 0.3, y: H * 0.66, side: 1, phase: 0.6, time: 3, trip: 0 })
      // The arms snap shut and push it on, then open slowly while it glides
      s.time += passed
      s.phase = (s.phase + passed / 3.4) % 1
      const squeeze = s.phase < 0.22 ? Math.sin((s.phase / 0.22) * (Math.PI / 2)) ** 2 : Math.cos(((s.phase - 0.22) / 0.78) * (Math.PI / 2)) ** 2
      const push = Math.exp(-(((s.phase - 0.24) / 0.17) ** 2))
      const tilt = s.side * (1.02 + 0.16 * Math.sin(s.time * 0.3 + s.trip))
      const speed = size * (0.13 + 0.85 * push)
      s.x += Math.sin(tilt) * speed * passed
      s.y -= Math.cos(tilt) * speed * 0.6 * passed
      const far = size * 4
      if (s.x > W + far || s.x < -far || s.y < -far) {
        s.trip++
        s.side = s.side === 1 ? -1 : 1
        s.x = s.side === 1 ? -size * 1.6 : W + size * 1.6
        s.y = H * (0.6 + 0.35 * noise(s.trip, 7))
      }

      // Specks that rise in the water
      for (let i = 0; i < 64; i++) {
        const x = Math.floor(((noise(i, 1) + Math.sin(s.time * 0.2 + i) * 0.006 + 1) % 1) * cols)
        const y = Math.floor(((((noise(i, 3) - s.time * 0.012 * (0.3 + noise(i, 4))) % 1) + 1) % 1) * rows)
        cells.light[y * cols + x] = 0.22 + 0.1 * Math.sin(s.time * (0.5 + noise(i, 5)) + i)
        cells.colour[y * cols + x] = i % 5
      }
      const pose: Pose = { x: s.x, y: s.y, size, tilt, squeeze, time: s.time }
      for (const arm of ARMS) drawArm(cells, pose, arm)
      drawHead(cells, pose)

      ctx.clearRect(0, 0, pw, ph)
      const flicker = Math.floor(s.time * 4)
      // In Cyberpunk a few rows slip sideways for a moment, like a bad signal
      const slip = cyber && s.time % 7 < 0.28 ? Math.floor(s.time * 14) : 0
      for (let row = 0; row < rows; row++) {
        const band = Math.floor(row / 3)
        const shift = slip && noise(band, slip) > 0.78 ? Math.round((noise(band, slip, 2) - 0.5) * 9) : 0
        for (let col = 0; col < cols; col++) {
          const at = row * cols + col
          if (cells.light[at] <= 0) continue
          const strength = cells.light[at] * (0.88 + 0.24 * noise(col, row, flicker))
          ctx.drawImage(sheet, Math.min(SHADES - 1, Math.floor(strength * SHADES)) * cw, cells.colour[at] * ch, cw, ch, (col + shift) * cw, row * ch, cw, ch)
        }
      }
    }

    const tick = (at: number): void => {
      frame = requestAnimationFrame(tick)
      if (at - last < FRAME - 2) return
      // Hidden pages stop, and it goes on where it was
      const passed = Math.min(0.1, (at - last) / 1000)
      last = at
      draw(passed)
    }
    draw(0)
    if (!wantsStillness()) frame = requestAnimationFrame(tick)
    const observer = new ResizeObserver(() => draw(0))
    observer.observe(canvas)
    const themes = new MutationObserver(() => {
      light = isLight()
      sheet = null
      draw(0)
    })
    themes.observe(document.documentElement, { attributeFilter: ['data-theme'] })
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
      themes.disconnect()
    }
  }, [accent, cyber])

  return <canvas ref={ref} className="fc-octopus" aria-hidden="true" />
}
