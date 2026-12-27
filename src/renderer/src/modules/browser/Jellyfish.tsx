import { useEffect, useRef } from 'react'
import { GLYPH_FONT, noise, useAccent, useCyber, wantsStillness } from '@/theme/cyber'

/** From faint to bright */
const RAMP = '71I/456DZMB@'
const CELL_W = 7
const CELL_H = 11
/** Brightness steps of each colour */
const SHADES = 14
const FRAME = 1000 / 24

type Rgb = [number, number, number]
const rgb = (hex: string): Rgb => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)) as Rgb
const mix = (a: Rgb, b: Rgb, t: number): Rgb => a.map((v, i) => v + (b[i] - v) * t) as Rgb

/** Bell, its middle, and three kinds of arms */
type Palette = [bell: Rgb, core: Rgb, a: Rgb, b: Rgb, c: Rgb]

function paletteOf(accent: string, cyber: boolean, light: boolean): Palette {
  if (cyber) return [rgb('#f07cc0'), rgb('#ff9ad4'), rgb('#b48cff'), rgb('#9a5cf5'), rgb('#e667c8')]
  const main = rgb(accent)
  const far = light ? rgb('#1a1c21') : rgb('#ffffff')
  return [main, mix(main, far, light ? 0.45 : 0.72), mix(main, far, 0.3), mix(main, rgb('#7b8291'), 0.35), mix(main, far, 0.5)]
}

/** Arms: where they start (-1 to 1), thickness, length, colour, and their own rhythm */
const ARMS = [
  { at: -0.62, wide: 0.035, long: 2.5, colour: 2, beat: 0.3 },
  { at: -0.46, wide: 0.06, long: 3.1, colour: 3, beat: 1.7 },
  { at: -0.31, wide: 0.05, long: 2.7, colour: 4, beat: 2.9 },
  { at: -0.17, wide: 0.12, long: 2.9, colour: 2, beat: 0.9 },
  { at: 0, wide: 0.13, long: 3.3, colour: 3, beat: 2.2 },
  { at: 0.16, wide: 0.12, long: 2.8, colour: 4, beat: 3.6 },
  { at: 0.33, wide: 0.05, long: 3.2, colour: 2, beat: 4.4 },
  { at: 0.47, wide: 0.06, long: 2.6, colour: 3, beat: 5.1 },
  { at: 0.63, wide: 0.035, long: 2.9, colour: 2, beat: 5.8 }
]
/** How far the arms reach below the middle of the bell, in bell sizes */
const REACH = 3.4

/** Brightness and colour at a point of the jellyfish. The bell is about 1 around the middle, and points up. */
function look(u: number, v: number, time: number, squeeze: number, bend: number, out: { light: number; colour: number; core: number }): void {
  out.light = 0
  out.core = 0
  const width = 1.08 - 0.2 * squeeze
  const height = 0.86 + 0.13 * squeeze
  const skirt = 0.42 - 0.06 * squeeze
  if (v > -height && v < skirt) {
    const edge = v < 0 ? width * Math.sqrt(1 - (v / height) ** 2) : width * (1 - (0.3 + 0.16 * squeeze) * (v / skirt) ** 2)
    const inside = 1 - Math.abs(u) / edge
    if (inside > 0) {
      const r = Math.hypot(u / width, (v + 0.02) / height)
      const rings = 0.5 + 0.5 * Math.sin(r * 26 - time * 1.6)
      const middle = Math.exp(-((u / 0.42) ** 2) - ((v + 0.12) / 0.3) ** 2)
      const rim = Math.min(1, inside * 9) * Math.min(1, (skirt - v) * 7 + 0.35)
      out.light = (0.3 + 0.2 * rings + 0.62 * middle + 0.12 * squeeze) * (0.35 + 0.65 * rim)
      out.colour = 0
      out.core = middle
    }
  }
  if (v < skirt * 0.55) return
  const below = v - skirt * 0.55
  for (const arm of ARMS) {
    if (v > arm.long) continue
    const sway = 0.13 * below ** 0.8 * Math.sin(below * 2.3 - time * 1.9 + arm.beat) + 0.05 * below * Math.sin(below * 4.1 - time * 2.7 + arm.beat * 2)
    const x = arm.at * (width - 0.16 * squeeze) * (1 + 0.1 * below) + sway + bend * below * below
    const away = (u - x) / (arm.wide * (1 + 0.35 * Math.sin(below * 5 - time * 2 + arm.beat)))
    if (away > 2.4 || away < -2.4) continue
    const light = Math.exp(-away * away) * 0.78 * Math.min(1, below * 5) * (1 - (v / arm.long) ** 2.2)
    if (light > out.light) {
      out.light = light
      out.colour = arm.colour
      out.core = 0
    }
  }
}

/** Every character in every shade of every colour, ready to be stamped */
function makeSheet(palette: Palette, light: boolean, cyber: boolean, ratio: number): HTMLCanvasElement {
  const [w, h] = [Math.round(CELL_W * ratio), Math.round(CELL_H * ratio)]
  const sheet = document.createElement('canvas')
  sheet.width = w * SHADES
  sheet.height = h * palette.length
  const ctx = sheet.getContext('2d')!
  ctx.font = `700 ${Math.round(h * 0.98)}px ${GLYPH_FONT}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  const [paper, bright]: Rgb[] = light ? [[255, 255, 255], [20, 22, 30]] : [[8, 6, 14], cyber ? rgb('#ffc2ea') : [255, 255, 255]]
  palette.forEach((colour, row) => {
    for (let i = 0; i < SHADES; i++) {
      const strength = (i + 1) / SHADES
      const shade = strength < 0.7 ? mix(paper, colour, 0.22 + (0.78 * strength) / 0.7) : mix(colour, bright, (strength - 0.7) * (light ? 0.8 : 1.5))
      ctx.fillStyle = `rgb(${shade.map(Math.round).join(' ')})`
      ctx.fillText(RAMP[Math.min(RAMP.length - 1, Math.floor(strength * RAMP.length * 0.999))], (i + 0.5) * w, (row + 0.54) * h)
    }
  })
  return sheet
}

/** A jellyfish of characters that swims across the page, over and over */
export function Jellyfish(): JSX.Element {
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
    const still = wantsStillness()
    let ratio = 0
    let sheet: HTMLCanvasElement | null = null
    let frame = 0
    let last = 0
    const spot = { light: 0, colour: 0, core: 0 }

    const draw = (passed: number): void => {
      const { clientWidth: W, clientHeight: H } = canvas
      if (!W || !H) return
      const now = Math.min(2, window.devicePixelRatio || 1)
      if (ratio !== now || !sheet) {
        ratio = now
        sheet = makeSheet(paletteOf(accent, cyber, light), light, cyber, ratio)
      }
      const [cw, ch] = [Math.round(CELL_W * ratio), Math.round(CELL_H * ratio)]
      const [pw, ph] = [Math.round(W * ratio), Math.round(H * ratio)]
      if (canvas.width !== pw || canvas.height !== ph) {
        canvas.width = pw
        canvas.height = ph
      }
      const size = Math.max(70, Math.min(170, Math.min(W * 0.16, H * 0.21)))
      const s = (swim.current ??= { x: W * 0.24, y: H * 0.5, side: 1, phase: 0.4, time: 0, trip: 0 })

      // A quick squeeze pushes it on, then it opens slowly and glides
      s.time += passed
      s.phase = (s.phase + passed / 3.1) % 1
      const squeeze = s.phase < 0.3 ? Math.sin((s.phase / 0.3) * (Math.PI / 2)) ** 2 : Math.cos(((s.phase - 0.3) / 0.7) * (Math.PI / 2)) ** 2
      const push = Math.exp(-(((s.phase - 0.3) / 0.2) ** 2))
      const turn = Math.sin(s.time * 0.21 + s.trip * 2)
      const angle = s.side * (0.95 + 0.22 * turn)
      const speed = size * (0.16 + 0.55 * push)
      s.x += Math.sin(angle) * speed * passed
      s.y -= Math.cos(angle) * speed * passed
      const far = size * (REACH + 0.6)
      if (s.x > W + far || s.x < -far || s.y < -far) {
        s.trip++
        s.side = s.side === 1 ? -1 : 1
        s.x = s.side === 1 ? -size * 1.1 : W + size * 1.1
        s.y = H * (0.62 + 0.4 * noise(s.trip, 7))
      }

      ctx.clearRect(0, 0, pw, ph)
      const cols = Math.ceil(pw / cw)
      const rows = Math.ceil(ph / ch)
      // Specks that drift in the water
      for (let i = 0; i < 70; i++) {
        const x = Math.floor((((noise(i, 1) + s.time * 0.002 * (0.4 + noise(i, 2))) % 1) + 1) % 1 * cols)
        const y = Math.floor((((noise(i, 3) - s.time * 0.004 * (0.3 + noise(i, 4))) % 1) + 1) % 1 * rows)
        const glow = 0.5 + 0.5 * Math.sin(s.time * (0.5 + noise(i, 5)) + i)
        ctx.drawImage(sheet, Math.floor(glow * 4) * cw, (i % 5) * ch, cw, ch, x * cw, y * ch, cw, ch)
      }

      const [sin, cos] = [Math.sin(angle), Math.cos(angle)]
      // Only the cells around it: the bell on one end, the tips of the arms on the other
      const [tipX, tipY] = [s.x - sin * REACH * size, s.y + cos * REACH * size]
      const pad = 1.35 * size
      const [x0, x1] = [Math.min(s.x, tipX) - pad, Math.max(s.x, tipX) + pad]
      const [y0, y1] = [Math.min(s.y, tipY) - pad, Math.max(s.y, tipY) + pad]
      const [stepX, stepY] = [cw / ratio, ch / ratio]
      const bend = -0.035 * s.side * Math.cos(s.time * 0.21 + s.trip * 2)
      for (let row = Math.max(0, Math.floor(y0 / stepY)); row < Math.min(rows, y1 / stepY); row++) {
        for (let col = Math.max(0, Math.floor(x0 / stepX)); col < Math.min(cols, x1 / stepX); col++) {
          const dx = ((col + 0.5) * stepX - s.x) / size
          const dy = ((row + 0.5) * stepY - s.y) / size
          look(dx * cos + dy * sin, dy * cos - dx * sin, s.time, squeeze, bend, spot)
          const strength = spot.light * (0.86 + 0.28 * noise(col, row, Math.floor(s.time * 5)))
          if (strength < 0.07) continue
          const colour = spot.core > 0.34 + 0.3 * noise(col, row) ? 1 : spot.colour
          ctx.drawImage(sheet, Math.min(SHADES - 1, Math.floor(strength * SHADES)) * cw, colour * ch, cw, ch, col * cw, row * ch, cw, ch)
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
    if (!still) frame = requestAnimationFrame(tick)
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

  return <canvas ref={ref} className="web-jelly" aria-hidden="true" />
}
