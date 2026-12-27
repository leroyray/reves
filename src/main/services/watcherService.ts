import { watch as watchFolder, type FSWatcher } from 'fs'
import fs from 'fs/promises'
import path from 'path'
import type { FsChangeEvent } from '@shared/types'
import { REVES_DIR_NAME } from './workspaceService'

const SETTLE_MS = 120
const IGNORED = new Set([REVES_DIR_NAME, '.git', 'node_modules'])

interface Entry {
  path: string
  isDir: boolean
  size: number
  mtimeMs: number
}

/** Windows treats "Note.md" and "note.md" as the same file */
const keyOf = (target: string): string => target.toLowerCase()
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/** Null when nothing is there (any more) */
async function look(target: string): Promise<Entry | null> {
  try {
    const stat = await fs.stat(target)
    return { path: target, isDir: stat.isDirectory(), size: stat.size, mtimeMs: stat.mtimeMs }
  } catch {
    return null
  }
}

/**
 * Reports changes in a workspace through a single watch on its top folder. Watching each folder
 * by itself keeps them all open, and Windows does not rename a folder with an open one inside.
 */
class WorkspaceWatch {
  private readonly watcher: FSWatcher
  private readonly known = new Map<string, Entry>()
  private readonly timers = new Map<string, NodeJS.Timeout>()
  private readonly ready: Promise<void>
  private scanned = false
  private closed = false

  constructor(
    private readonly root: string,
    private readonly emit: (event: FsChangeEvent) => void
  ) {
    this.watcher = watchFolder(root, { recursive: true }, (_type, name) => {
      // Without a name, more happened at once than Windows could report
      const target = name ? path.join(root, name) : root
      if (this.isIgnored(target)) return
      const key = keyOf(target)
      clearTimeout(this.timers.get(key))
      const early = !this.scanned
      this.timers.set(
        key,
        setTimeout(() => {
          this.timers.delete(key)
          void this.settle(target, early)
        }, SETTLE_MS)
      )
    })
    this.watcher.on('error', () => {
      // The folder itself was removed, or its drive was unplugged
    })
    this.ready = this.scan(root, false).then(() => {
      this.scanned = true
    })
  }

  close(): void {
    this.closed = true
    this.timers.forEach((timer) => clearTimeout(timer))
    this.watcher.close()
  }

  private isIgnored(target: string): boolean {
    return path.relative(this.root, target).split(path.sep).some((part) => IGNORED.has(part))
  }

  private report(event: FsChangeEvent['event'], target: string): void {
    if (!this.closed) this.emit({ event, path: target, workspacePath: this.root })
  }

  /** `early` changes came in before the first scan, which may have seen them already */
  private async settle(target: string, early: boolean): Promise<void> {
    await this.ready
    if (target === this.root) return this.rescan()

    let entry = await look(target)
    // A file that is still being written is reported once it is complete
    while (entry && !entry.isDir && !this.closed) {
      await sleep(SETTLE_MS)
      const next = await look(target)
      const done = next?.size === entry.size && next.mtimeMs === entry.mtimeMs
      entry = next
      if (done) break
    }
    if (this.closed) return
    if (!entry) {
      this.forget(target)
      return
    }
    // The name on disk, as the old name still answers after only its capitals changed
    const real = await fs.realpath(target).catch(() => target)
    if (keyOf(real) === keyOf(target)) entry.path = real
    const isNew = this.note(entry, true, early)
    if (entry.isDir && isNew) await this.scan(entry.path, true)
  }

  /** Remembers what is on disk, and reports what is different. True for something new. */
  private note(entry: Entry, tell: boolean, force = false): boolean {
    const key = keyOf(entry.path)
    let before = this.known.get(key)
    if (before && (before.path !== entry.path || before.isDir !== entry.isDir)) {
      this.forget(before.path)
      before = undefined
    }
    this.known.set(key, entry)
    if (!tell) return !before
    if (!before) this.report(entry.isDir ? 'addDir' : 'add', entry.path)
    else if (!entry.isDir && (force || before.size !== entry.size || before.mtimeMs !== entry.mtimeMs)) this.report('change', entry.path)
    return !before
  }

  /** Something was removed. For a folder, that includes everything in it. */
  private forget(target: string): void {
    const entry = this.known.get(keyOf(target))
    if (!entry) return
    this.known.delete(keyOf(target))
    if (entry.isDir) {
      const inside = keyOf(target) + path.sep
      for (const key of this.known.keys()) if (key.startsWith(inside)) this.known.delete(key)
    }
    this.report(entry.isDir ? 'unlinkDir' : 'unlink', entry.path)
  }

  private async scan(dir: string, tell: boolean, seen?: Set<string>): Promise<void> {
    const names = await fs.readdir(dir).catch(() => [] as string[])
    const targets = names.map((name) => path.join(dir, name)).filter((target) => !this.isIgnored(target))
    const entries = await Promise.all(targets.map(look))
    for (const entry of entries) {
      if (this.closed) return
      if (!entry) continue
      seen?.add(keyOf(entry.path))
      this.note(entry, tell)
      if (entry.isDir) await this.scan(entry.path, tell, seen)
    }
  }

  private async rescan(): Promise<void> {
    // An unplugged drive must not look like an empty workspace
    if (!(await look(this.root))) return
    const before = [...this.known.values()]
    const seen = new Set<string>()
    await this.scan(this.root, true, seen)
    for (const { path: target } of before) if (!seen.has(keyOf(target)) && !(await look(target))) this.forget(target)
  }
}

export class WatcherService {
  private current: WorkspaceWatch | null = null
  private currentRoot: string | null = null

  constructor(private readonly emit: (event: FsChangeEvent) => void) {}

  async watch(workspacePath: string): Promise<void> {
    const resolved = path.resolve(workspacePath)
    if (this.currentRoot === resolved && this.current) return
    await this.stop()
    try {
      this.current = new WorkspaceWatch(resolved, this.emit)
      this.currentRoot = resolved
    } catch {
      // The folder is not there. Opening it reports that.
    }
  }

  async stop(): Promise<void> {
    this.current?.close()
    this.current = null
    this.currentRoot = null
  }
}
