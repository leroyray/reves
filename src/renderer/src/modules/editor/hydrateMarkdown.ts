import { openLink } from '@/modules/browser/browserStore'
import katex from 'katex'
import { useAppStore } from '@/store/useAppStore'
import { createAudioEmbed } from '@/modules/music/audioEmbed'
import { createPdfEmbed } from '@/modules/pdf/pdfEmbed'
import { toFileUrl } from './fileUrl'
import { splitFrontmatter, type ParsedEmbed } from './embedUtils'
import { renderMarkdown } from './renderMarkdown'

export interface MarkdownContext {
  notePath: string
  onOpenImage: (src: string, alt: string) => void
  /** Present only where the source can be edited. Index counts embeds in document order. */
  onResize?: (index: number, width: number, height?: number) => void
  /** Called when an embed changes height after loading. */
  onLayout?: () => void
  depth?: number
}

const MAX_NOTE_DEPTH = 3

export async function resolveMediaUrl(target: string, notePath: string): Promise<string | null> {
  if (/^(https:|data:image\/)/i.test(target)) return target
  const res = await window.reves.index.resolveLink(target, notePath)
  return res.ok && res.data ? toFileUrl(res.data) : null
}

export function applyEmbedSize(host: HTMLElement, spec: ParsedEmbed): void {
  const defaults: Record<string, string> = { audio: '420px', pdf: '100%', note: '100%' }
  host.style.width = spec.width ? `${spec.width}px` : (defaults[spec.kind] ?? '')
  const sized = host.querySelector<HTMLElement>(':scope > .reves-embed-media')
  if (!sized) return
  sized.style.width = spec.width || defaults[spec.kind] ? '100%' : ''
  sized.style.height = spec.height ? `${spec.height}px` : spec.kind === 'pdf' ? '600px' : ''
}

function addResizeHandle(
  host: HTMLElement,
  spec: ParsedEmbed,
  onResize: (width: number, height?: number) => void
): void {
  const handle = document.createElement('span')
  handle.className = 'reves-embed-resize'
  handle.title = 'Drag to resize'
  handle.addEventListener('click', (e) => {
    e.preventDefault()
    e.stopPropagation()
  })
  handle.addEventListener('pointerdown', (e) => {
    e.preventDefault()
    e.stopPropagation()
    const media = host.querySelector<HTMLElement>(':scope > .reves-embed-media')
    if (!media) return
    const start = { x: e.clientX, y: e.clientY, w: host.offsetWidth, h: media.offsetHeight }
    const maxWidth = host.parentElement?.closest<HTMLElement>('.cm-content')?.clientWidth ?? 2000
    // Only documents have a free height; pictures and video keep their proportions
    const freeHeight = spec.kind === 'pdf'
    let width = start.w
    let height: number | undefined
    document.body.classList.add('reves-resizing')
    const move = (ev: PointerEvent): void => {
      width = Math.round(Math.min(maxWidth, Math.max(60, start.w + ev.clientX - start.x)))
      if (freeHeight) height = Math.round(Math.max(120, start.h + ev.clientY - start.y))
      applyEmbedSize(host, { ...spec, width, height })
    }
    const up = (): void => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      document.body.classList.remove('reves-resizing')
      if (width !== start.w || (height !== undefined && height !== start.h)) onResize(width, height)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  })
  host.appendChild(handle)
}

function extractSection(body: string, heading: string): string {
  const lines = body.split('\n')
  const wanted = heading.split('#').pop()!.trim().toLowerCase()
  const start = lines.findIndex((l) => {
    const m = l.match(/^#{1,6}\s+(.+?)\s*$/)
    return m?.[1].toLowerCase() === wanted
  })
  if (start < 0) return body
  const level = lines[start].match(/^#+/)![0].length
  const end = lines.findIndex((l, i) => {
    const m = l.match(/^(#{1,6})\s/)
    return i > start && m !== null && m[1].length <= level
  })
  return lines.slice(start, end < 0 ? undefined : end).join('\n')
}

async function mountEmbed(host: HTMLElement, index: number, ctx: MarkdownContext): Promise<void> {
  let spec: ParsedEmbed
  try {
    spec = JSON.parse(host.dataset.embed ?? '') as ParsedEmbed
  } catch {
    return
  }
  host.dataset.kind = spec.kind
  const url = await resolveMediaUrl(spec.target, ctx.notePath)
  if (!url) {
    host.classList.add('reves-embed-missing')
    host.textContent = `File not found: ${spec.target}`
    return
  }

  let media: HTMLElement
  const relayout = (): void => ctx.onLayout?.()
  if (spec.kind === 'image') {
    const img = document.createElement('img')
    img.alt = spec.label ?? spec.target
    img.draggable = false
    img.addEventListener('load', relayout)
    img.addEventListener('click', (e) => {
      if (host.closest('a')) return // Linked image: the link wins
      e.preventDefault()
      ctx.onOpenImage(url, img.alt)
    })
    img.src = url
    media = img
  } else if (spec.kind === 'audio' && url.startsWith('reves-file:')) {
    media = createAudioEmbed(new URL(url).searchParams.get('path') ?? '', ctx.notePath)
  } else if (spec.kind === 'audio' || spec.kind === 'video') {
    const player = document.createElement(spec.kind)
    player.controls = true
    player.preload = 'metadata'
    player.addEventListener('loadedmetadata', relayout)
    player.src = url
    media = player
  } else if (spec.kind === 'pdf' && url.startsWith('reves-file:')) {
    const page = Number(spec.heading?.match(/page=(\d+)/)?.[1]) || undefined
    media = createPdfEmbed(new URL(url).searchParams.get('path') ?? '', spec.label, page)
  } else if (spec.kind === 'pdf') {
    const frame = document.createElement('iframe')
    frame.title = spec.label ?? spec.target
    const page = spec.heading?.match(/page=(\d+)/)?.[1]
    frame.src = `${url}#${page ? `page=${page}&` : ''}navpanes=0`
    media = frame
  } else if (spec.kind === 'note' && (ctx.depth ?? 0) < MAX_NOTE_DEPTH) {
    const filePath = new URL(url).searchParams.get('path') ?? ''
    const res = await window.reves.fs.readFileText(filePath)
    media = document.createElement('div')
    const title = document.createElement('a')
    title.className = 'reves-embed-title'
    title.href = '#'
    title.dataset.wiki = spec.target
    title.textContent = spec.label ?? spec.target
    const inner = document.createElement('div')
    const { body } = splitFrontmatter(res.data ?? '')
    inner.innerHTML = renderMarkdown(spec.heading ? extractSection(body, spec.heading) : body)
    media.append(title, inner)
    hydrateMarkdown(inner, {
      ...ctx,
      notePath: filePath,
      onResize: undefined,
      depth: (ctx.depth ?? 0) + 1
    })
  } else {
    const link = document.createElement('a')
    link.href = '#'
    link.dataset.wiki = spec.target
    link.textContent = spec.label ?? spec.target
    host.replaceChildren(link)
    return
  }

  media.classList.add('reves-embed-media')
  host.replaceChildren(media)
  applyEmbedSize(host, spec)
  if (ctx.onResize && spec.kind !== 'note') {
    addResizeHandle(host, spec, (w, h) => ctx.onResize?.(index, w, h))
  }
  relayout()
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

/** Activates embeds, math and links in HTML produced by renderMarkdown(). Call once per element. */
export function hydrateMarkdown(container: HTMLElement, ctx: MarkdownContext): void {
  container.querySelectorAll<HTMLElement>('.reves-math').forEach((el) => {
    katex.render((el.dataset.tex ?? '').trim(), el, {
      displayMode: el.dataset.display === '1',
      throwOnError: false,
      strict: false,
      trust: false
    })
  })

  // Tags written as raw HTML: <img src="photo.png">, <video src="clip.mp4">
  container.querySelectorAll<HTMLElement>('img, audio, video, source').forEach((el) => {
    const src = el.getAttribute('src') ?? ''
    if (el instanceof HTMLImageElement) {
      el.addEventListener('load', () => ctx.onLayout?.())
      el.addEventListener('click', () => {
        if (!el.closest('a')) ctx.onOpenImage(el.src, el.alt)
      })
    }
    if (!src || /^(https:|data:)/i.test(src)) return
    resolveMediaUrl(safeDecode(src), ctx.notePath).then((url) => {
      if (!url) return
      el.setAttribute('src', url)
      if (el instanceof HTMLSourceElement) (el.parentElement as HTMLMediaElement | null)?.load?.()
    })
  })

  container.querySelectorAll<HTMLElement>('.reves-embed').forEach((el, i) => {
    mountEmbed(el, i, ctx).catch(() => {
      el.classList.add('reves-embed-missing')
      el.textContent = 'Could not load this embed'
    })
  })

  container.addEventListener('click', (e) => {
    const anchor = (e.target as HTMLElement).closest('a')
    if (!anchor || !container.contains(anchor)) return
    e.preventDefault()
    e.stopPropagation()
    const store = useAppStore.getState()
    const href = anchor.getAttribute('href') ?? ''
    if (anchor.dataset.tag) {
      store.openTag(anchor.dataset.tag)
    } else if (anchor.dataset.wiki?.startsWith('#') || (!anchor.dataset.wiki && href.startsWith('#'))) {
      const wanted = safeDecode((anchor.dataset.wiki ?? href).slice(1)).toLowerCase()
      const slug = (s: string): string => s.toLowerCase().trim().replace(/\s+/g, '-')
      Array.from(container.querySelectorAll('h1,h2,h3,h4,h5,h6'))
        .find((h) => slug(h.textContent ?? '') === slug(wanted))
        ?.scrollIntoView({ behavior: 'smooth' })
    } else if (anchor.dataset.wiki) {
      store.openOrCreateNoteByLink(anchor.dataset.wiki, ctx.notePath)
    } else if (/^(https?|mailto):/i.test(href)) {
      openLink(href)
    } else if (href) {
      store.openOrCreateNoteByLink(safeDecode(href), ctx.notePath)
    }
  })
}
