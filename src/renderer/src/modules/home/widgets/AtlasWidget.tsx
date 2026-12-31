import { useEffect, useRef, useState } from 'react'
import { earthColours, mix } from '@/modules/atlas/earthColours'
import { coarseMap, shapeAt, type Country } from '@/modules/atlas/geo'
import { openCountry, useAtlas } from '@/modules/atlas/atlasStore'
import { createAsciiEarth } from '@/modules/radio/asciiEarth'
import { DASH, projector, strokeNeon, toLatLon, trace, type GlobeInk, type LatLon, type View } from '@/modules/radio/globeDrawing'
import { useAppStore } from '@/store/useAppStore'
import { useAccent, useCyber, wantsStillness } from '@/theme/cyber'

const RAD = Math.PI / 180
/** Degrees a second */
const SPIN = 6

/**
 * The Atlas globe in characters, turning. It is drawn this way whichever look the Atlas page has, and
 * turning it moves nothing there. Clicking a country opens that page with the country's card.
 */
export default function AtlasWidget(): JSX.Element {
  const ref = useRef<HTMLCanvasElement>(null)
  const label = useRef<HTMLSpanElement>(null)
  const borders = useAtlas((s) => s.borders)
  const accent = useAccent()
  const cyber = useCyber()
  const look = useRef({ accent, cyber, borders })
  const redraw = useRef(() => {})
  const [hover, setHover] = useState<string | null>(null)

  useEffect(() => {
    look.current = { accent, cyber, borders }
    redraw.current()
  }, [accent, cyber, borders])

  useEffect(() => {
    const canvas = ref.current!
    const ctx = canvas.getContext('2d')!
    const earth = createAsciiEarth()
    const center: LatLon = { lat: 18, lon: -20 }
    let frame = 0
    let spin = 0
    let last = 0
    let onScreen = true
    let pointer: { x: number; y: number } | null = null
    let drag: { x: number; y: number; moved: boolean } | null = null

    const view = (): View => {
      const { clientWidth: w, clientHeight: h } = canvas
      // Room is left for the glow around the globe
      return { center, x: w / 2, y: h / 2, r: (Math.min(w, h) / 2) * 0.84 }
    }
    const countryAt = (px: number, py: number): Country | null => {
      const v = view()
      const right = (px - v.x) / v.r
      const up = (v.y - py) / v.r
      const far = right * right + up * up
      if (far >= 1) return null
      const depth = Math.sqrt(1 - far)
      const [cp, sp, cl, sl] = [Math.cos(center.lat * RAD), Math.sin(center.lat * RAD), Math.cos(center.lon * RAD), Math.sin(center.lon * RAD)]
      const front = depth * cp - up * sp
      return shapeAt(toLatLon([front * cl - right * sl, front * sl + right * cl, depth * sp + up * cp]), look.current.borders)?.country ?? null
    }

    const draw = (): void => {
      frame = 0
      const { clientWidth: width, clientHeight: height } = canvas
      if (!width || !height) return
      const dpr = window.devicePixelRatio || 1
      const [w, h] = [Math.round(width * dpr), Math.round(height * dpr)]
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w
        canvas.height = h
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, width, height)
      const style = getComputedStyle(canvas)
      const text = style.getPropertyValue('--fg-primary').trim()
      const edge = style.getPropertyValue('--bg-input').trim()
      const { accent: tint, cyber: isCyber, borders: kind } = look.current
      const v = view()
      earth(ctx, { view: v, width, height, dpr, colours: earthColours(tint, text, isCyber), evenGlow: true, small: Math.min(width, height) < 320, time: wantsStillness() ? 0 : performance.now() / 1000 })

      // Borders and coasts, except islands too small to see
      const project = projector(v)
      const lines = coarseMap().lines.filter((l) => l.reach * v.r > 1.5 && l.style[kind] !== 'none')
      const ink: GlobeInk = { accent: tint, coast: mix(tint, text, 0.45), signal: text, label: edge, edged: true }
      ctx.lineJoin = 'round'
      for (const [style_, dash] of [['line', []], ['dashed', DASH]] as const) {
        const { front } = trace(lines.filter((l) => l.style[kind] === style_).map((l) => l.points), project)
        ctx.setLineDash(dash as number[])
        strokeNeon(ctx, front, ink, 0.9)
      }
      ctx.setLineDash([])
    }
    const start = (): void => {
      if (!frame) frame = requestAnimationFrame(draw)
    }
    redraw.current = start

    // It turns unless it is being used or scrolled out of sight. Twenty pictures a second are plenty.
    const turn = (time: number): void => {
      spin = requestAnimationFrame(turn)
      if (time - last < 50) return
      const passed = Math.min(time - last, 100)
      last = time
      if (!onScreen || pointer || drag || wantsStillness()) return
      center.lon = ((center.lon + (passed / 1000) * SPIN + 540) % 360) - 180
      start()
    }
    spin = requestAnimationFrame(turn)

    const local = (e: PointerEvent): { x: number; y: number } => {
      const box = canvas.getBoundingClientRect()
      return { x: e.clientX - box.left, y: e.clientY - box.top }
    }
    const turnBy = (across: number, up: number): void => {
      center.lon = ((center.lon - across + 540) % 360) - 180
      center.lat = Math.max(-85, Math.min(85, center.lat + up))
      start()
    }
    const open = (country: Country | null): void => {
      if (country) openCountry(country)
      useAppStore.getState().openModule('atlas')
    }
    const down = (e: PointerEvent): void => {
      if (e.button !== 0) return
      canvas.setPointerCapture(e.pointerId)
      drag = { ...local(e), moved: false }
    }
    const move = (e: PointerEvent): void => {
      const at = local(e)
      pointer = at
      if (drag) {
        const [dx, dy] = [at.x - drag.x, at.y - drag.y]
        if (!drag.moved && Math.hypot(dx, dy) < 4) return
        drag = { ...at, moved: true }
        const degrees = 1 / (view().r * RAD)
        turnBy(dx * degrees, dy * degrees)
      }
      setHover(countryAt(at.x, at.y)?.name ?? null)
      if (label.current) label.current.style.transform = `translate(${Math.max(4, Math.min(at.x + 12, canvas.clientWidth - label.current.offsetWidth - 4))}px, ${at.y + 14}px)`
    }
    const up = (e: PointerEvent): void => {
      const isClick = drag && !drag.moved
      drag = null
      const at = local(e)
      if (!isClick) return
      const country = countryAt(at.x, at.y)
      if (country) open(country)
    }
    const leave = (): void => {
      pointer = null
      setHover(null)
    }
    const cancel = (): void => {
      drag = null
    }
    const key = (e: KeyboardEvent): void => {
      if (e.ctrlKey || e.altKey || e.metaKey) return
      if (e.key === 'ArrowLeft') turnBy(15, 0)
      else if (e.key === 'ArrowRight') turnBy(-15, 0)
      else if (e.key === 'ArrowUp') turnBy(0, 10)
      else if (e.key === 'ArrowDown') turnBy(0, -10)
      else if (e.key === 'Enter') open(null)
      else return
      e.preventDefault()
    }
    canvas.addEventListener('pointerdown', down)
    canvas.addEventListener('pointermove', move)
    canvas.addEventListener('pointerup', up)
    canvas.addEventListener('pointercancel', cancel)
    canvas.addEventListener('pointerleave', leave)
    canvas.addEventListener('keydown', key)
    const themes = new MutationObserver(start)
    themes.observe(document.documentElement, { attributeFilter: ['data-theme'] })
    const resized = new ResizeObserver(start)
    resized.observe(canvas)
    const seen = new IntersectionObserver(([entry]) => (onScreen = entry.isIntersecting))
    seen.observe(canvas)
    return () => {
      cancelAnimationFrame(frame)
      cancelAnimationFrame(spin)
      canvas.removeEventListener('pointerdown', down)
      canvas.removeEventListener('pointermove', move)
      canvas.removeEventListener('pointerup', up)
      canvas.removeEventListener('pointercancel', cancel)
      canvas.removeEventListener('pointerleave', leave)
      canvas.removeEventListener('keydown', key)
      themes.disconnect()
      resized.disconnect()
      seen.disconnect()
    }
  }, [])

  return (
    <>
      <canvas ref={ref} className="hm-globe" data-hover={hover ? '' : undefined} tabIndex={0} role="application" aria-label="The Earth drawn in characters, turning. Arrow keys turn it, Enter opens the Atlas." />
      <span ref={label} className="hm-globe-label" hidden={!hover} aria-hidden="true">{hover}</span>
    </>
  )
}
