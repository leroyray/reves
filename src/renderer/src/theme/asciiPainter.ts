import { GLYPH_FONT, GLYPHS } from './cyber'

type Rgb = [number, number, number]

/** Dark to light: ink, purple, blue-violet, pink, pale pink, cream */
const STOPS: Array<[at: number, color: Rgb]> = [
  [0, [9, 5, 20]],
  [0.22, [66, 30, 128]],
  [0.42, [124, 96, 232]],
  [0.64, [240, 108, 190]],
  [0.85, [255, 192, 228]],
  [1, [255, 246, 226]]
]
const GRADE = new Uint8ClampedArray(256 * 3)
for (let i = 0; i < 256; i++) {
  const v = i / 255
  const k = Math.max(1, STOPS.findIndex(([at]) => at >= v))
  const [from, a] = STOPS[k - 1]
  const [to, b] = STOPS[k]
  for (let c = 0; c < 3; c++) GRADE[i * 3 + c] = a[c] + ((b[c] - a[c]) * (v - from)) / (to - from)
}

/** Recolours pixels in place. Bright warm parts keep some yellow and blue parts some blue, so pictures stay recognisable. */
function grade(px: Uint8ClampedArray, low: number, high: number, lift: number, top: number, natural: number): void {
  const scale = (255 * top) / Math.max(1, high - low)
  for (let i = 0; i < px.length; i += 4) {
    const [r, g, b] = [px[i], px[i + 1], px[i + 2]]
    const lum = Math.max(0, Math.min(255 * top, (0.3 * r + 0.59 * g + 0.11 * b - low) * scale))
    const at = Math.round(lum) * 3
    const warm = Math.max(0, Math.min(0.6, (Math.min(r, g) - b) / 130)) * (lum / 255)
    const cold = Math.max(0, Math.min(0.45, (b - r) / 200))
    const rest = 1 - warm - cold
    px[i] = (GRADE[at] * rest + 255 * warm + 122 * cold * (0.4 + lum / 255)) * lift * (1 - natural) + r * natural
    px[i + 1] = (GRADE[at + 1] * rest + 206 * warm + 138 * cold * (0.4 + lum / 255)) * lift * (1 - natural) + g * natural
    px[i + 2] = (GRADE[at + 2] * rest + 128 * warm + 255 * cold * (0.4 + lum / 255)) * lift * (1 - natural) + b * natural
  }
}

const sheets = new Map<string, HTMLCanvasElement>()
/** Every character side by side in white, so that thousands can be stamped quickly */
function glyphSheet(w: number, h: number): HTMLCanvasElement {
  const key = `${w}x${h}`
  let sheet = sheets.get(key)
  if (!sheet) {
    sheet = document.createElement('canvas')
    sheet.width = w * GLYPHS.length
    sheet.height = h
    const ctx = sheet.getContext('2d')!
    ctx.fillStyle = '#fff'
    ctx.font = `700 ${Math.round(h * 1.12)}px ${GLYPH_FONT}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ;[...GLYPHS].forEach((g, i) => {
      ctx.save()
      ctx.beginPath()
      ctx.rect(i * w, 0, w, h)
      ctx.clip()
      ctx.fillText(g, (i + 0.5) * w, h * 0.54)
      ctx.restore()
    })
    sheets.set(key, sheet)
  }
  return sheet
}

function scratch(): CanvasRenderingContext2D {
  return document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
}

export interface PaintOptions {
  /** Height of a character in pixels */
  cell: number
  /** Vertical focus of the cropped picture in percent, like object-position */
  position?: number
  /** Smallest brightness range that is stretched to the full palette. Higher keeps flat pictures calm. */
  minRange?: number
  /** How far up the palette the brightest parts go, 0 to 1. Lower keeps text on top readable. */
  top?: number
  /** Opacity of the picture behind the characters */
  under?: number
  /** Opacity of the characters */
  ink?: number
  /** Strength of the soft glow laid over everything */
  bloom?: number
  /** How much of the picture's own colour survives the recolouring, 0 to 1 */
  natural?: number
}

/**
 * Returns a painter that redraws a picture as coloured characters over a dimmed, recoloured copy of it.
 * The painter returns false when the picture may not be read, such as one from a website that forbids it.
 */
export function createAsciiPainter(canvas: HTMLCanvasElement): (
  source: CanvasImageSource,
  sourceWidth: number,
  sourceHeight: number,
  options: PaintOptions
) => boolean {
  const ctx = canvas.getContext('2d')!
  const cells = scratch()
  const under = scratch()
  let low = -1
  let high = -1

  return (source, sw, sh, { cell, position = 50, minRange = 90, top = 0.88, under: behind = 0.46, ink = 1, bloom = 0.14, natural = 0 }) => {
    const { clientWidth, clientHeight } = canvas
    if (!clientWidth || !clientHeight || !sw || !sh) return true
    const ratio = Math.min(2, window.devicePixelRatio || 1)
    const W = Math.round(clientWidth * ratio)
    const H = Math.round(clientHeight * ratio)
    if (canvas.width !== W || canvas.height !== H) {
      canvas.width = W
      canvas.height = H
    }
    const ch = Math.max(4, Math.round(cell * ratio))
    const cw = Math.max(3, Math.round(cell * 0.62 * ratio))
    const cols = Math.ceil(W / cw)
    const rows = Math.ceil(H / ch)

    // The same crop as object-fit: cover
    const zoom = Math.max(W / sw, H / sh)
    const cropW = W / zoom
    const cropH = H / zoom
    const cropX = (sw - cropW) / 2
    const cropY = ((sh - cropH) * position) / 100

    const read = (to: CanvasRenderingContext2D, w: number, h: number, dw: number, dh: number): ImageData => {
      if (to.canvas.width !== w || to.canvas.height !== h) {
        to.canvas.width = w
        to.canvas.height = h
      }
      to.imageSmoothingQuality = 'medium'
      to.fillStyle = '#07050d'
      to.fillRect(0, 0, w, h)
      to.drawImage(source, cropX, cropY, cropW, cropH, 0, 0, dw, dh)
      return to.getImageData(0, 0, w, h)
    }
    const underW = Math.min(560, Math.ceil(W / 2))
    const underH = Math.max(1, Math.round((underW * H) / W))
    let small: ImageData
    let large: ImageData
    try {
      small = read(cells, cols, rows, W / cw, H / ch)
      large = read(under, underW, underH, underW, underH)
    } catch {
      return false
    }

    // Stretch the picture's own range over the palette, easing between frames so that it never flickers
    const px = small.data
    const lums = new Float32Array(cols * rows)
    for (let i = 0; i < lums.length; i++) lums[i] = 0.3 * px[i * 4] + 0.59 * px[i * 4 + 1] + 0.11 * px[i * 4 + 2]
    const sorted = lums.slice().sort()
    let lo = sorted[Math.floor(sorted.length * 0.03)]
    let hi = sorted[Math.floor(sorted.length * 0.98)]
    if (hi - lo < minRange) {
      const middle = (hi + lo) / 2
      lo = Math.max(0, middle - minRange / 2)
      hi = lo + minRange
    }
    low = low < 0 ? lo : low + (lo - low) * 0.15
    high = high < 0 ? hi : high + (hi - high) * 0.15

    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.globalCompositeOperation = 'source-over'
    ctx.globalAlpha = 1
    ctx.clearRect(0, 0, W, H)
    const sheet = glyphSheet(cw, ch)
    const steps = GLYPHS.length - 1
    for (let i = 0; i < lums.length; i++) {
      const v = Math.max(0, Math.min(1, (lums[i] - low) / (high - low)))
      const g = Math.round(v * top * steps)
      if (g > 0) ctx.drawImage(sheet, g * cw, 0, cw, ch, (i % cols) * cw, Math.floor(i / cols) * ch, cw, ch)
    }
    grade(px, low, high, 1.18, top, natural)
    cells.putImageData(small, 0, 0)
    grade(large.data, low, high, 1, top, natural)
    under.putImageData(large, 0, 0)

    // Colour the characters, then slide the picture in behind them
    ctx.globalCompositeOperation = 'source-in'
    ctx.imageSmoothingEnabled = false
    ctx.globalAlpha = ink
    ctx.drawImage(cells.canvas, 0, 0, cols * cw, rows * ch)
    ctx.imageSmoothingEnabled = true
    ctx.globalCompositeOperation = 'destination-over'
    ctx.globalAlpha = behind
    ctx.drawImage(under.canvas, 0, 0, W, H)
    ctx.globalAlpha = 1
    ctx.fillStyle = '#07050d'
    ctx.fillRect(0, 0, W, H)
    // Bloom: the coarse colours, smoothed over everything
    ctx.globalCompositeOperation = 'lighter'
    ctx.globalAlpha = bloom
    ctx.drawImage(cells.canvas, 0, 0, cols * cw, rows * ch)
    ctx.globalAlpha = 1
    ctx.globalCompositeOperation = 'source-over'
    return true
  }
}

const TYPES: Record<string, string> = { gif: 'image/gif', webp: 'image/webp', png: 'image/png', avif: 'image/avif' }

/** Plays the frames of an animated picture into `show`, which owns each frame until the next. Returns a stop function. */
export function playFrames(url: string, show: (frame: VideoFrame) => void, isVisible: () => boolean): () => void {
  let stopped = false
  const control = new AbortController()
  const type = TYPES[decodeURIComponent(url).match(/\.(\w+)(?:[?#].*)?$/)?.[1]?.toLowerCase() ?? '']
  const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

  const run = async (): Promise<void> => {
    if (!type || !('ImageDecoder' in window) || !(await ImageDecoder.isTypeSupported(type))) return
    const res = await fetch(url, { signal: control.signal })
    if (!res.ok) return
    const decoder = new ImageDecoder({ data: await res.arrayBuffer(), type })
    try {
      await decoder.tracks.ready
      await decoder.completed
      const count = decoder.tracks.selectedTrack?.frameCount ?? 1
      if (count < 2) return
      let owed = 0
      for (let i = 0; !stopped; i = (i + 1) % count) {
        while (!stopped && (document.hidden || !isVisible())) await wait(250)
        const began = performance.now()
        const { image } = await decoder.decode({ frameIndex: i })
        owed += Math.max(20, (image.duration ?? 100_000) / 1000)
        // About 14 pictures a second is plenty; frames in between are skipped but keep their time
        if (stopped || owed < 70) image.close()
        else {
          show(image)
          await wait(Math.max(8, owed - (performance.now() - began)))
          owed = 0
        }
      }
    } finally {
      decoder.close()
    }
  }
  run().catch(() => {}) // The still picture stays
  return () => {
    stopped = true
    control.abort()
  }
}
