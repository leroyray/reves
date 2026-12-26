import { useEffect, useMemo, useRef } from 'react'
import { create } from 'zustand'
import type { RadioPlace } from '@shared/radio'
import { deviceLocation } from '@/modules/home/weatherApi'
import { useAppStore } from '@/store/useAppStore'
import { useAccent, useCyber, wantsStillness } from '@/theme/cyber'
import { createAsciiEarth, type EarthColours } from './asciiEarth'
import { countryName, spotOf } from './countries'
import { angle, between, drawConnection, drawEarth, drawHalo, projector, toLatLon, toVec, type GlobeInk, type LatLon, type View } from './globeDrawing'
import { useRadio, type RadioStatus } from './radioStore'

/** Where this device is. Asked once a globe is shown, and never sent anywhere. */
const useDevice = create<{ spot: LatLon | null; failed: boolean; ask: () => Promise<void> }>((set) => ({
  spot: null,
  failed: false,
  ask: () =>
    deviceLocation().then(
      (spot) => set({ spot, failed: false }),
      () => set({ failed: true })
    )
}))

/** The city chosen by hand, or else the device's own location */
export function useHere(): { here: LatLon | null; place: RadioPlace | null; failed: boolean; ask: () => Promise<void> } {
  const place = useRadio((s) => s.place)
  const { spot, failed, ask } = useDevice()
  useEffect(() => {
    if (!place && !spot && !failed) void ask()
  }, [place, spot, failed, ask])
  return { here: place ?? spot, place, failed: !place && failed, ask }
}

export const STATUS_WORD: Record<RadioStatus, string> = { off: 'Standby', connecting: 'Connecting', playing: 'On air', error: 'No answer' }

const hex = (color: string): number[] => [1, 3, 5].map((i) => parseInt(color.trim().slice(i, i + 2), 16))
function mix(a: string, b: string, share: number): string {
  const to = hex(b)
  return `#${hex(a).map((v, i) => Math.round(v + (to[i] - v) * share).toString(16).padStart(2, '0')).join('')}`
}

/** Shades of the accent colour, or purple, pink, blue and a little yellow in Cyberpunk */
const earthColours = (accent: string, text: string, cyber: boolean): EarthColours =>
  cyber
    ? { sea: '#6f6bff', land: '#ff7cc4', desert: '#ffc98f', ice: '#e4d9ff', city: '#ffd99a', air: '#b18cff', text }
    : { sea: accent, land: mix(accent, text, 0.35), desert: mix(accent, text, 0.6), ice: mix(accent, text, 0.85), city: text, air: accent, text }

const START: LatLon = { lat: 22, lon: 0 }
const MAX_ZOOM = 5
const clampLat = (lat: number): number => Math.max(-80, Math.min(80, lat))

/** You, the station, and the connection between them */
export function Globe({ small = false }: { small?: boolean }): JSX.Element {
  const ref = useRef<HTMLCanvasElement>(null)
  const { here } = useHere()
  const station = useRadio((s) => s.station)
  const status = useRadio((s) => s.status)
  const look = useRadio((s) => s.globeStyle)
  const accent = useAccent()
  const cyber = useCyber()
  const mode = useAppStore((s) => s.config.settings.theme)

  const you = useMemo(() => here && toVec(here), [here?.lat, here?.lon])
  const spot = useMemo(() => station && spotOf(station), [station])
  const there = useMemo(() => spot && toVec(spot), [spot])
  // Everything the drawing loop reads, so that new values do not restart it
  const scene = useRef({ you, there, station, status, look, accent, cyber })
  scene.current = { you, there, station, status, look, accent, cyber }
  const motion = useRef({ center: START, goal: null as LatLon | null, zoom: 1, free: false, dash: 0 })
  const wake = useRef<() => void>(() => {})

  // Turns so that both ends can be seen, or the station when they are too far apart
  useEffect(() => {
    const m = motion.current
    const [a, b] = [you && toLatLon(you), there && toLatLon(there)]
    if (!a && !b) return
    if (a && b) {
      const apart = ((b.lon - a.lon + 540) % 360) - 180
      // Closer to the equator than either end, so that the connection arches over the top
      m.goal = { lat: (a.lat + b.lat) / 4, lon: a.lon + apart * (Math.abs(apart) > 120 ? 0.7 : 0.5) }
    } else m.goal = { lat: (a ?? b)!.lat / 2, lon: (a ?? b)!.lon }
    m.free = false
    if (wantsStillness()) {
      m.center = m.goal
      m.goal = null
    }
    wake.current()
  }, [you, there])

  useEffect(() => wake.current(), [status, look, accent, cyber, mode, station])

  useEffect(() => {
    const canvas = ref.current!
    const ctx = canvas.getContext('2d')!
    let frame = 0
    let pause: ReturnType<typeof setTimeout> | undefined
    let last = 0
    const asciiEarth = createAsciiEarth()

    const view = (): View => {
      const { clientWidth: w, clientHeight: h } = canvas
      const m = motion.current
      return { center: m.center, x: w / 2, y: h / 2, r: (Math.min(w, h) / 2) * (small ? 0.88 : 0.86) * m.zoom }
    }

    const draw = (now: number): void => {
      frame = 0
      const seconds = Math.min(0.1, (now - last) / 1000)
      last = now
      const { clientWidth: width, clientHeight: height } = canvas
      if (width === 0 || height === 0) return
      const m = motion.current
      const s = scene.current
      const still = wantsStillness()

      if (m.goal) {
        const to = toVec(m.goal)
        const next = between(toVec(m.center), to, 1 - Math.exp(-seconds / 0.4))
        m.center = toLatLon(next)
        if (angle(next, to) < 0.002) {
          m.center = m.goal
          m.goal = null
        }
      } else if (!s.there && !m.free && !still) m.center = { lat: m.center.lat, lon: ((m.center.lon + seconds * 5 + 180) % 360) - 180 }
      const live = s.status === 'playing' || s.status === 'connecting'
      if (live) m.dash += seconds * (small ? 8 : 16)

      const ratio = window.devicePixelRatio || 1
      if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
        canvas.width = Math.round(width * ratio)
        canvas.height = Math.round(height * ratio)
      }
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
      ctx.clearRect(0, 0, width, height)
      const style = getComputedStyle(canvas)
      const text = style.getPropertyValue('--fg-primary')
      const ink: GlobeInk = {
        accent: s.accent,
        coast: mix(s.accent, text, 0.45),
        signal: s.cyber ? '#ffd99a' : text,
        label: style.getPropertyValue('--bg-input'),
        edged: s.look === 'ascii'
      }
      const v = view()
      if (s.look === 'ascii') {
        drawHalo(ctx, v, ink)
        asciiEarth(ctx, { view: v, width, height, dpr: ratio, colours: earthColours(s.accent, text, s.cyber), small, time: still ? 0 : now / 1000 })
      } else drawEarth(ctx, v, ink, small)
      const project = projector(v)

      if (s.you && s.there) drawConnection(ctx, v, s.you, s.there, ink, still ? 0 : m.dash, small)
      const label = (lines: string[], x: number, y: number): void => {
        ctx.font = `600 11px ${style.getPropertyValue('--font-mono')}`
        ctx.textBaseline = 'middle'
        const w = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 8
        // Stays inside the picture
        const left = Math.min(x, width - w - 4)
        ctx.globalAlpha = 0.8
        ctx.fillStyle = ink.label
        ctx.fillRect(left - 4, y - 8, w, lines.length * 14 + 2)
        ctx.fillStyle = ink.signal
        lines.forEach((l, i) => {
          ctx.globalAlpha = i === 0 ? 1 : 0.75
          ctx.fillText(l, left, y + i * 14)
        })
        ctx.globalAlpha = 1
      }
      // Keeps both ends readable on top of the characters
      const clear = (x: number, y: number): void => {
        if (!ink.edged) return
        ctx.globalAlpha = 0.7
        ctx.fillStyle = ink.label
        ctx.beginPath()
        ctx.arc(x, y, small ? 6 : 12, 0, Math.PI * 2)
        ctx.fill()
        ctx.globalAlpha = 1
      }
      ctx.strokeStyle = ink.signal
      ctx.lineWidth = 1.5
      if (s.you) {
        const [x, y, depth] = project(s.you)
        if (depth > 0) {
          const a = small ? 3.5 : 6
          clear(x, y)
          ctx.beginPath()
          ctx.moveTo(x, y - a)
          ctx.lineTo(x + a, y + a * 0.8)
          ctx.lineTo(x - a, y + a * 0.8)
          ctx.closePath()
          ctx.stroke()
          if (!small) label(['YOU'], x + 14, y + 1)
        }
      }
      if (s.there) {
        const [x, y, depth] = project(s.there)
        if (depth > 0) {
          const a = small ? 2 : 3.5
          clear(x, y)
          ctx.fillStyle = ink.signal
          ctx.fillRect(x - a, y - a, a * 2, a * 2)
          if (!small) {
            ctx.beginPath()
            for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
              ctx.moveTo(x + dx * 8, y + dy * 8)
              ctx.lineTo(x + dx * 14, y + dy * 14)
            }
            ctx.stroke()
            label([STATUS_WORD[s.status].toUpperCase(), countryName(s.station!.country).toUpperCase()].filter(Boolean), x + 22, y - 7)
          }
        }
      }
      if (!m.goal && !(live && !still) && (s.there || m.free || still)) return
      // Characters take longer to draw, and need fewer pictures a second unless the globe is moving
      if (s.look === 'ascii' && !m.goal && !drag) pause = setTimeout(start, 30)
      else frame = requestAnimationFrame(draw)
    }
    const start = (): void => {
      if (frame) return
      clearTimeout(pause)
      // After a rest, the globe goes on from where it was
      if (performance.now() - last > 100) last = performance.now()
      frame = requestAnimationFrame(draw)
    }
    wake.current = start
    const observer = new ResizeObserver(start)
    observer.observe(canvas)

    /** Whether the last press turned the globe, and so was not a click */
    let turned = false
    let drag: { x: number; y: number; moved: boolean } | null = null
    const down = (e: PointerEvent): void => {
      if (e.button !== 0) return
      canvas.setPointerCapture(e.pointerId)
      turned = false
      drag = { x: e.clientX, y: e.clientY, moved: false }
    }
    const move = (e: PointerEvent): void => {
      const m = motion.current
      if (!drag) return
      const dx = e.clientX - drag.x
      const dy = e.clientY - drag.y
      if (!drag.moved && Math.hypot(dx, dy) < 4) return
      const turn = 57.3 / view().r
      m.center = { lat: clampLat(m.center.lat + dy * turn), lon: m.center.lon - dx * turn }
      m.goal = null
      m.free = true
      turned = true
      drag = { x: e.clientX, y: e.clientY, moved: true }
      start()
    }
    const up = (): void => {
      drag = null
    }
    const click = (e: MouseEvent): void => {
      if (turned) e.stopPropagation()
    }
    const wheel = (e: WheelEvent): void => {
      e.preventDefault()
      const m = motion.current
      m.zoom = Math.max(1, Math.min(MAX_ZOOM, m.zoom * Math.exp(-e.deltaY / 500)))
      start()
    }
    canvas.addEventListener('pointerdown', down)
    canvas.addEventListener('pointermove', move)
    canvas.addEventListener('pointerup', up)
    canvas.addEventListener('pointercancel', up)
    canvas.addEventListener('click', click)
    canvas.addEventListener('wheel', wheel, { passive: false })
    return () => {
      // The other listeners go with the canvas
      observer.disconnect()
      cancelAnimationFrame(frame)
      clearTimeout(pause)
      wake.current = () => {}
    }
  }, [small])

  const where = spot && station ? `${station.name}, ${countryName(station.country)}` : 'no station yet'
  return <canvas ref={ref} role="img" aria-label={`Globe: ${where}`} className="ra-globe" data-small={small} />
}
