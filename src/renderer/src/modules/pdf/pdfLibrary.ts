/// <reference types="vite/client" />
import type * as Pdf from 'pdfjs-dist'
import type * as PdfWeb from 'pdfjs-dist/web/pdf_viewer.mjs'
import { toFileUrl } from '@/modules/editor/fileUrl'

interface Library {
  pdf: typeof Pdf
  web: typeof PdfWeb
  worker: Pdf.PDFWorker
}

// Character tables for Asian text and stand-ins for fonts a PDF names but does not contain
const CMAPS = import.meta.glob<string>('../../../../../node_modules/pdfjs-dist/cmaps/*.bcmap', {
  query: '?url',
  import: 'default'
})
const FONTS = import.meta.glob<string>('../../../../../node_modules/pdfjs-dist/standard_fonts/*.{pfb,ttf}', {
  query: '?url',
  import: 'default'
})

async function readAsset(files: Record<string, () => Promise<string>>, name: string): Promise<Uint8Array> {
  const key = Object.keys(files).find((k) => k.endsWith(`/${name}`))
  if (!key) throw new Error(`Missing PDF resource ${name}`)
  const url = await files[key]()
  // Small files are built into the code as text
  if (url.startsWith('data:')) return Uint8Array.from(atob(url.slice(url.indexOf(',') + 1)), (c) => c.charCodeAt(0))
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest()
    request.open('GET', url)
    request.responseType = 'arraybuffer'
    request.onload = () => resolve(new Uint8Array(request.response as ArrayBuffer))
    request.onerror = () => reject(new Error(`Could not read ${name}`))
    request.send()
  })
}

class CMapReader {
  async fetch({ name }: { name: string }): Promise<{ cMapData: Uint8Array; isCompressed: boolean }> {
    return { cMapData: await readAsset(CMAPS, `${name}.bcmap`), isCompressed: true }
  }
}
class FontReader {
  fetch({ filename }: { filename: string }): Promise<Uint8Array> {
    return readAsset(FONTS, filename)
  }
}

let library: Promise<Library> | null = null

/** Loaded the first time a PDF is shown, so notes without one stay quick to open. */
export function loadPdfLibrary(): Promise<Library> {
  library ??= (async () => {
    const pdf = await import('pdfjs-dist')
    Object.assign(globalThis, { pdfjsLib: pdf }) // The viewer looks for it here
    const [web, { default: PdfWorker }] = await Promise.all([
      import('pdfjs-dist/web/pdf_viewer.mjs'),
      import('pdfjs-dist/build/pdf.worker.min.mjs?worker')
    ])
    return { pdf, web, worker: new pdf.PDFWorker({ port: new PdfWorker() as unknown as null }) }
  })()
  library.catch(() => {
    library = null
  })
  return library
}

/** Reads only the parts of the file that are looked at, so long PDFs open quickly. */
export function openPdf({ pdf, worker }: Library, path: string): Pdf.PDFDocumentLoadingTask {
  return pdf.getDocument({
    url: toFileUrl(path),
    worker,
    verbosity: 0,
    isEvalSupported: false,
    disableAutoFetch: true,
    disableStream: true,
    rangeChunkSize: 262144,
    useWorkerFetch: false,
    CMapReaderFactory: CMapReader,
    StandardFontDataFactory: FontReader
  })
}
