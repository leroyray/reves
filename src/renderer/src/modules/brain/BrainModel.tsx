import { useEffect, useRef, useState, type MutableRefObject } from 'react'
import { useCyber, wantsStillness } from '@/theme/cyber'
import { createScene, PARTS, type Colours, type Look, type Scene } from './brainScene'
import { START_CAMERA, useBrain, type Plane } from './brainStore'
import { regionOf } from './regions'
import { transmitterOf } from './transmitters'

export const COLOURS: Record<'dark' | 'light' | 'cyber', Colours> = {
  dark: { base: '#1d2633', edge: '#a9d4ff', glow: '#ffc460', filling: '#4a5c78' },
  light: { base: '#dbe6f5', edge: '#4f7cbd', glow: '#f2a03c', filling: '#f4f8fd', light: true },
  cyber: { base: '#2a1f47', edge: '#cdb2ff', glow: '#ff8ac6', filling: '#6a549e' }
}
/** The ASCII view in Cyberpunk: purple characters, pink highlights and a pale pink glow */
export const ASCII_CYBER: Colours = { ...COLOURS.cyber, edge: '#a970ff', accent: '#ff6fc0', glow: '#ffc2ea' }
/** Where to look from to see each cut */
const VIEWS: Record<Plane, { yaw: number; pitch: number }> = {
  sagittal: { yaw: Math.PI / 2, pitch: 0 },
  horizontal: { yaw: 0, pitch: -Math.PI / 2 },
  coronal: { yaw: 0, pitch: 0 }
}
const DEEP = new Set(PARTS.filter((p) => p.deep).map((p) => p.region))
const clamp = (n: number, low: number, high: number): number => Math.max(low, Math.min(high, n))

export interface ModelControls {
  zoomBy: (times: number) => void
  look: (plane: Plane) => void
  reset: () => void
}

export function BrainModel({ controls }: { controls: MutableRefObject<ModelControls | null> }): JSX.Element {
  const ref = useRef<HTMLCanvasElement>(null)
  const label = useRef<HTMLSpanElement>(null)
  const cyber = useCyber()
  const theme = useRef(cyber)
  const redraw = useRef(() => {})
  const [error, setError] = useState('')
  const hovered = useBrain((s) => s.hover)

  useEffect(() => {
    theme.current = cyber
    redraw.current()
  }, [cyber])

  useEffect(() => {
    const canvas = ref.current!
    let scene: Scene | null = null
    let gone = false
    let frame = 0
    let last = 0
    const now = { ...useBrain.getState().camera }
    const goal = { ...now }
    const looks: Look[] = PARTS.map(() => ({ tint: null, glow: 0, opacity: 1 }))
    let pointer: { x: number; y: number } | null = null
    let drag: { x: number; y: number; moved: boolean } | null = null
    let seeThrough = false
    let lift = 0
    /** The part under the pointer has to be found again */
    let isStale = true

    const start = (): void => {
      if (!frame && !gone) frame = requestAnimationFrame(draw)
    }
    redraw.current = start

    const colours = (): Colours => theme.current
      ? useBrain.getState().ascii ? ASCII_CYBER : COLOURS.cyber
      : COLOURS[document.documentElement.dataset.theme === 'light' ? 'light' : 'dark']

    const wanted = (i: number): Look => {
      const s = useBrain.getState()
      const { region, deep } = PARTS[i]
      if (!region) return { tint: s.ascii ? null : colours().filling, glow: 0, opacity: s.cut > 0 && !s.transmitter && s.opacity === 1 ? 1 : 0 }
      const made = transmitterOf(s.transmitter)
      // Something inside can only be seen through the surface
      const inside = made || (s.region && s.cut === 0 && DEEP.has(s.region))
      const surface = inside ? Math.min(s.opacity, 0.26) : s.opacity
      const glow = region === s.region ? 1 : region === s.hover ? 0.8 : 0
      const isActive = glow > 0 || !made || made.made.includes(region) || made.acts.includes(region)
      const colour = s.ascii ? colours().glow : made?.color[theme.current ? 1 : 0]
      if (made) {
        const tint = made.made.includes(region) || made.acts.includes(region) ? colour! : null
        if (made.made.includes(region)) return { tint, glow: Math.max(glow, 0.65), opacity: 1 }
        return { tint, glow, opacity: glow ? (deep ? 1 : 0.7) : deep ? (isActive ? 0.6 : 0) : isActive ? 0.42 : 0.14 }
      }
      return { tint: null, glow, opacity: deep ? (inside && !glow ? 0.34 : 1) : glow ? Math.max(surface, 0.75) : surface }
    }

    const draw = (time: number): void => {
      frame = 0
      if (!scene) return
      const { clientWidth, clientHeight } = canvas
      if (!clientWidth || !clientHeight) return
      const ratio = window.devicePixelRatio || 1
      const [w, h] = [Math.round(clientWidth * ratio), Math.round(clientHeight * ratio)]
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w
        canvas.height = h
      }
      const s = useBrain.getState()
      const seconds = last ? Math.min(0.05, (time - last) / 1000) : 0.016
      const share = wantsStillness() ? 1 : 1 - Math.exp(-seconds / 0.09)
      let moving = false
      for (const key of ['yaw', 'pitch', 'zoom'] as const) {
        const left = goal[key] - now[key]
        if (Math.abs(left) < 0.0008) now[key] = goal[key]
        else {
          now[key] += left * share
          moving = true
        }
      }
      const isTurning = moving
      const isWide = clientWidth > 640
      const liftTo = !isWide && (s.region || s.transmitter) ? 1 : 0
      if (Math.abs(liftTo - lift) < 0.002) lift = liftTo
      else {
        lift += (liftTo - lift) * share
        moving = true
      }
      looks.forEach((l, i) => {
        const to = wanted(i)
        l.tint = to.tint
        for (const key of ['glow', 'opacity'] as const) {
          const left = to[key] - l[key]
          if (Math.abs(left) < 0.01) l[key] = to[key]
          else {
            l[key] += left * share
            moving = true
          }
        }
      })
      seeThrough = Boolean(s.transmitter) || Boolean(s.region && s.cut === 0 && DEEP.has(s.region)) || s.opacity < 0.6
      // Between the card on the left and the controls on the right
      const [left, right] = clientWidth > 760 ? [354, 230] : [0, 0]
      const shift = (left - right) / 2 / clientWidth
      const room = (clientWidth - left - right) / clientWidth
      scene.draw({ ...now, shift, room, lift, ascii: s.ascii, plane: s.plane, cut: s.cut, looks, colours: colours() })

      if (isTurning) isStale = true
      // Finding the part takes a second drawing, so it waits until the brain is still
      if (pointer && !drag?.moved && isStale && !isTurning) {
        isStale = false
        const hover = scene.find(pointer.x, pointer.y, seeThrough)
        if (hover !== s.hover) {
          useBrain.setState({ hover })
          moving = true
        }
      }
      if (pointer && label.current) label.current.style.transform = `translate(${pointer.x + 14}px, ${pointer.y + 16}px)`
      last = moving ? time : 0
      if (moving) start()
    }

    const build = (): void => {
      createScene(canvas, () => gone).then(
        (made) => {
          if (!made) return
          scene = made
          setError('')
          start()
        },
        (e) => !gone && setError(e instanceof Error ? e.message : String(e))
      )
    }
    build()

    const place = (e: PointerEvent): { x: number; y: number } => {
      const box = canvas.getBoundingClientRect()
      return { x: e.clientX - box.left, y: e.clientY - box.top }
    }
    const turnBy = (yaw: number, pitch: number): void => {
      goal.yaw -= yaw
      goal.pitch = clamp(goal.pitch - pitch, -Math.PI / 2, Math.PI / 2)
      start()
    }
    const zoomBy = (times: number): void => {
      goal.zoom = clamp(goal.zoom * times, 0.6, 6)
      start()
    }
    const down = (e: PointerEvent): void => {
      if (e.button !== 0) return
      canvas.setPointerCapture(e.pointerId)
      drag = { ...place(e), moved: false }
    }
    const move = (e: PointerEvent): void => {
      const at = place(e)
      if (drag) {
        const [dx, dy] = [at.x - drag.x, at.y - drag.y]
        if (!drag.moved && Math.hypot(dx, dy) < 4) return
        if (!drag.moved) useBrain.setState({ hover: null })
        drag = { ...at, moved: true }
        turnBy(dx * 0.008, dy * 0.008)
      }
      pointer = at
      isStale = true
      start()
    }
    const up = (e: PointerEvent): void => {
      const isClick = drag && !drag.moved
      drag = null
      if (isClick && scene) {
        const at = place(e)
        useBrain.setState({ region: scene.find(at.x, at.y, seeThrough) })
      }
      start()
    }
    const leave = (): void => {
      pointer = null
      useBrain.setState({ hover: null })
    }
    const cancel = (): void => {
      drag = null
    }
    const wheel = (e: WheelEvent): void => {
      e.preventDefault()
      zoomBy(Math.exp(-e.deltaY * 0.0012))
    }
    const key = (e: KeyboardEvent): void => {
      if (e.ctrlKey || e.altKey || e.metaKey) return
      if (e.key === 'ArrowLeft') turnBy(-0.2, 0)
      else if (e.key === 'ArrowRight') turnBy(0.2, 0)
      else if (e.key === 'ArrowUp') turnBy(0, -0.2)
      else if (e.key === 'ArrowDown') turnBy(0, 0.2)
      else if (e.key === '+' || e.key === '=') zoomBy(1.25)
      else if (e.key === '-') zoomBy(0.8)
      else return
      e.preventDefault()
    }
    const lost = (e: Event): void => {
      e.preventDefault()
      scene = null
      setError('The graphics card stopped drawing. The model comes back when it is ready.')
    }
    canvas.addEventListener('pointerdown', down)
    canvas.addEventListener('pointermove', move)
    canvas.addEventListener('pointerup', up)
    canvas.addEventListener('pointercancel', cancel)
    canvas.addEventListener('pointerleave', leave)
    canvas.addEventListener('wheel', wheel, { passive: false })
    canvas.addEventListener('keydown', key)
    canvas.addEventListener('webglcontextlost', lost)
    canvas.addEventListener('webglcontextrestored', build)
    // Light and dark have their own colours
    const themes = new MutationObserver(start)
    themes.observe(document.documentElement, { attributeFilter: ['data-theme'] })
    const resized = new ResizeObserver(start)
    resized.observe(canvas)
    const stop = useBrain.subscribe((s, before) => {
      if (s.cut !== before.cut || s.plane !== before.plane || s.opacity !== before.opacity || s.region !== before.region || s.transmitter !== before.transmitter) isStale = true
      start()
    })

    const turnTo = (to: { yaw: number; pitch: number }): void => {
      // The short way around
      goal.yaw = now.yaw + (((to.yaw - now.yaw + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI) - Math.PI
      goal.pitch = to.pitch
      start()
    }
    controls.current = {
      zoomBy,
      look: (plane) => turnTo(VIEWS[plane]),
      reset: () => {
        goal.zoom = START_CAMERA.zoom
        turnTo(START_CAMERA)
      }
    }
    return () => {
      gone = true
      cancelAnimationFrame(frame)
      canvas.removeEventListener('pointerdown', down)
      canvas.removeEventListener('pointermove', move)
      canvas.removeEventListener('pointerup', up)
      canvas.removeEventListener('pointercancel', cancel)
      canvas.removeEventListener('pointerleave', leave)
      canvas.removeEventListener('wheel', wheel)
      canvas.removeEventListener('keydown', key)
      canvas.removeEventListener('webglcontextlost', lost)
      canvas.removeEventListener('webglcontextrestored', build)
      resized.disconnect()
      themes.disconnect()
      stop()
      controls.current = null
      redraw.current = () => {}
      useBrain.setState({ camera: { ...goal }, hover: null })
      scene?.free()
    }
  }, [controls])

  return (
    <>
      <canvas ref={ref} className="br-canvas" data-hover={hovered ? '' : undefined} tabIndex={0} role="application" aria-label="3D model of the brain. Arrow keys turn it, plus and minus zoom. Use the search box to choose a part." />
      <span ref={label} className="br-label" hidden={!hovered} aria-hidden="true">{regionOf(hovered)?.name}</span>
      {error && <p className="br-failed" role="alert">{error}</p>}
    </>
  )
}
