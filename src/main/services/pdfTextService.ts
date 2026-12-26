import { app, utilityProcess, type UtilityProcess } from 'electron'
import crypto from 'crypto'
import fs from 'fs/promises'
import path from 'path'
import pdfTextPath from '../workers/pdfText?modulePath'

interface PdfFile {
  path: string
  size: number
  modifiedAt: number
}

const TIMEOUT_MS = 60_000

/** Extracts PDF text one file at a time in the background and remembers it between launches. */
export class PdfTextService {
  private texts = new Map<string, { stamp: string; text: string }>()
  private queue = new Map<string, PdfFile>()
  private running = false
  private worker: UtilityProcess | null = null
  private nextId = 0

  constructor(private onProgress: () => void) {}

  get pending(): number {
    return this.queue.size
  }

  getText(filePath: string): string {
    return this.texts.get(filePath.toLowerCase())?.text ?? ''
  }

  /** Replaces the work list, for a newly opened workspace. */
  reset(files: PdfFile[]): void {
    this.queue.clear()
    const keep = new Set(files.map((f) => f.path.toLowerCase()))
    for (const key of this.texts.keys()) if (!keep.has(key)) this.texts.delete(key)
    files.forEach((f) => this.add(f))
  }

  add(file: PdfFile): void {
    const key = file.path.toLowerCase()
    if (this.texts.get(key)?.stamp === this.stamp(file)) return
    this.queue.set(key, file)
    void this.run()
  }

  remove(filePath: string): void {
    this.texts.delete(filePath.toLowerCase())
    this.queue.delete(filePath.toLowerCase())
  }

  private stamp(file: PdfFile): string {
    return `${file.size}:${Math.round(file.modifiedAt)}`
  }

  private async run(): Promise<void> {
    if (this.running) return
    this.running = true
    let changed = false
    while (this.queue.size > 0) {
      const [key, file] = this.queue.entries().next().value as [string, PdfFile]
      const text = await this.load(file)
      // Skip the result if the file was removed or replaced meanwhile
      if (this.queue.get(key) === file) {
        this.queue.delete(key)
        this.texts.set(key, { stamp: this.stamp(file), text })
        changed = true
      }
    }
    this.running = false
    this.worker?.kill()
    this.worker = null
    if (changed) this.onProgress()
  }

  private async load(file: PdfFile): Promise<string> {
    const dir = path.join(app.getPath('userData'), 'pdf-text')
    const name = crypto.createHash('sha1').update(file.path.toLowerCase()).digest('hex')
    const cachePath = path.join(dir, `${name}.json`)
    try {
      const cached = JSON.parse(await fs.readFile(cachePath, 'utf-8'))
      if (cached.stamp === this.stamp(file)) return String(cached.text)
    } catch {
      // Not read before
    }
    const text = await this.extract(file.path)
    if (text === null) return ''
    try {
      await fs.mkdir(dir, { recursive: true })
      await fs.writeFile(cachePath, JSON.stringify({ stamp: this.stamp(file), text }), 'utf-8')
    } catch {
      // The cache only saves time
    }
    return text
  }

  /** Null when the PDF is damaged, locked, or takes too long. */
  private extract(filePath: string): Promise<string | null> {
    return new Promise((resolve) => {
      const worker = (this.worker ??= utilityProcess.fork(pdfTextPath, [], { serviceName: 'Rêves PDF text' }))
      const id = ++this.nextId
      const finish = (text: string | null, restart: boolean): void => {
        clearTimeout(timer)
        worker.off('message', onMessage)
        worker.off('exit', onExit)
        if (restart) {
          worker.kill()
          this.worker = null
        }
        resolve(text)
      }
      const onMessage = (msg: { id: number; text?: string }): void => {
        if (msg.id === id) finish(msg.text ?? null, false)
      }
      const onExit = (): void => finish(null, true)
      const timer = setTimeout(() => finish(null, true), TIMEOUT_MS)
      worker.on('message', onMessage)
      worker.on('exit', onExit)
      worker.postMessage({ id, path: filePath })
    })
  }
}
