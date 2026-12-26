import { useEffect, useRef } from 'react'
import { GLYPH_FONT, GLYPHS, glyphColor, noise, useCyber } from '@/theme/cyber'
import { getAnalyser, usePlayer } from './playerStore'

const LOW = 20
const HIGH = 20_000
/** Loudness range drawn, in decibels, after the tilt */
const FLOOR = -84
const TOP = -22
/** Music gets quieter towards the treble. Equalizers lift it by this much per octave, so both ends can be read. */
const TILT = 4.5

// Both players can be on screen at once; the sound is analysed once per frame for the two of them
let bins = new Float32Array(0)
let readAt = -1
function readBins(analyser: AnalyserNode, now: number): Float32Array {
  if (bins.length !== analyser.frequencyBinCount) bins = new Float32Array(analyser.frequencyBinCount)
  if (readAt !== now) analyser.getFloatFrequencyData(bins)
  readAt = now
  return bins
}

/** Heights from 0 to 1 for each step across the picture */
function measure(data: Float32Array, hzPerBin: number, volume: number, target: Float32Array): void {
  const steps = target.length
  // The picture follows the music rather than the volume knob, except when it is silent
  const gain = volume > 0 ? -20 * Math.log10(volume) : -Infinity
  for (let i = 0; i < steps; i++) {
    const hz = LOW * (HIGH / LOW) ** (i / (steps - 1))
    const next = LOW * (HIGH / LOW) ** ((i + 1) / (steps - 1))
    const from = hz / hzPerBin
    const to = next / hzPerBin
    let db = -Infinity
    if (to - from < 1) {
      // Bass: several steps share one bin, so ease from each bin to the next
      const k = Math.min(Math.floor(from), data.length - 2)
      const t = (1 - Math.cos((from - k) * Math.PI)) / 2
      db = Math.max(data[k], -200) * (1 - t) + Math.max(data[k + 1], -200) * t
    } else {
      for (let k = Math.floor(from); k < to && k < data.length; k++) db = Math.max(db, data[k])
    }
    const level = (db + gain + TILT * Math.log2(hz / 1000) - FLOOR) / (TOP - FLOOR)
    target[i] = Math.max(0, Math.min(1, level || 0))
  }
}

/** The Cyberpunk look: columns of characters, brighter towards the top */
function drawGlyphs(ctx: CanvasRenderingContext2D, levels: Float32Array, width: number, height: number, large: boolean, now: number): void {
  const cell = large ? 8 : 5
  const step = cell * 0.72
  const columns = Math.floor(width / step)
  ctx.font = `700 ${cell + 1}px ${GLYPH_FONT}`
  ctx.textBaseline = 'bottom'
  for (let c = 0; c < columns; c++) {
    let level = 0
    const end = Math.max(1, Math.ceil(((c + 1) / columns) * levels.length))
    for (let i = Math.floor((c / columns) * levels.length); i < end; i++) level = Math.max(level, levels[i])
    for (let y = 0; y < Math.max(cell * 0.5, level * (height - 2)); y += cell) {
      const chance = noise(c, y)
      const strength = Math.min(1, (0.3 + (y / height) * 0.9) * (0.82 + chance * 0.36))
      const jitter = Math.round((noise(c, y, Math.floor(now / 160 + chance * 8)) - 0.5) * 3)
      ctx.fillStyle = glyphColor(level > 0.004 ? strength : 0.1, chance)
      ctx.fillText(GLYPHS[Math.max(1, Math.min(14, Math.round(strength * 14) + jitter))], c * step, height - y)
    }
  }
}

/** A live picture of what is playing: bass on the left, treble on the right */
export function Spectrum({ large = false }: { large?: boolean }): JSX.Element {
  const ref = useRef<HTMLCanvasElement>(null)
  const playing = usePlayer((s) => s.playing)
  const cyber = useCyber()
  const wake = useRef<() => void>()

  useEffect(() => {
    const canvas = ref.current!
    const ctx = canvas.getContext('2d')!
    let levels = new Float32Array(0)
    let target = new Float32Array(0)
    let frame = 0
    let last = 0

    const draw = (now: number): void => {
      frame = 0
      const seconds = Math.min(0.1, (now - last) / 1000)
      last = now
      const { clientWidth: width, clientHeight: height } = canvas
      if (width === 0) return
      const ratio = window.devicePixelRatio || 1
      if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
        canvas.width = Math.round(width * ratio)
        canvas.height = Math.round(height * ratio)
      }
      const steps = Math.max(2, Math.round(width / 1.5))
      if (levels.length !== steps) {
        levels = new Float32Array(steps)
        target = new Float32Array(steps)
      }

      const { playing, volume, muted } = usePlayer.getState()
      const analyser = getAnalyser()
      if (playing && analyser) {
        measure(readBins(analyser, now), analyser.context.sampleRate / analyser.fftSize, muted ? 0 : volume, target)
      } else target.fill(0)
      // Rises quickly and falls gently, whatever the screen's refresh rate
      const rise = 1 - Math.exp(-seconds / 0.025)
      const fall = 1 - Math.exp(-seconds / 0.14)
      let peak = 0
      for (let i = 0; i < steps; i++) {
        levels[i] += (target[i] - levels[i]) * (target[i] > levels[i] ? rise : fall)
        peak = Math.max(peak, levels[i])
      }

      const style = getComputedStyle(canvas)
      const base = height - 1
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
      ctx.clearRect(0, 0, width, height)
      if (cyber) {
        drawGlyphs(ctx, levels, width, height, large, now)
        if (playing || peak > 0.004) frame = requestAnimationFrame(draw)
        return
      }
      ctx.lineWidth = 1
      ctx.strokeStyle = style.getPropertyValue('--border-strong')
      ctx.beginPath()
      ctx.moveTo(0, base + 0.5)
      ctx.lineTo(width, base + 0.5)
      ctx.stroke()
      if (peak > 0.004) {
        const shape = new Path2D()
        for (let i = 0; i < steps; i++) shape.lineTo((i / (steps - 1)) * width, base - levels[i] * (base - 2))
        const area = new Path2D(shape)
        area.lineTo(width, base)
        area.lineTo(0, base)
        ctx.fillStyle = ctx.strokeStyle = style.color
        ctx.globalAlpha = 0.28
        ctx.fill(area)
        ctx.globalAlpha = 0.9
        ctx.stroke(shape)
        ctx.globalAlpha = 1
      }
      // Rests once the music has stopped and the picture has settled
      if (playing || peak > 0.004) frame = requestAnimationFrame(draw)
    }

    const start = (): void => {
      if (frame) return
      last = performance.now()
      frame = requestAnimationFrame(draw)
    }
    wake.current = start
    const observer = new ResizeObserver(start)
    observer.observe(canvas)
    return () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
      wake.current = undefined
    }
  }, [cyber, large])

  useEffect(() => wake.current?.(), [playing])

  return <canvas ref={ref} aria-hidden="true" className="mu-spectrum" data-large={large} />
}
