import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react'
import type { CardSide } from '@shared/flashcards'
import { useAppStore } from '@/store/useAppStore'
import { giveWay } from '@/modules/music/sound'
import { drawOcclusions, FRAME_CSS, showComparison, withMath } from './cardContent'
import { mediaBase } from './flashcardStore'

export interface CardFrameHandle {
  /** Plays these sounds one after another, in place of what plays now */
  play: (sounds: number[]) => void
  pause: () => void
  skip: (seconds: number) => void
  typed: () => string
}

interface Props {
  css: string
  ord: number
  side: CardSide
  /** Every sound of the card, which the play buttons count through */
  sounds: string[]
  label: string
  isAnswer: boolean
  /** The right text and what was typed, on the back of cards with typing */
  comparison?: { typed: string; wanted: string } | null
  onKey?: (e: KeyboardEvent) => void
}

/**
 * Shows one side of a card in a frame of its own: the styles of a deck cannot reach the app, and
 * scripts in cards that other people made do not run.
 */
export const CardFrame = forwardRef<CardFrameHandle, Props>(function CardFrame({ css, ord, side, sounds, label, isAnswer, comparison, onKey }, ref) {
  const workspaceId = useAppStore((s) => s.activeWorkspace?.id ?? '')
  const settings = useAppStore((s) => s.config.settings)
  const notify = useAppStore((s) => s.notify)
  const frame = useRef<HTMLIFrameElement>(null)
  const audio = useRef<HTMLAudioElement>(null)
  const queue = useRef<number[]>([])
  const current = useRef<HTMLMediaElement | null>(null)
  /** Asked for before the frame was ready */
  const pending = useRef<number[] | null>(null)
  const keyRef = useRef(onKey)
  keyRef.current = onKey
  const soundsRef = useRef(sounds)
  soundsRef.current = sounds
  const [doc, setDoc] = useState<Document | null>(null)

  const base = mediaBase(workspaceId)
  const shell = useMemo(
    () => `<!doctype html><html><head><meta charset="utf-8"><base href="${base}"><style>${FRAME_CSS}</style><style id="deck"></style></head><body><div id="qa"></div></body></html>`,
    [base]
  )

  const mark = (n: number | null): void => {
    frame.current?.contentDocument?.querySelectorAll('.replay-button').forEach((b) => b.classList.toggle('is-playing', b.getAttribute('data-sound') === String(n)))
  }

  const stop = (): void => {
    queue.current = []
    audio.current?.pause()
    frame.current?.contentDocument?.querySelectorAll('audio, video').forEach((m) => (m as HTMLMediaElement).pause())
    current.current = null
    mark(null)
  }

  const next = (): void => {
    const n = queue.current.shift()
    mark(n ?? null)
    const name = n === undefined ? undefined : soundsRef.current[n]
    if (name === undefined) {
      current.current = null
      return
    }
    const video = frame.current?.contentDocument?.querySelector<HTMLVideoElement>(`video[data-sound="${n}"]`)
    const player = video ?? audio.current!
    if (video) {
      video.currentTime = 0
      video.onended = next
    } else player.src = base + encodeURIComponent(name)
    current.current = player
    // Failures are reported by the error event
    player.play().catch(() => {})
  }

  const failed = async (): Promise<void> => {
    const player = audio.current!
    if (!player.getAttribute('src')) return
    const name = decodeURIComponent(player.src.slice(base.length))
    next()
    const found = await fetch(base + encodeURIComponent(name)).then((r) => r.ok, () => false)
    if (!found) return notify(`The sound "${name}" is missing from this deck.`, 'error')
    const { confirm } = useAppStore.getState()
    if (await confirm({ title: 'This sound cannot play here', message: `Rêves cannot play the format of "${name}". Open it in your usual player instead?`, confirmLabel: 'Open' })) {
      const res = await window.reves.flashcards.openMedia(name)
      if (!res.ok) notify(res.error ?? 'The file could not be opened.', 'error')
    }
  }

  useImperativeHandle(ref, () => ({
    play: (list) => {
      if (!doc) {
        pending.current = list
        return
      }
      stop()
      queue.current = [...list]
      next()
    },
    pause: () => {
      const m = current.current
      if (m) void (m.paused ? m.play().catch(() => {}) : m.pause())
    },
    skip: (s) => {
      if (current.current) current.current.currentTime = Math.max(0, current.current.currentTime + s)
    },
    typed: () => frame.current?.contentDocument?.querySelector<HTMLInputElement>('input#typeans')?.value ?? ''
  }))

  // Everything that a script would do in Anki
  useEffect(() => {
    if (!doc) return undefined
    const onClick = (e: MouseEvent): void => {
      const target = e.target as Element
      const sound = target.closest('a[data-sound]')
      const link = target.closest('a')
      if (link) e.preventDefault()
      if (sound) {
        stop()
        queue.current = [Number(sound.getAttribute('data-sound'))]
        next()
      } else if (link?.hasAttribute('data-hint')) {
        link.toggleAttribute('hidden', true)
        link.style.display = 'none'
        link.nextElementSibling?.removeAttribute('hidden')
      } else if (target.closest('button#toggle')) {
        const masks = doc.querySelector<SVGElement>('.rv-masks')
        if (masks) masks.style.display = masks.style.display ? '' : 'none'
      } else if (link && /^(https?|mailto):/i.test(link.getAttribute('href') ?? '')) void window.reves.app.openUrl(link.href)
    }
    const onKeyDown = (e: KeyboardEvent): void => keyRef.current?.(e)
    const onPlay = (e: Event): void => {
      giveWay()
      if (e.target !== current.current) {
        audio.current?.pause()
        current.current = e.target as HTMLMediaElement
      }
    }
    const onSubmit = (e: Event): void => e.preventDefault()
    doc.addEventListener('click', onClick)
    doc.addEventListener('keydown', onKeyDown)
    doc.addEventListener('play', onPlay, true)
    doc.addEventListener('submit', onSubmit)
    return () => {
      doc.removeEventListener('click', onClick)
      doc.removeEventListener('keydown', onKeyDown)
      doc.removeEventListener('play', onPlay, true)
      doc.removeEventListener('submit', onSubmit)
    }
  }, [doc])

  useEffect(() => {
    if (!doc) return
    const root = getComputedStyle(document.documentElement)
    const night = root.colorScheme.includes('dark')
    doc.documentElement.className = night ? 'night night-mode' : ''
    doc.documentElement.style.setProperty('--rv-bg', root.getPropertyValue('--bg-elevated'))
    doc.documentElement.style.setProperty('--rv-fg', root.getPropertyValue('--fg-primary'))
    doc.documentElement.style.setProperty('--rv-link', root.getPropertyValue('--accent'))
    doc.body.className = `card card${ord}${night ? ' nightMode night_mode' : ''}`
  }, [doc, ord, settings])

  useEffect(() => {
    if (!doc) return
    stop()
    doc.getElementById('deck')!.textContent = css
    const qa = doc.getElementById('qa')!
    qa.innerHTML = withMath(side.html)
    drawOcclusions(doc)
    const box = qa.querySelector('[data-compare]')
    if (box && comparison) showComparison(box, comparison.typed, comparison.wanted)
    qa.querySelector<HTMLInputElement>('input#typeans')?.focus()
    qa.querySelectorAll<HTMLMediaElement>('audio[autoplay], video[autoplay]').forEach((m) => void m.play().catch(() => {}))
    if (isAnswer) doc.getElementById('answer')?.scrollIntoView()
    else doc.scrollingElement?.scrollTo(0, 0)
    if (pending.current) {
      queue.current = pending.current
      pending.current = null
      next()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, css, side])

  useEffect(() => stop, [])

  return (
    <div className="fc-frame">
      <iframe
        ref={frame}
        title={label}
        sandbox="allow-same-origin"
        srcDoc={shell}
        onLoad={() => setDoc(frame.current?.contentDocument ?? null)}
      />
      <audio ref={audio} onEnded={next} onError={() => void failed()} />
    </div>
  )
})
