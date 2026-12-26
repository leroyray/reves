import { normalizePath } from '@shared/utils'
import { PDF_LOADING, PdfPane, type PdfPlace, type PdfState } from './pdfPane'
import { lastPlace, openPdfFullscreen, rememberPlace } from './pdfReaderStore'

const icon = (d: string): string => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`
const FILE = icon('M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M8 13h8M8 17h5')
const MINUS = icon('M5 12h14')
const PLUS = icon('M5 12h14M12 5v14')
const EXPAND = icon('M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7')

/** How long a PDF stays loaded after it scrolls out of sight */
const KEEP_MS = 15000

interface Embed {
  show: () => void
  hide: () => void
}
const embeds = new WeakMap<Element, Embed>()

// Notes can hold dozens of PDFs, so only those in sight are loaded. Leaving the note also counts as
// going out of sight, which is how closed notes let go of their PDFs.
const watcher = new IntersectionObserver((entries) => {
  for (const entry of entries) {
    const embed = embeds.get(entry.target)
    if (entry.isIntersecting) embed?.show()
    else embed?.hide()
  }
})

/** The viewer shown for ![[file.pdf]] in a note. */
export function createPdfEmbed(path: string, label: string | undefined, startPage: number | undefined): HTMLElement {
  const title = label ?? normalizePath(path).split('/').pop()!.replace(/\.pdf$/i, '')
  const key = `${normalizePath(path).toLowerCase()}#${startPage ?? ''}`
  const el = document.createElement('div')
  el.className = 'pdf-embed'
  el.innerHTML = `<div class="pdf-bar">${FILE}<span class="pdf-title"></span><span class="pdf-count"></span><button type="button" data-do="out" title="Zoom out" aria-label="Zoom out">${MINUS}</button><button type="button" data-do="in" title="Zoom in" aria-label="Zoom in">${PLUS}</button><button type="button" data-do="full" title="Read in full screen" aria-label="Read in full screen">${EXPAND}</button></div><div class="pdf-body"><p class="pdf-note" role="status"></p></div><div class="pdf-progress" aria-hidden="true"><i></i></div>`
  const find = <T extends HTMLElement>(selector: string): T => el.querySelector<T>(selector)!
  find('.pdf-title').textContent = title
  find('.pdf-title').title = title

  let pane: PdfPane | null = null
  let timer = 0
  const place = (): PdfPlace => pane?.place ?? lastPlace(key) ?? { page: startPage ?? 1 }

  const render = (s: PdfState): void => {
    el.dataset.status = s.status
    find('.pdf-count').textContent = s.status === 'ready' ? `${s.page} / ${s.pages}` : ''
    find('.pdf-note').textContent = s.status === 'loading' ? 'Loading…' : s.message
    find('.pdf-progress i').style.transform = `scaleX(${s.status === 'ready' ? s.progress : 0})`
  }
  const unload = (): void => {
    clearTimeout(timer)
    if (!pane) return
    if (pane.state.status === 'ready') rememberPlace(key, pane.place)
    pane.destroy()
    pane = null
    render(PDF_LOADING)
  }

  embeds.set(el, {
    show: () => {
      clearTimeout(timer)
      if (pane) return
      pane = new PdfPane(path, place(), 'page-width', true, render)
      find('.pdf-body').append(pane.element)
    },
    hide: () => {
      clearTimeout(timer)
      if (el.isConnected) timer = window.setTimeout(unload, KEEP_MS)
      else unload()
    }
  })
  render(PDF_LOADING)
  watcher.observe(el)

  el.addEventListener('click', (e) => {
    // Links and buttons in here are the PDF's own, not the note's
    e.stopPropagation()
    const action = (e.target as Element).closest<HTMLElement>('[data-do]')?.dataset.do
    if (action === 'in') pane?.zoom(1.15)
    else if (action === 'out') pane?.zoom(1 / 1.15)
    else if (action === 'full') {
      openPdfFullscreen({
        path,
        title,
        place: place(),
        onClose: (at) => {
          rememberPlace(key, at)
          pane?.goTo(at)
        }
      })
    }
  })
  return el
}
