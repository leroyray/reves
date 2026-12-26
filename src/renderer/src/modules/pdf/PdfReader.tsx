import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import {
  ChevronDown, ChevronLeft, ChevronRight, ChevronUp, ExternalLink, GalleryVertical, Maximize2, Minus, Moon,
  MoveHorizontal, PanelLeft, Plus, Search, Square, X
} from 'lucide-react'
import { useAppStore } from '@/store/useAppStore'
import { PDF_LOADING, PdfPane, type PdfPlace, type PdfState } from './pdfPane'
import { lastPlace, openPdfFullscreen, rememberPlace, setPdfPrefs, usePdfReader } from './pdfReaderStore'

type OutlineItem = Awaited<ReturnType<PDFDocumentProxy['getOutline']>>[number]

const THUMB_WIDTH = 92

function Thumbnail({ doc, page, ratio, current, onOpen }: {
  doc: PDFDocumentProxy
  page: number
  ratio: number
  current: boolean
  onOpen: () => void
}): JSX.Element {
  const ref = useRef<HTMLButtonElement>(null)
  const [near, setNear] = useState(false)

  useEffect(() => {
    const button = ref.current!
    const watcher = new IntersectionObserver(([entry]) => setNear(entry.isIntersecting), {
      root: button.closest('.pdf-side-list'),
      rootMargin: '400px'
    })
    watcher.observe(button)
    return () => watcher.disconnect()
  }, [])

  // Drawn only near the visible part of the list, and let go of again after that
  useEffect(() => {
    if (!near) return
    const holder = ref.current!.querySelector('span')!
    let stopped = false
    let cancel = (): void => {}
    void (async () => {
      const source = await doc.getPage(page)
      if (stopped) return
      const viewport = source.getViewport({
        scale: (THUMB_WIDTH * devicePixelRatio) / source.getViewport({ scale: 1 }).width
      })
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(viewport.width)
      canvas.height = Math.round(viewport.height)
      const task = source.render({ canvasContext: canvas.getContext('2d')!, viewport })
      cancel = () => task.cancel()
      await task.promise
      if (!stopped) holder.replaceChildren(canvas)
    })().catch(() => {}) // Stopped, or a page that cannot be drawn: the blank sheet stays
    return () => {
      stopped = true
      cancel()
      holder.replaceChildren()
    }
  }, [doc, page, near])

  useEffect(() => {
    if (current) ref.current?.scrollIntoView({ block: 'nearest' })
  }, [current])

  return (
    <button ref={ref} type="button" className="pdf-thumb" aria-label={`Page ${page}`} aria-current={current || undefined} onClick={onOpen}>
      <span style={{ aspectRatio: String(ratio) }} />
      {page}
    </button>
  )
}

function Outline({ items, onOpen, depth = 0 }: {
  items: OutlineItem[]
  onOpen: (item: OutlineItem) => void
  depth?: number
}): JSX.Element {
  return (
    <ul className="pdf-outline">
      {items.map((item, i) => (
        <li key={i}>
          <button type="button" title={item.title} style={{ paddingLeft: 8 + depth * 12 }} onClick={() => onOpen(item)}>
            {item.title}
          </button>
          {item.items.length > 0 && <Outline items={item.items} onOpen={onOpen} depth={depth + 1} />}
        </li>
      ))}
    </ul>
  )
}

/** The full reader: thumbnails, contents, search and zoom. Fills a tab, or the whole screen. */
export function PdfReader({ path, title, place, onFullscreen, onClose }: {
  path: string
  title: string
  place: PdfPlace
  onFullscreen?: (at: PdfPlace, follow: (place: PdfPlace) => void) => void
  onClose?: (at: PdfPlace) => void
}): JSX.Element {
  const { continuous, dark, side } = usePdfReader((s) => s.prefs)
  const rootRef = useRef<HTMLDivElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const paneRef = useRef<PdfPane | null>(null)
  const [state, setState] = useState<PdfState>(PDF_LOADING)
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null)
  const [ratio, setRatio] = useState(0.72)
  const [outline, setOutline] = useState<OutlineItem[] | null>(null)
  const [searching, setSearching] = useState(false)
  const [query, setQuery] = useState('')
  const [pageText, setPageText] = useState<string | null>(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose

  useEffect(() => {
    const pane = new PdfPane(path, place, 'auto', usePdfReader.getState().prefs.continuous, setState)
    paneRef.current = pane
    bodyRef.current!.append(pane.element)
    pane.focus()
    return () => {
      if (pane.state.status === 'ready') rememberPlace(path, pane.place)
      pane.destroy()
      paneRef.current = null
      setDoc(null)
      setState(PDF_LOADING)
    }
    // The starting place only counts once
  }, [path])

  const ready = state.status === 'ready'
  useEffect(() => {
    const opened = ready ? paneRef.current?.document : null
    if (!opened) return
    setDoc(opened)
    void opened.getPage(1).then((p) => {
      const { width, height } = p.getViewport({ scale: 1 })
      setRatio(width / height)
    }).catch(() => {})
    void opened.getOutline().then((items) => setOutline(items ?? []), () => setOutline([]))
  }, [ready])

  useEffect(() => paneRef.current?.setContinuous(continuous), [continuous])

  useEffect(() => {
    if (!searching) {
      paneRef.current?.find('')
      return
    }
    const timer = setTimeout(() => paneRef.current?.find(query.trim()), 200)
    return () => clearTimeout(timer)
  }, [query, searching])

  const openSearch = (): void => {
    setSearching(true)
    requestAnimationFrame(() => searchRef.current?.select())
  }
  const closeSearch = (): void => {
    setSearching(false)
    paneRef.current?.focus()
  }
  const turn = (by: number): void => paneRef.current?.goTo({ page: state.page + by })
  const turnRef = useRef(turn)
  turnRef.current = turn

  useEffect(() => {
    const full = Boolean(closeRef.current)
    const onKey = (e: KeyboardEvent): void => {
      const target = e.target as HTMLElement
      // In a tab, only keys meant for the reader; in full screen, everything, so nothing behind it reacts
      if (!full && !rootRef.current?.contains(target)) return
      const typing = target.matches('input, textarea, select')
      const mod = e.ctrlKey || e.metaKey
      if (full) e.stopPropagation()
      if (mod && e.key.toLowerCase() === 'f') openSearch()
      else if (e.key === 'Escape' && target === searchRef.current) closeSearch()
      else if (e.key === 'Escape' && full) closeRef.current?.(paneRef.current?.place ?? { page: 1 })
      else if (target === searchRef.current && e.key === 'Enter') {
        paneRef.current?.find(searchRef.current.value.trim(), e.shiftKey ? 'previous' : 'next')
      } else if (target.matches('.pdf-page') && e.key === 'Enter') {
        const page = Number((target as HTMLInputElement).value)
        if (page) paneRef.current?.goTo({ page })
        setPageText(null)
        paneRef.current?.focus()
      } else if (typing || e.altKey) return
      else if (e.key === '+' || e.key === '=') paneRef.current?.zoom(1.15)
      else if (e.key === '-') paneRef.current?.zoom(1 / 1.15)
      else if (!mod && e.key === 'ArrowRight') turnRef.current(1)
      else if (!mod && e.key === 'ArrowLeft') turnRef.current(-1)
      else if (!mod && e.key === 'PageDown' && !usePdfReader.getState().prefs.continuous) turnRef.current(1)
      else if (!mod && e.key === 'PageUp' && !usePdfReader.getState().prefs.continuous) turnRef.current(-1)
      else return
      e.preventDefault()
      e.stopPropagation()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])

  const tool = (label: string, icon: JSX.Element, run: () => void, pressed?: boolean): JSX.Element => (
    <button type="button" title={label} aria-label={label} aria-pressed={pressed} onClick={run}>{icon}</button>
  )

  return (
    <div ref={rootRef} className="pdf-reader" data-status={state.status}>
      <div className="pdf-bar">
        {tool(side ? 'Hide pages and contents' : 'Show pages and contents', <PanelLeft />, () => setPdfPrefs({ side: side ? null : 'pages' }), Boolean(side))}
        {/* A tab already shows the name above */}
        {onClose ? <span className="pdf-title" title={title}>{title}</span> : <span className="pdf-space" />}

        <div className="pdf-tools">
          {tool('Previous page', <ChevronLeft />, () => turn(-1))}
          <input
            aria-label="Page"
            className="pdf-page"
            inputMode="numeric"
            value={pageText ?? (ready ? String(state.page) : '')}
            onFocus={(e) => e.target.select()}
            onChange={(e) => setPageText(e.target.value.replace(/\D/g, ''))}
            onBlur={() => setPageText(null)}
          />
          <span className="pdf-count">of {state.pages || '…'}</span>
          {tool('Next page', <ChevronRight />, () => turn(1))}
        </div>

        <div className="pdf-tools">
          {tool('Zoom out', <Minus />, () => paneRef.current?.zoom(1 / 1.15))}
          <span className="pdf-count pdf-scale">{Math.round(state.scale * 100)}%</span>
          {tool('Zoom in', <Plus />, () => paneRef.current?.zoom(1.15))}
          {tool('Fit to width', <MoveHorizontal />, () => paneRef.current?.fitWidth())}
        </div>

        <div className="pdf-tools">
          <div className="pdf-switch" role="group" aria-label="Scrolling">
            {tool('Scroll without breaks', <GalleryVertical />, () => setPdfPrefs({ continuous: true }), continuous)}
            {tool('One page at a time', <Square />, () => setPdfPrefs({ continuous: false }), !continuous)}
          </div>
          {tool('Search in this PDF (Ctrl+F)', <Search />, () => (searching ? closeSearch() : openSearch()), searching)}
          {tool('Dark pages', <Moon />, () => setPdfPrefs({ dark: !dark }), dark)}
          {onFullscreen
            ? tool('Read in full screen', <Maximize2 />, () => {
                const pane = paneRef.current
                if (pane) onFullscreen(pane.place, (at) => pane.goTo(at))
              })
            : tool('Open in another app', <ExternalLink />, () => void useAppStore.getState().openExternal(path))}
          {onClose && tool('Close (Esc)', <X />, () => onClose(paneRef.current?.place ?? place))}
        </div>
      </div>

      {searching && (
        <div className="pdf-search" role="search">
          <Search aria-hidden="true" />
          <input ref={searchRef} aria-label="Search in this PDF" placeholder="Search in this PDF" value={query} onChange={(e) => setQuery(e.target.value)} />
          <span className="pdf-count" aria-live="polite">
            {query.trim() ? (state.matches.total ? `${state.matches.current} of ${state.matches.total}` : 'No matches') : ''}
          </span>
          {tool('Previous match', <ChevronUp />, () => paneRef.current?.find(query.trim(), 'previous'))}
          {tool('Next match', <ChevronDown />, () => paneRef.current?.find(query.trim(), 'next'))}
          {tool('Close search', <X />, closeSearch)}
        </div>
      )}

      <div className="pdf-main">
        {side && (
          <nav className="pdf-side" aria-label="Pages and contents">
            <div className="pdf-switch">
              <button type="button" aria-pressed={side === 'pages'} onClick={() => setPdfPrefs({ side: 'pages' })}>Pages</button>
              <button type="button" aria-pressed={side === 'outline'} onClick={() => setPdfPrefs({ side: 'outline' })}>Contents</button>
            </div>
            <div className="pdf-side-list">
              {side === 'pages' && doc && Array.from({ length: state.pages }, (_, i) => (
                <Thumbnail key={i} doc={doc} page={i + 1} ratio={ratio} current={state.page === i + 1} onOpen={() => paneRef.current?.goTo({ page: i + 1 })} />
              ))}
              {side === 'outline' && outline && (outline.length
                ? <Outline items={outline} onOpen={(item) => (item.url ? window.reves.app.openUrl(item.url) : item.dest && paneRef.current?.openLink(item.dest))} />
                : <p className="pdf-empty">This PDF has no table of contents.</p>)}
            </div>
          </nav>
        )}
        <div ref={bodyRef} className="pdf-body">
          {(state.status === 'loading' || state.status === 'error') && (
            <p className="pdf-note" role="status">{state.status === 'loading' ? 'Loading…' : state.message}</p>
          )}
        </div>
      </div>
      <div className="pdf-progress" aria-hidden="true"><i style={{ transform: `scaleX(${ready ? state.progress : 0})` }} /></div>
    </div>
  )
}

/** The reader inside a tab, for PDFs opened from the sidebar, a base or search. */
export function PdfTab({ path, title }: { path: string; title: string }): JSX.Element {
  return (
    <PdfReader
      path={path}
      title={title}
      place={lastPlace(path) ?? { page: 1 }}
      onFullscreen={(place, onClose) => openPdfFullscreen({ path, title, place, onClose })}
    />
  )
}

/** Shows the PDF that was opened in full screen, over everything else. */
export function PdfFullscreen(): JSX.Element | null {
  const open = usePdfReader((s) => s.open)
  const ref = useRef<HTMLDivElement>(null)

  const close = (place: PdfPlace): void => {
    const current = usePdfReader.getState().open
    if (!current) return
    usePdfReader.setState({ open: null })
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
    current.onClose(place)
  }

  useEffect(() => {
    if (!open) return
    const before = document.activeElement as HTMLElement | null
    // Esc can leave full screen without the page hearing the key
    const onChange = (): void => {
      if (!document.fullscreenElement) ref.current?.querySelector<HTMLElement>('[aria-label="Close (Esc)"]')?.click()
    }
    document.addEventListener('fullscreenchange', onChange)
    return () => {
      document.removeEventListener('fullscreenchange', onChange)
      before?.focus?.({ preventScroll: true })
    }
  }, [open])

  if (!open) return null
  return createPortal(
    <div ref={ref} role="dialog" aria-modal="true" aria-label={open.title} className="pdf-full">
      <PdfReader key={open.path} path={open.path} title={open.title} place={open.place} onClose={close} />
    </div>,
    document.body
  )
}
