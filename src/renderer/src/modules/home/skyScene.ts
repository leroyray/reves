/** Draws a live sky on a canvas: sun and moon on their real paths, clouds, rain, snow, fog and lightning. */

export interface SkyState {
  /** WMO weather code */
  code: number
  isDay: boolean
  /** 0 at sunrise, 1 at sunset; by night 0 at sunset, 1 at the next sunrise */
  progress: number
  /** 0 to 100 */
  cloudCover: number
  /** m/s */
  wind: number
  /** 0 new moon, 0.5 full moon */
  moonPhase: number
}

type Rgb = [number, number, number]
const mix = (a: Rgb, b: Rgb, t: number): Rgb => a.map((v, i) => Math.round(v + (b[i] - v) * t)) as Rgb
const css = (c: Rgb, alpha = 1): string => `rgba(${c[0]},${c[1]},${c[2]},${alpha})`

const DAY: [Rgb, Rgb] = [[36, 104, 190], [142, 196, 236]]
const TWILIGHT: [Rgb, Rgb] = [[62, 58, 118], [240, 150, 104]]
const NIGHT: [Rgb, Rgb] = [[8, 13, 34], [34, 48, 88]]
const GREY_DAY: [Rgb, Rgb] = [[84, 98, 116], [150, 162, 174]]
const GREY_NIGHT: [Rgb, Rgb] = [[14, 18, 30], [44, 52, 70]]

export const isRain = (c: number): boolean => (c >= 51 && c <= 67) || (c >= 80 && c <= 82) || c >= 95
export const isSnow = (c: number): boolean => (c >= 71 && c <= 77) || c === 85 || c === 86
const isFog = (c: number): boolean => c === 45 || c === 48

export function moonPhaseAt(date: Date): number {
  const days = (date.getTime() - Date.UTC(2000, 0, 6, 18, 14)) / 86_400_000
  return (((days / 29.530588853) % 1) + 1) % 1
}

/** Repeatable random numbers, so the clouds and stars do not jump between draws */
function seeded(seed: number): () => number {
  let s = seed
  return () => {
    s = (s * 16807) % 2147483647
    return s / 2147483647
  }
}

function makeCloud(seed: number, tint: Rgb): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = 420
  c.height = 190
  const g = c.getContext('2d')!
  const rand = seeded(seed)
  for (let i = 0; i < 46; i++) {
    const t = rand()
    const x = 60 + t * 300
    const lift = Math.sin(t * Math.PI)
    const r = 18 + rand() * 34 * (0.45 + lift)
    const y = 138 - rand() * 74 * lift
    const light = mix(tint, [255, 255, 255], Math.max(0, (138 - y) / 74) * 0.35)
    const blob = g.createRadialGradient(x, y - r * 0.2, 0, x, y, r)
    blob.addColorStop(0, css(light, 0.42))
    blob.addColorStop(0.55, css(light, 0.2))
    blob.addColorStop(1, css(light, 0))
    g.fillStyle = blob
    g.fillRect(x - r, y - r, r * 2, r * 2)
  }
  return c
}

export function startSky(canvas: HTMLCanvasElement, sky: SkyState): () => void {
  const ctx = canvas.getContext('2d')
  if (!ctx) return () => {}
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches

  const wet = isRain(sky.code)
  const snowy = isSnow(sky.code)
  const foggy = isFog(sky.code)
  const storm = sky.code >= 95
  const cover = wet || snowy ? Math.max(75, sky.cloudCover) : sky.code === 0 ? Math.min(12, sky.cloudCover) : sky.cloudCover
  const grey = wet || snowy || foggy ? 0.9 : Math.max(0, (cover - 55) / 45) * 0.8

  // Close to sunrise and sunset the sky turns warm
  const edge = Math.min(sky.progress, 1 - sky.progress)
  const warm = Math.max(0, 1 - edge / 0.1) * (sky.isDay ? 1 : 0.55)
  const clear = sky.isDay ? DAY : NIGHT
  const dull = sky.isDay ? GREY_DAY : GREY_NIGHT
  const top = mix(mix(clear[0], TWILIGHT[0], warm), dull[0], grey)
  const bottom = mix(mix(clear[1], TWILIGHT[1], warm), dull[1], grey)

  const rand = seeded(77)
  const stars = Array.from({ length: 110 }, () => [rand(), rand() * 0.85, 0.4 + rand() * 1.1, rand() * 6.3])
  const tint: Rgb = sky.isDay ? mix([244, 247, 252], [132, 142, 156], grey) : mix([70, 84, 124], [48, 56, 74], grey)
  const sprites = [11, 29, 53].map((s) => makeCloud(s, tint))
  const clouds = Array.from({ length: Math.round(cover / 9) }, (_, i) => ({
    x: rand() * 1.4 - 0.2,
    y: rand() * (cover > 60 ? 0.6 : 0.5) - 0.06,
    scale: 0.55 + rand() * 0.75,
    speed: 0.5 + rand() * 0.8,
    sprite: sprites[i % 3]
  }))
  const drops = Array.from({ length: wet ? (sky.code >= 63 && sky.code !== 80 ? 150 : 80) : snowy ? 90 : 0 }, () => [
    rand(),
    rand(),
    0.6 + rand() * 0.8,
    rand() * 6.3
  ])
  let flashAt = 3 + Math.random() * 5

  const draw = (t: number): void => {
    const ratio = Math.min(2, window.devicePixelRatio || 1)
    const w = canvas.clientWidth
    const h = canvas.clientHeight
    if (!w || !h) return
    if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
      canvas.width = Math.round(w * ratio)
      canvas.height = Math.round(h * ratio)
    }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
    const back = ctx.createLinearGradient(0, 0, 0, h)
    back.addColorStop(0, css(top))
    back.addColorStop(1, css(bottom))
    ctx.fillStyle = back
    ctx.fillRect(0, 0, w, h)

    if (!sky.isDay && grey < 0.7) {
      for (const [x, y, r, p] of stars) {
        ctx.globalAlpha = (0.45 + 0.4 * Math.sin(t * 1.3 + p)) * (1 - grey) * (1 - warm)
        ctx.fillStyle = '#fff'
        ctx.beginPath()
        ctx.arc(x * w, y * h, r * 0.8, 0, 7)
        ctx.fill()
      }
      ctx.globalAlpha = 1
    }

    // Sun or moon, travelling left to right along an arc,
    // kept to the right half so it never sits behind the temperature
    const bx = w * (0.52 + 0.38 * sky.progress)
    const by = h * (0.74 - 0.5 * Math.sin(Math.PI * Math.max(0, Math.min(1, sky.progress))))
    const size = Math.min(w, h)
    ctx.globalAlpha = 1 - grey * 0.85
    if (sky.isDay) {
      const core: Rgb = mix([255, 244, 206], [255, 190, 120], warm)
      const glow = ctx.createRadialGradient(bx, by, 0, bx, by, size * 0.85)
      glow.addColorStop(0, css(core, 0.85 + 0.05 * Math.sin(t * 0.8)))
      glow.addColorStop(0.12, css(core, 0.5))
      glow.addColorStop(0.4, css(core, 0.14))
      glow.addColorStop(1, css(core, 0))
      ctx.fillStyle = glow
      ctx.fillRect(0, 0, w, h)
      ctx.fillStyle = css(mix(core, [255, 255, 255], 0.5))
      ctx.beginPath()
      ctx.arc(bx, by, size * 0.075, 0, 7)
      ctx.fill()
    } else {
      const r = size * 0.085
      const glow = ctx.createRadialGradient(bx, by, r * 0.6, bx, by, r * 5)
      glow.addColorStop(0, 'rgba(206,218,255,0.32)')
      glow.addColorStop(1, 'rgba(206,218,255,0)')
      ctx.fillStyle = glow
      ctx.fillRect(0, 0, w, h)
      ctx.fillStyle = 'rgba(150,164,204,0.22)'
      ctx.beginPath()
      ctx.arc(bx, by, r, 0, 7)
      ctx.fill()
      // The lit part: half a disc, closed by an ellipse that follows the phase
      const waxing = sky.moonPhase < 0.5
      const bulge = Math.cos(sky.moonPhase * 2 * Math.PI) * r
      const side = waxing ? 1 : -1
      ctx.fillStyle = '#eef1fb'
      ctx.beginPath()
      ctx.arc(bx, by, r, -Math.PI / 2, Math.PI / 2, !waxing)
      ctx.ellipse(bx, by, Math.abs(bulge), r, 0, Math.PI / 2, -Math.PI / 2, side * bulge > 0)
      ctx.fill()
    }
    ctx.globalAlpha = 1

    const drift = (0.004 + sky.wind * 0.0012) * t
    for (const c of clouds) {
      const cw = 420 * c.scale * Math.max(0.6, w / 520)
      const ch = cw * 0.45
      const span = w + cw * 1.2
      const x = ((((c.x * w + drift * c.speed * w) % span) + span) % span) - cw * 1.1
      ctx.drawImage(c.sprite, x, c.y * h, cw, ch)
    }

    if (foggy) {
      for (let i = 0; i < 4; i++) {
        const y = h * (0.35 + i * 0.17)
        const band = ctx.createLinearGradient(0, y - h * 0.16, 0, y + h * 0.16)
        const a = 0.2 + 0.06 * Math.sin(t * 0.4 + i * 1.7)
        const fog: Rgb = sky.isDay ? [226, 230, 236] : [98, 108, 130]
        band.addColorStop(0, css(fog, 0))
        band.addColorStop(0.5, css(fog, a))
        band.addColorStop(1, css(fog, 0))
        ctx.fillStyle = band
        ctx.fillRect(0, y - h * 0.16, w, h * 0.32)
      }
    }

    if (wet) {
      const slant = Math.min(0.35, sky.wind * 0.02)
      ctx.strokeStyle = 'rgba(208,222,240,0.5)'
      ctx.lineWidth = 1
      ctx.beginPath()
      for (const [x, y, v] of drops) {
        const py = ((y + t * v * 1.1) % 1.1) * h
        const px = (((x + slant * (py / h)) % 1) + 1) % 1
        ctx.moveTo(px * w, py)
        ctx.lineTo(px * w - slant * 12, py - 11 * v)
      }
      ctx.stroke()
    } else if (snowy) {
      ctx.fillStyle = 'rgba(255,255,255,0.85)'
      for (const [x, y, v, p] of drops) {
        const py = ((y + t * v * 0.09) % 1.05) * h
        const px = (x + 0.015 * Math.sin(t * 0.9 + p) + t * sky.wind * 0.002) % 1
        ctx.beginPath()
        ctx.arc(px * w, py, 1.1 * v + 0.4, 0, 7)
        ctx.fill()
      }
    }

    // A single soft flash, seconds apart, so it never strobes
    if (storm && !still && t > flashAt) {
      const age = t - flashAt
      ctx.fillStyle = `rgba(226,232,255,${Math.max(0, 0.32 - age * 0.7)})`
      ctx.fillRect(0, 0, w, h)
      if (age > 0.5) flashAt = t + 6 + Math.random() * 9
    }
  }

  let frame = 0
  let last = 0
  let visible = true
  const start = performance.now()
  const loop = (now: number): void => {
    frame = requestAnimationFrame(loop)
    // 30 frames a second is plenty for a sky
    if (!visible || now - last < 32) return
    last = now
    draw((now - start) / 1000)
  }
  const resize = new ResizeObserver(() => draw(still ? 8 : (performance.now() - start) / 1000))
  resize.observe(canvas)
  const seen = new IntersectionObserver(([e]) => (visible = e.isIntersecting))
  seen.observe(canvas)
  if (!still) frame = requestAnimationFrame(loop)

  return () => {
    cancelAnimationFrame(frame)
    resize.disconnect()
    seen.disconnect()
  }
}
