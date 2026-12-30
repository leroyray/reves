import { useEffect, useRef, useState } from 'react'
import { ASCII_CYBER, COLOURS } from '@/modules/brain/BrainModel'
import { createScene, PARTS, type Look, type Scene } from '@/modules/brain/brainScene'
import { START_CAMERA, useBrain } from '@/modules/brain/brainStore'
import { regionOf } from '@/modules/brain/regions'
import '@/modules/brain/brain.css'
import { useAppStore } from '@/store/useAppStore'
import { useCyber, wantsStillness } from '@/theme/cyber'

/**
 * The brain in characters. It has its own view, so turning it or its ASCII look changes nothing on
 * the Brain Atlas page. Clicking an area opens that page with the area's card.
 */
export default function BrainWidget(): JSX.Element {
  const ref = useRef<HTMLCanvasElement>(null)
  const label = useRef<HTMLSpanElement>(null)
  const cyber = useCyber()
  const theme = useRef(cyber)
  const redraw = useRef(() => {})
  const [hover, setHover] = useState<string | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    theme.current = cyber
    redraw.current()
  }, [cyber])

  useEffect(() => {
    const canvas = ref.current!
    let scene: Scene | null = null
    let gone = false
    let frame = 0
    let { yaw, pitch } = START_CAMERA
    let pointer: { x: number; y: number } | null = null
    let drag: { x: number; y: number; moved: boolean } | null = null
    let over: string | null = null
    // The brain turns slowly from the start. It stops where it is when used, until left alone for a while.
    let rest = 0
    let spin = 0
    let last = 0
    let onScreen = true
    const turn = (time: number): void => {
      spin = requestAnimationFrame(turn)
      // Thirty pictures a second are plenty for a slow turn, and none while it is scrolled out of sight
      if (time - last < 32) return
      const passed = Math.min(time - last, 100)
      last = time
      if (!onScreen || drag || pointer) return
      yaw += passed * 0.0002
      start()
    }
    const spinUp = (): void => {
      if (!wantsStillness()) spin = requestAnimationFrame(turn)
    }
    const wake = (): void => {
      clearTimeout(rest)
      cancelAnimationFrame(spin)
      rest = window.setTimeout(spinUp, 10_000)
    }
    const USES = ['pointerenter', 'pointermove', 'pointerdown', 'pointerup', 'pointerleave', 'keydown', 'focus'] as const
    USES.forEach((type) => canvas.addEventListener(type, wake))
    spinUp()
    const seen = new IntersectionObserver(([entry]) => (onScreen = entry.isIntersecting))
    seen.observe(canvas)

    const draw = (): void => {
      frame = 0
      const { clientWidth, clientHeight } = canvas
      if (!scene || !clientWidth || !clientHeight) return
      const ratio = window.devicePixelRatio || 1
      const [w, h] = [Math.round(clientWidth * ratio), Math.round(clientHeight * ratio)]
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w
        canvas.height = h
      }
      const colours = theme.current ? ASCII_CYBER : COLOURS[document.documentElement.dataset.theme === 'light' ? 'light' : 'dark']
      // The white matter has no area, and is only seen when the brain is cut
      const looks = (): Look[] => PARTS.map(({ region }) => ({ tint: null, glow: region && region === over ? 0.8 : 0, opacity: region ? 1 : 0 }))
      const shot = { yaw, pitch, zoom: 1, shift: 0, room: 1, lift: 0, ascii: true, plane: 'sagittal' as const, cut: 0, colours }
      scene.draw({ ...shot, looks: looks() })
      if (drag?.moved) return
      const found = pointer ? scene.find(pointer.x, pointer.y, false) : null
      if (found === over) return
      over = found
      setHover(found)
      scene.draw({ ...shot, looks: looks() })
    }
    const start = (): void => {
      if (!frame && !gone) frame = requestAnimationFrame(draw)
    }
    redraw.current = start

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
    const turnBy = (across: number, up: number): void => {
      yaw -= across
      pitch = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, pitch - up))
      start()
    }
    const open = (region: string): void => {
      useBrain.setState({ region, transmitter: null })
      useAppStore.getState().openModule('brain')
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
        drag = { ...at, moved: true }
        turnBy(dx * 0.008, dy * 0.008)
      }
      pointer = at
      if (label.current) label.current.style.transform = `translate(${Math.min(at.x + 12, canvas.clientWidth - label.current.offsetWidth - 4)}px, ${at.y + 14}px)`
      start()
    }
    const up = (e: PointerEvent): void => {
      const isClick = drag && !drag.moved
      drag = null
      const at = place(e)
      const region = isClick && scene ? scene.find(at.x, at.y, false) : null
      if (region) open(region)
      else start()
    }
    const leave = (): void => {
      pointer = null
      start()
    }
    const cancel = (): void => {
      drag = null
    }
    const key = (e: KeyboardEvent): void => {
      if (e.ctrlKey || e.altKey || e.metaKey) return
      if (e.key === 'ArrowLeft') turnBy(-0.2, 0)
      else if (e.key === 'ArrowRight') turnBy(0.2, 0)
      else if (e.key === 'ArrowUp') turnBy(0, -0.2)
      else if (e.key === 'ArrowDown') turnBy(0, 0.2)
      else if (e.key === 'Enter') useAppStore.getState().openModule('brain')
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
    canvas.addEventListener('keydown', key)
    canvas.addEventListener('webglcontextlost', lost)
    canvas.addEventListener('webglcontextrestored', build)
    const themes = new MutationObserver(start)
    themes.observe(document.documentElement, { attributeFilter: ['data-theme'] })
    const resized = new ResizeObserver(start)
    resized.observe(canvas)
    return () => {
      gone = true
      clearTimeout(rest)
      cancelAnimationFrame(spin)
      seen.disconnect()
      USES.forEach((type) => canvas.removeEventListener(type, wake))
      cancelAnimationFrame(frame)
      canvas.removeEventListener('pointerdown', down)
      canvas.removeEventListener('pointermove', move)
      canvas.removeEventListener('pointerup', up)
      canvas.removeEventListener('pointercancel', cancel)
      canvas.removeEventListener('pointerleave', leave)
      canvas.removeEventListener('keydown', key)
      canvas.removeEventListener('webglcontextlost', lost)
      canvas.removeEventListener('webglcontextrestored', build)
      themes.disconnect()
      resized.disconnect()
      scene?.free()
    }
  }, [])

  return (
    <>
      <canvas ref={ref} className="br-canvas" data-hover={hover ? '' : undefined} tabIndex={0} role="application" aria-label="The brain drawn in characters. Arrow keys turn it, Enter opens the Brain Atlas." />
      <span ref={label} className="br-label" hidden={!hover} aria-hidden="true">{regionOf(hover)?.name}</span>
      {error && <p className="br-failed" role="alert">{error}</p>}
    </>
  )
}
