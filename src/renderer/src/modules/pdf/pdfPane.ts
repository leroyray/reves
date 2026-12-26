import type { PDFDocumentLoadingTask, PDFDocumentProxy } from 'pdfjs-dist'
import type { EventBus, PDFLinkService, PDFViewer } from 'pdfjs-dist/web/pdf_viewer.mjs'
import 'pdfjs-dist/web/pdf_viewer.css'
import './pdf.css'
import { loadPdfLibrary, openPdf } from './pdfLibrary'

/** A place in a PDF, in the units of the PDF itself, so it fits any window size and zoom. */
export interface PdfPlace {
  page: number
  left?: number
  top?: number
}

export interface PdfState {
  status: 'loading' | 'ready' | 'password' | 'error'
  message: string
  page: number
  pages: number
  /** 1 is actual size */
  scale: number
  /** How far down the document, 0 to 1 */
  progress: number
  matches: { current: number; total: number }
}

export const PDF_LOADING: PdfState = {
  status: 'loading',
  message: '',
  page: 1,
  pages: 0,
  scale: 1,
  progress: 0,
  matches: { current: 0, total: 0 }
}

const VERTICAL = 0
const ONE_PAGE = 3

/** One PDF on screen: the pages, scrolling, zoom and search. The buttons around it are up to its owner. */
export class PdfPane {
  readonly element = document.createElement('div')
  state = PDF_LOADING
  document: PDFDocumentProxy | null = null
  place: PdfPlace
  private scroller = document.createElement('div')
  private viewer: PDFViewer | null = null
  private links: PDFLinkService | null = null
  private bus: EventBus | null = null
  private task: PDFDocumentLoadingTask | null = null
  private stop = new AbortController()
  private sizes: ResizeObserver | null = null
  private fittedTo = 0

  constructor(
    path: string,
    place: PdfPlace,
    private fit: 'page-width' | 'auto',
    private continuous: boolean,
    private onChange: (state: PdfState) => void
  ) {
    this.place = place
    this.element.className = 'pdf-pane'
    this.scroller.className = 'pdf-scroll'
    this.scroller.tabIndex = 0
    this.scroller.append(document.createElement('div'))
    this.scroller.firstElementChild!.className = 'pdfViewer'
    this.element.append(this.scroller)
    this.load(path).catch((err: unknown) => {
      if (this.stop.signal.aborted) return
      const name = err instanceof Error ? err.name : ''
      this.set({
        status: 'error',
        message: name === 'InvalidPDFException' ? 'This file is damaged or is not a PDF.' : 'This PDF could not be opened.'
      })
    })
  }

  private set(part: Partial<PdfState>): void {
    if (this.stop.signal.aborted) return
    this.state = { ...this.state, ...part }
    this.onChange(this.state)
  }

  private async load(path: string): Promise<void> {
    const library = await loadPdfLibrary()
    const { signal } = this.stop
    if (signal.aborted) return
    const { web } = library

    this.task = openPdf(library, path)
    this.task.onPassword = (answer: (password: string) => void, reason: number) =>
      this.askPassword(answer, reason === library.pdf.PasswordResponses.INCORRECT_PASSWORD)
    const doc = await this.task.promise
    if (signal.aborted) return
    this.document = doc

    const bus = (this.bus = new web.EventBus())
    const links = (this.links = new web.PDFLinkService({ eventBus: bus, externalLinkTarget: 2, ignoreDestinationZoom: true }))
    const viewer = (this.viewer = new web.PDFViewer({
      container: this.scroller,
      eventBus: bus,
      linkService: links,
      findController: new web.PDFFindController({ eventBus: bus, linkService: links }),
      removePageBorders: true,
      abortSignal: signal
    } as ConstructorParameters<typeof web.PDFViewer>[0]))
    links.setViewer(viewer)

    bus.on('pagesinit', () => {
      const { place } = this // Laying out the pages reports page 1 first
      this.fittedTo = this.scroller.clientWidth
      viewer.scrollMode = this.continuous ? VERTICAL : ONE_PAGE
      viewer.currentScaleValue = this.continuous ? this.fit : 'page-fit'
      this.goTo(place)
      this.set({ status: 'ready', message: '', pages: doc.numPages, page: viewer.currentPageNumber, scale: viewer.currentScale })
      requestAnimationFrame(() => this.refit()) // The scrollbar may have come or gone
    })
    bus.on('updateviewarea', ({ location }: { location: { pageNumber: number; left: number; top: number } }) => {
      this.place = { page: location.pageNumber, left: location.left, top: location.top }
      this.measure()
    })
    bus.on('pagechanging', ({ pageNumber }: { pageNumber: number }) => this.set({ page: pageNumber }))
    bus.on('scalechanging', ({ scale }: { scale: number }) => this.set({ scale }))
    const count = ({ matchesCount }: { matchesCount: PdfState['matches'] }): void => this.set({ matches: matchesCount })
    bus.on('updatefindmatchescount', count)
    bus.on('updatefindcontrolstate', count)

    this.scroller.addEventListener('scroll', () => this.measure(), { passive: true, signal })
    this.scroller.addEventListener(
      'wheel',
      (e) => {
        if (!e.ctrlKey) return
        e.preventDefault()
        this.zoom(Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) / 300), [e.clientX, e.clientY])
      },
      { passive: false, signal }
    )
    this.sizes = new ResizeObserver(() => this.refit())
    viewer.setDocument(doc)
    links.setDocument(doc)
    this.sizes.observe(this.scroller)
  }

  /** Fitted pages follow the size of the window and its scrollbar. A chosen zoom stays. */
  private refit(): void {
    const width = this.scroller.clientWidth
    if (!width || width === this.fittedTo || this.state.status !== 'ready' || !this.viewer) return
    this.fittedTo = width
    if (!Number.isNaN(Number(this.viewer.currentScaleValue))) return
    const { place } = this
    this.viewer.currentScaleValue = String(this.viewer.currentScaleValue)
    this.goTo(place)
  }

  private measure(): void {
    if (!this.viewer) return
    const { scrollTop, scrollHeight, clientHeight } = this.scroller
    const { page, pages } = this.state
    const progress = !this.continuous
      ? page / Math.max(1, pages)
      : scrollHeight > clientHeight
        ? Math.min(1, scrollTop / (scrollHeight - clientHeight))
        : 1
    if (Math.abs(progress - this.state.progress) > 0.0005) this.set({ progress })
  }

  private askPassword(answer: (password: string) => void, wrong: boolean): void {
    this.element.querySelector('form')?.remove()
    this.set({ status: 'password', message: '' })
    const form = document.createElement('form')
    form.className = 'pdf-password'
    form.innerHTML =
      '<label>This PDF is protected.<input type="password" placeholder="Password" autocomplete="off"></label><p role="alert"></p><button type="submit">Open</button>'
    form.querySelector('p')!.textContent = wrong ? 'That password did not work.' : ''
    form.addEventListener('submit', (e) => {
      e.preventDefault()
      const { value } = form.querySelector('input')!
      if (!value) return
      form.remove()
      this.set({ status: 'loading' })
      answer(value)
    })
    this.element.append(form)
  }

  goTo({ page, left, top }: PdfPlace): void {
    if (!this.viewer?.pdfDocument) {
      this.place = { page, left, top }
      return
    }
    const pageNumber = Math.max(1, Math.min(this.viewer.pagesCount, page))
    this.viewer.scrollPageIntoView({
      pageNumber,
      destArray: top === undefined ? undefined : [null, { name: 'XYZ' }, left ?? 0, top, null]
    })
  }

  openLink(target: string | unknown[]): void {
    void this.links?.goToDestination(target as string)
  }

  zoom(factor: number, origin?: [number, number]): void {
    this.viewer?.updateScale({ scaleFactor: factor, drawingDelay: 180, origin })
  }

  fitWidth(): void {
    if (this.viewer) this.viewer.currentScaleValue = 'page-width'
  }

  /** One unbroken column of pages, or a single page at a time. */
  setContinuous(continuous: boolean): void {
    if (continuous === this.continuous) return
    this.continuous = continuous
    if (!this.viewer) return
    const { page } = this.place
    this.viewer.scrollMode = continuous ? VERTICAL : ONE_PAGE
    this.viewer.currentScaleValue = continuous ? this.fit : 'page-fit'
    this.goTo({ page })
    this.measure()
  }

  find(query: string, move: 'new' | 'next' | 'previous' = 'new'): void {
    if (!query) this.set({ matches: { current: 0, total: 0 } })
    this.bus?.dispatch(query ? 'find' : 'findbarclose', {
      source: this,
      type: move === 'new' ? '' : 'again',
      query,
      caseSensitive: false,
      entireWord: false,
      highlightAll: true,
      findPrevious: move === 'previous',
      matchDiacritics: false
    })
  }

  focus(): void {
    this.scroller.focus({ preventScroll: true })
  }

  destroy(): void {
    this.stop.abort()
    this.sizes?.disconnect()
    this.viewer?.setDocument(null as unknown as PDFDocumentProxy)
    this.links?.setDocument(null as unknown as PDFDocumentProxy)
    void this.task?.destroy().catch(() => {})
    this.document = null
    this.element.remove()
  }
}
