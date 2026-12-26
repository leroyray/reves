/** The ASCII style of the graph: everything is made of characters, and well-connected notes become black holes. */
import { GLYPH_FONT, noise } from '@/theme/cyber'

const CELL_WIDTH = 4.5
const CELL_HEIGHT = 8
/** From faint to solid */
export const RAMP = ".'-:;=+*oxX&8#@"
const EXTRA = '|/\\'
const GLYPHS = RAMP + EXTRA
const STEPS = 64
const BACKGROUND = [5, 5, 8]

export interface AsciiNode {
  /** Position and radius on screen */
  x: number
  y: number
  radius: number
  light: number
  /** As #rrggbb, like every colour here */
  colour: string
  /** Radius of the black hole on screen, or 0 for an ordinary note */
  hole: number
}
export interface AsciiScene {
  width: number
  height: number
  dpr: number
  nodes: AsciiNode[]
  links: Array<{ x1: number; y1: number; x2: number; y2: number; light: number; colour: string; marked: boolean }>
  /** Colour of the faint characters behind the graph */
  backdrop: string
  /** In seconds. Turns the discs and makes the background flicker. */
  time: number
}

/** How large the black hole of a note with this many notes around it is, in graph units */
export const holeRadius = (members: number): number => (members < 8 ? 0 : Math.min(84, 16 + 3.9 * Math.sqrt(members)))

/** From a dark shade of the colour, through the colour itself, to white */
function colourSteps(colour: string): Uint8Array {
  const base = [1, 3, 5].map((at) => parseInt(colour.slice(at, at + 2), 16))
  const steps = new Uint8Array(STEPS * 3)
  for (let i = 0; i < STEPS; i++) {
    const strength = i / (STEPS - 1)
    const shade = 0.22 + 0.78 * Math.min(1, strength / 0.55)
    const white = Math.max(0, (strength - 0.6) / 0.4) ** 1.3
    for (let c = 0; c < 3; c++) steps[i * 3 + c] = base[c] * shade + (255 - base[c] * shade) * white
  }
  return steps
}

/** Every character as a small mask of how much of each pixel it covers */
export function glyphMasks(width: number, height: number): Uint8Array<ArrayBuffer> {
  const sheet = document.createElement('canvas')
  sheet.width = width * GLYPHS.length
  sheet.height = height
  const ctx = sheet.getContext('2d', { willReadFrequently: true })!
  ctx.font = `bold ${Math.round(height * 0.98)}px ${GLYPH_FONT}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = '#fff'
  for (let i = 0; i < GLYPHS.length; i++) {
    ctx.save()
    ctx.beginPath()
    ctx.rect(i * width, 0, width, height)
    ctx.clip()
    ctx.fillText(GLYPHS[i], (i + 0.5) * width, height * 0.54)
    ctx.restore()
  }
  const { data } = ctx.getImageData(0, 0, sheet.width, height)
  const masks = new Uint8Array(GLYPHS.length * width * height)
  for (let g = 0; g < GLYPHS.length; g++) {
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        masks[(g * height + y) * width + x] = data[(y * sheet.width + g * width + x) * 4 + 3]
      }
    }
  }
  return masks
}

/** Writes characters straight into the picture. Thousands of fillText calls would be far too slow. */
export function createAsciiPainter(): (ctx: CanvasRenderingContext2D, scene: AsciiScene) => void {
  // Every colour in use gets a number, so a cell can remember which one it has
  const numbers = new Map<string, number>()
  const palettes: Uint8Array[] = []
  const numberOf = (colour: string): number => {
    let at = numbers.get(colour)
    if (at === undefined) {
      at = palettes.push(colourSteps(colour)) - 1
      numbers.set(colour, at)
    }
    return at
  }

  let size = ''
  let cw = 0
  let ch = 0
  let cols = 0
  let rows = 0
  let masks = new Uint8Array()
  let image = new ImageData(1, 1)
  let pixels = new Uint32Array()
  let backLight = new Float32Array()
  let backGlyph = new Uint8Array()
  let light = new Float32Array()
  let tone = new Uint8Array()
  /** 1 where only the backdrop has been drawn */
  let behind = new Uint8Array()
  /** A fixed character, or 255 to choose one by brightness */
  let glyph = new Uint8Array()

  const resize = (width: number, height: number, dpr: number): void => {
    size = `${width}x${height}@${dpr}`
    cw = Math.max(3, Math.round(CELL_WIDTH * dpr))
    ch = Math.max(5, Math.round(CELL_HEIGHT * dpr))
    const w = Math.max(1, Math.floor(width * dpr))
    const h = Math.max(1, Math.floor(height * dpr))
    cols = Math.ceil(w / cw)
    rows = Math.ceil(h / ch)
    masks = glyphMasks(cw, ch)
    image = new ImageData(w, h)
    pixels = new Uint32Array(image.data.buffer)
    const cells = cols * rows
    light = new Float32Array(cells)
    tone = new Uint8Array(cells)
    behind = new Uint8Array(cells)
    glyph = new Uint8Array(cells)
    backLight = new Float32Array(cells)
    backGlyph = new Uint8Array(cells)
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c
        const chance = noise(c, r)
        // Faint static that gathers towards the sides
        const side = Math.abs(c / cols - 0.5) * 2
        const drift = 0.5 + 0.5 * Math.sin(c * 0.05 + Math.sin(r * 0.11) * 1.7) * Math.cos(r * 0.07)
        const amount = Math.max(0, side - 0.42) * 1.5 * (0.45 + 0.55 * drift)
        if (chance > 0.9982) {
          backLight[i] = 0.35 + 0.4 * noise(r, c)
          backGlyph[i] = RAMP.indexOf(chance > 0.9991 ? '*' : '+')
        } else if (noise(c, r, 5) < amount) {
          backLight[i] = 0.05 + 0.22 * amount
          backGlyph[i] = chance < 0.5 ? 0 : chance < 0.6 ? 1 : 2
        }
      }
    }
  }

  const add = (i: number, amount: number, kind: number): void => {
    if (amount > light[i] || glyph[i] !== 255) tone[i] = kind
    light[i] = Math.min(1, (glyph[i] === 255 ? light[i] : 0) + amount)
    glyph[i] = 255
  }

  /** Visits the cells around a point, with the distance from it in pixels */
  const around = (x: number, y: number, reach: number, visit: (i: number, dx: number, dy: number) => void): void => {
    const c0 = Math.max(0, Math.floor((x - reach) / cw))
    const c1 = Math.min(cols - 1, Math.floor((x + reach) / cw))
    const r0 = Math.max(0, Math.floor((y - reach) / ch))
    const r1 = Math.min(rows - 1, Math.floor((y + reach) / ch))
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) visit(r * cols + c, (c + 0.5) * cw - x, (r + 0.5) * ch - y)
    }
  }

  const drawLink = (l: AsciiScene['links'][number], dpr: number): void => {
    // Only the part inside the picture, or a long link seen close up would take thousands of steps
    let from = 0
    let to = 1
    const clip = (start: number, delta: number, max: number): void => {
      if (delta === 0) {
        if (start < 0 || start > max) to = -1
        return
      }
      const a = -start / delta
      const b = (max - start) / delta
      from = Math.max(from, Math.min(a, b))
      to = Math.min(to, Math.max(a, b))
    }
    const dx = l.x2 - l.x1
    const dy = l.y2 - l.y1
    clip(l.x1, dx, image.width / dpr)
    clip(l.y1, dy, image.height / dpr)
    if (from >= to) return
    const slope = Math.abs(dy) / (Math.abs(dx) + 0.001)
    const shape = slope < 0.5 ? '-' : slope > 3 ? '|' : dx * dy > 0 ? '\\' : '/'
    const mark = GLYPHS.indexOf(shape)
    const kind = numberOf(l.colour)
    const steps = Math.ceil(Math.max((Math.abs(dx) * dpr) / cw, (Math.abs(dy) * dpr) / ch) * (to - from))
    // Dotted, so the notes stand out where many links meet
    for (let s = 0; s <= steps; s += l.marked ? 1 : 2) {
      const t = from + ((to - from) * s) / Math.max(1, steps)
      const c = Math.floor(((l.x1 + dx * t) * dpr) / cw)
      const r = Math.floor(((l.y1 + dy * t) * dpr) / ch)
      if (c < 0 || r < 0 || c >= cols || r >= rows) continue
      const i = r * cols + c
      if (glyph[i] !== 255 && light[i] >= l.light && !behind[i]) continue
      light[i] = l.light
      behind[i] = 0
      glyph[i] = mark
      tone[i] = kind
    }
  }

  const drawHole = (n: AsciiNode, dpr: number, time: number): void => {
    const R = n.hole * dpr
    const kind = numberOf(n.colour)
    const tilt = -0.22
    const cos = Math.cos(tilt)
    const sin = Math.sin(tilt)
    around(n.x * dpr, n.y * dpr, R * 2.9, (i, dx, dy) => {
      const far = Math.hypot(dx, dy) / R
      const along = (dx * cos + dy * sin) / R
      const across = (dy * cos - dx * sin) / R
      const swirl = 0.82 + 0.18 * Math.sin(Math.atan2(dy, dx) * 5 + far * 7 - time * 1.6)
      // Matter coming towards you looks brighter than matter moving away
      const side = 0.72 + 0.28 * Math.max(-1, Math.min(1, along))
      const edge = Math.max(0, 1 - (along / 2.8) ** 2)
      const disc = Math.min(1, 1.45 * Math.exp(-((across / (0.12 + 0.24 * edge)) ** 2)) * edge * side * swirl)
      const ring = Math.exp(-(((far - 1.05) / 0.2) ** 2)) * (0.75 + 0.25 * side)
      const echo = Math.exp(-(((far - 1.75) / 0.09) ** 2)) * 0.22
      const haze = far > 1 ? 0.3 * Math.exp(-(far - 1) * 1.9) : 0
      const amount = Math.max(disc, ring, echo, haze) * n.light
      if (far < 0.86 && disc < 0.25) {
        light[i] = 0
        glyph[i] = 255
      } else if (amount > 0.05) {
        if (far < 1.3 || disc > 0.3) light[i] = 0
        add(i, amount, kind)
      }
    })
  }

  return (ctx, scene) => {
    const { width, height, dpr, time } = scene
    if (size !== `${width}x${height}@${dpr}`) resize(width, height, dpr)
    // Colours change with the theme. Start over before the numbers outgrow a byte.
    if (palettes.length > 100) {
      numbers.clear()
      palettes.length = 0
    }

    light.set(backLight)
    glyph.set(backGlyph)
    tone.fill(numberOf(scene.backdrop))
    behind.fill(1)
    for (const l of scene.links) drawLink(l, dpr)
    for (const n of scene.nodes) {
      if (n.hole > 0) continue
      const x = n.x * dpr
      const y = n.y * dpr
      const kind = numberOf(n.colour)
      const spread = Math.max(n.radius * 0.6, 2.6) * dpr
      if (x < -spread * 3 || y < -spread * 3 || x > image.width + spread * 3 || y > image.height + spread * 3) continue
      around(x, y, spread * 2.4, (i, dx, dy) => {
        const amount = n.light * Math.exp(-(dx * dx + dy * dy) / (2 * spread * spread))
        if (amount > 0.06) add(i, amount, kind)
      })
      // However small, a note is always at least one clear character
      const c = Math.floor(x / cw)
      const r = Math.floor(y / ch)
      if (c < 0 || r < 0 || c >= cols || r >= rows) continue
      const i = r * cols + c
      if (light[i] < n.light * 0.9) add(i, n.light * 0.9 - light[i], kind)
    }
    for (const n of scene.nodes) if (n.hole > 0) drawHole(n, dpr, time)

    const [bgR, bgG, bgB] = BACKGROUND
    pixels.fill((255 << 24) | (bgB << 16) | (bgG << 8) | bgR)
    const w = image.width
    const h = image.height
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c
        let strength = light[i]
        if (strength < 0.03) continue
        const chance = noise(c, r, 9)
        strength *= 0.93 + 0.07 * Math.sin(time * 1.3 + chance * 6.28)
        const g = glyph[i] !== 255 ? glyph[i] : Math.max(0, Math.min(RAMP.length - 1, Math.round(strength ** 0.85 * (RAMP.length - 1) + (chance - 0.5) * 1.6)))
        const colours = palettes[tone[i]]
        const at = Math.min(STEPS - 1, Math.floor(strength * STEPS)) * 3
        const red = colours[at] - bgR
        const green = colours[at + 1] - bgG
        const blue = colours[at + 2] - bgB
        const x0 = c * cw
        const xEnd = Math.min(cw, w - x0)
        const yEnd = Math.min(ch, h - r * ch)
        for (let y = 0; y < yEnd; y++) {
          let m = (g * ch + y) * cw
          let p = (r * ch + y) * w + x0
          for (let x = 0; x < xEnd; x++, m++, p++) {
            const cover = masks[m]
            if (cover === 0) continue
            const a = cover / 255
            pixels[p] = (255 << 24) | ((bgB + blue * a) << 16) | ((bgG + green * a) << 8) | (bgR + red * a)
          }
        }
      }
    }
    ctx.putImageData(image, 0, 0)
  }
}
