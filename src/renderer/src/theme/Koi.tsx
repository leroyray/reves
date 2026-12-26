import { useEffect, useRef } from 'react'
import { GLYPH_FONT, GLYPHS, glyphColor, noise, wantsStillness } from './cyber'

/** How solid the koi is at a point, 0 to 1. x and y are measured in banner heights from the middle. */
function koi(x: number, y: number, t: number): number {
  x *= 0.92
  y -= Math.sin(t * 1.6 - x * 5) * 0.045 * (x + 0.7) + 0.02
  const u = (x + 0.62) / 0.98
  let v = 0
  if (u > 0 && u < 1) {
    const h = 0.235 * Math.sin(Math.PI * u ** 0.72) ** 0.8 * (1 - u * 0.28) + 0.012
    v = Math.max(0, 1 - (y / h) ** 2) * (0.62 + 0.38 * Math.sin(u * 9 + 1)) + (Math.abs(y) < h ? 0.18 : 0)
  }
  if (u >= 0.93 && u < 1.36) {
    const k = (u - 0.93) / 0.43
    const a = Math.abs(y)
    if (a < 0.03 + k * 0.3 && a > k * k * 0.19) v = Math.max(v, 0.75 - k * 0.5)
  }
  for (const [cx, cy, length] of [[-0.3, 0.15, 0.27], [0.02, 0.12, 0.15]]) {
    const dx = x - cx
    const dy = Math.abs(y) - cy
    const along = dx * Math.cos(1) + dy * Math.sin(1)
    const across = dy * Math.cos(1) - dx * Math.sin(1)
    if (along > 0 && along < length && Math.abs(across) < 0.02 + along * 0.42) v = Math.max(v, 0.62 - along * 1.4)
  }
  return v
}

/** A koi made of characters, swimming in place. An optional banner of the Cyberpunk theme. */
export function Koi(): JSX.Element {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current!
    const ctx = canvas.getContext('2d')!
    let visible = true
    const draw = (t: number): void => {
      const { clientWidth: W, clientHeight: H } = canvas
      if (!W || !H) return
      const ratio = Math.min(2, window.devicePixelRatio || 1)
      if (canvas.width !== Math.round(W * ratio) || canvas.height !== Math.round(H * ratio)) {
        canvas.width = Math.round(W * ratio)
        canvas.height = Math.round(H * ratio)
      }
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
      ctx.clearRect(0, 0, W, H)
      const cell = 9
      const step = cell * 0.68
      ctx.font = `700 ${cell + 1}px ${GLYPH_FONT}`
      ctx.textBaseline = 'top'
      // The fish only fills the middle, so the empty water on both sides is skipped
      const from = Math.max(0, Math.floor((W / 2 - H * 0.8) / step))
      const to = Math.min(W / step, (W / 2 + H * 0.9) / step)
      for (let row = 0; row * cell < H; row++) {
        for (let col = from; col < to; col++) {
          const chance = noise(col, row)
          const v = Math.min(1, koi(((col + 0.5) * step - W / 2) / H, ((row + 0.5) * cell) / H - 0.46, t) * (0.82 + chance * 0.36))
          if (v <= 0.05) continue
          const jitter = Math.round((noise(col, row, Math.floor(t * 4 + chance * 8)) - 0.5) * 3)
          ctx.fillStyle = glyphColor(v, chance)
          ctx.fillText(GLYPHS[Math.max(1, Math.min(14, Math.round(v * 14) + jitter))], col * step, row * cell)
        }
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.globalCompositeOperation = 'lighter'
      ctx.globalAlpha = 0.6
      ctx.filter = `blur(${6 * ratio}px)`
      ctx.drawImage(canvas, 0, 0)
      ctx.filter = 'none'
      ctx.globalAlpha = 1
      ctx.globalCompositeOperation = 'source-over'
    }
    const still = wantsStillness()
    const now = (): number => (still ? 2.4 : performance.now() / 1000)
    const resize = new ResizeObserver(() => draw(now()))
    resize.observe(canvas)
    const seen = new IntersectionObserver(([e]) => (visible = e.isIntersecting))
    seen.observe(canvas)
    const timer = still ? undefined : setInterval(() => visible && !document.hidden && draw(now()), 85)
    return () => {
      clearInterval(timer)
      resize.disconnect()
      seen.disconnect()
    }
  }, [])
  return <canvas ref={ref} className="cy-koi" aria-hidden="true" />
}
