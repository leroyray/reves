import { useEffect, useRef, type ImgHTMLAttributes, type RefObject } from 'react'
import { createAsciiPainter, playFrames } from './asciiPainter'
import { useCyber, wantsStillness } from './cyber'

/** Tells whether an element is on screen, without asking the layout every frame */
function watchVisible(el: Element): { visible: () => boolean; stop: () => void } {
  let on = true
  const seen = new IntersectionObserver(([e]) => (on = e.isIntersecting))
  seen.observe(el)
  return { visible: () => on, stop: () => seen.disconnect() }
}

interface Props extends ImgHTMLAttributes<HTMLImageElement> {
  src: string
  /** Height of the characters in the Cyberpunk theme */
  cell?: number
  /** Vertical focus in percent */
  position?: number
}

/**
 * An ordinary image that the Cyberpunk theme covers with a live character filter.
 * The image itself is never changed, and still takes the clicks.
 */
export function FilteredImage({ cell = 8, position = 50, className, style, ...img }: Props): JSX.Element {
  const cyber = useCyber()
  const focus = { objectPosition: `50% ${position}%` }
  if (!cyber) return <img {...img} className={className} style={{ ...focus, ...style }} />
  return (
    <span className={`cy-pic ${className ?? ''}`} style={style}>
      <img {...img} style={focus} />
      <Filter src={img.src} cell={cell} position={position} />
    </span>
  )
}

function Filter({ src, cell, position }: { src: string; cell: number; position: number }): JSX.Element {
  const ref = useRef<HTMLCanvasElement>(null)
  const place = useRef(position)
  const repaint = useRef<() => void>()
  place.current = position

  useEffect(() => {
    const canvas = ref.current!
    const paint = createAsciiPainter(canvas)
    const { visible, stop } = watchVisible(canvas)
    let still: HTMLImageElement | null = null
    let frame: VideoFrame | null = null
    let stopPlaying = (): void => {}

    const draw = (): void => {
      const done = frame
        ? paint(frame, frame.displayWidth, frame.displayHeight, { cell, position: place.current })
        : still !== null && paint(still, still.naturalWidth, still.naturalHeight, { cell, position: place.current })
      // Without it, the image shows with the plain colour filter from the style sheet
      canvas.toggleAttribute('data-drawn', done)
    }
    repaint.current = draw

    // A second copy, because asking a website for a readable picture can fail
    const loader = new Image()
    loader.crossOrigin = 'anonymous'
    loader.onload = () => {
      still = loader
      draw()
      if (wantsStillness()) return
      stopPlaying = playFrames(
        src,
        (next) => {
          frame?.close()
          frame = next
          draw()
        },
        visible
      )
    }
    loader.src = src
    const resize = new ResizeObserver(draw)
    resize.observe(canvas)
    return () => {
      loader.onload = null
      stopPlaying()
      stop()
      resize.disconnect()
      frame?.close()
      frame = null
      still = null
    }
  }, [src, cell])

  useEffect(() => repaint.current?.(), [position])

  return <canvas ref={ref} className="cy-glyphs" aria-hidden="true" />
}

/** A lighter form of the filter over a canvas that keeps drawing by itself, such as the live sky: small characters, clear picture */
export function CanvasFilter({ source, cell = 5 }: { source: RefObject<HTMLCanvasElement>; cell?: number }): JSX.Element {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current!
    const paint = createAsciiPainter(canvas)
    const { visible, stop } = watchVisible(canvas)
    const draw = (): void => {
      const from = source.current
      if (!from || document.hidden || !visible()) return
      canvas.toggleAttribute('data-drawn', paint(from, from.width, from.height, { cell, minRange: 150, top: 0.68, under: 0.85, ink: 0.55, bloom: 0.08, natural: 0.1 }))
    }
    const resize = new ResizeObserver(() => setTimeout(draw, 60))
    resize.observe(canvas)
    const timer = setInterval(draw, wantsStillness() ? 5000 : 100)
    return () => {
      clearInterval(timer)
      resize.disconnect()
      stop()
    }
  }, [cell])
  return <canvas ref={ref} className="hm-sky cy-glyphs" aria-hidden="true" />
}
