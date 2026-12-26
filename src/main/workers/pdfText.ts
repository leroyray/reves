import fs from 'fs/promises'

// Runs in its own process: reading a long PDF would freeze the window, and the PDF library
// loads a native module that can hang inside a worker thread
const { parentPort } = process
parentPort.on('message', async ({ data: { id, path } }: { data: { id: number; path: string } }) => {
  try {
    // Handing the parser over directly: PDF.js cannot start its own web worker here
    Object.assign(globalThis, {
      pdfjsWorker: await import('pdfjs-dist/legacy/build/pdf.worker.mjs')
    })
    const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs')
    const data = new Uint8Array(await fs.readFile(path))
    const task = getDocument({ data, verbosity: 0, isEvalSupported: false, useSystemFonts: false })
    const doc = await task.promise
    const pages: string[] = []
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n)
      const content = await page.getTextContent()
      pages.push(
        content.items.map((item) => ('str' in item ? item.str + (item.hasEOL ? '\n' : '') : '')).join('')
      )
      page.cleanup()
    }
    await task.destroy()
    parentPort.postMessage({ id, text: pages.join('\n') })
  } catch (err) {
    parentPort.postMessage({ id, error: err instanceof Error ? err.message : String(err) })
  }
})
