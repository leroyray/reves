import { isSamePath } from '@shared/utils'
import { useAppStore } from '@/store/useAppStore'
import { mergeText } from './textMerge'

/** `synced` text was typed in another editor, so it is not this editor's to undo */
export type NoteUpdate = 'state' | 'text' | 'synced'
type Listener = (update: NoteUpdate) => void

const toLf = (text: string): string => text.replace(/\r\n/g, '\n')
const autoSaves = (): boolean => useAppStore.getState().config.settings.autoSave

/**
 * A note that is open in one or more editors. They share its text and its saves, so that
 * none of them takes the work of another for a change by another program.
 */
export class OpenNote {
  latest = ''
  saved = ''
  saving = false
  lastSavedAt: number | null = null
  /** Why the last save did not work */
  error: string | null = null
  loaded = false
  /** The outside change question is on screen */
  asking = false
  ready: Promise<void> = Promise.resolve()

  private readonly listeners = new Set<Listener>()
  private queue: Promise<void> = Promise.resolve()
  /** Texts written lately, as the report of a write can come after the next one */
  private recent: string[] = []
  private timer: ReturnType<typeof setTimeout> | undefined
  private readonly unwatch: () => void

  constructor(private path: string) {
    this.unwatch = window.reves.fs.onChange((event) => {
      if (event.event !== 'unlink' && isSamePath(event.path, this.path)) void this.checkDisk()
    })
  }

  get dirty(): boolean {
    return this.latest !== this.saved
  }

  /** Windows line endings are kept in files that already use them */
  get crlf(): boolean {
    return this.saved.includes('\r\n')
  }

  matches(path: string): boolean {
    return isSamePath(this.path, path)
  }

  attach(path: string, listener: Listener): void {
    this.path = path
    this.listeners.add(listener)
    if (this.listeners.size === 1) {
      this.loaded = false
      this.ready = this.load()
    }
  }

  detach(listener: Listener): void {
    this.listeners.delete(listener)
    if (this.listeners.size > 0) return
    clearTimeout(this.timer)
    if (this.loaded && autoSaves()) void this.save()
    void this.queue.then(() => {
      if (this.listeners.size > 0 || !notes.delete(this)) return
      this.unwatch()
    })
  }

  /** Takes over new text and saves it after a pause */
  change(next: string, source?: Listener): void {
    this.latest = next
    this.tell('synced', source)
    if (!autoSaves()) return
    clearTimeout(this.timer)
    this.timer = setTimeout(() => void this.save(), useAppStore.getState().config.settings.autoSaveDelayMs)
  }

  save(): Promise<void> {
    // Saves run one after another so an older version can never land last
    this.queue = this.queue.then(() => this.write()).catch(() => {})
    return this.queue
  }

  private async write(): Promise<void> {
    const text = this.latest
    if (text === this.saved) return
    this.saving = true
    this.recent = [...this.recent.slice(-4), text]
    this.tell('state')
    const res = await window.reves.fs.writeFileText(this.path, text, true)
    this.saving = false
    this.error = res.ok ? null : (res.error ?? 'Failed to save note.')
    if (res.ok) {
      this.saved = text
      this.lastSavedAt = Date.now()
    } else {
      useAppStore.getState().notify(this.error!, 'error')
    }
    this.tell('state')
  }

  private async load(): Promise<void> {
    // The last save of an editor that just closed comes first
    await this.queue
    const res = await window.reves.fs.readFileText(this.path)
    if (res.ok && typeof res.data === 'string') {
      this.latest = this.saved = res.data
    } else {
      useAppStore.getState().notify(res.error ?? 'Could not read note.', 'error')
    }
    this.loaded = true
    this.tell('text')
  }

  /** Follows changes that were not made in an editor: link updates, other programs, sync */
  private async checkDisk(): Promise<void> {
    if (this.asking || !this.loaded) return
    const disk = await this.readChanged()
    if (disk === null) return
    if (!this.dirty) return this.adopt(disk)

    const own = await window.reves.fs.isOwnText(this.path, disk)
    // Something may have happened during the wait
    if (this.asking || disk === this.saved || this.recent.includes(disk)) return
    if (!this.dirty) return this.adopt(disk)
    if (own.data) {
      const merged = mergeText(toLf(this.saved), toLf(this.latest), toLf(disk))
      this.saved = disk
      this.latest = this.crlf ? merged.replace(/\n/g, '\r\n') : merged
      this.tell('text')
      this.change(this.latest)
      return
    }

    clearTimeout(this.timer)
    this.asking = true
    const reload = await useAppStore.getState().confirm({
      title: 'Note changed on disk',
      message: 'Another program changed this note while you had unsaved edits.',
      confirmLabel: 'Load Disk Version',
      cancelLabel: 'Keep My Edits',
      variant: 'warning'
    })
    this.asking = false
    if (reload) {
      // It may have changed again while the question was open
      const now = await window.reves.fs.readFileText(this.path)
      this.adopt(now.ok && typeof now.data === 'string' ? now.data : disk)
    } else {
      this.saved = disk
      await this.save()
    }
  }

  /** What is on disk, or null when that came from here */
  private async readChanged(): Promise<string | null> {
    const res = await window.reves.fs.readFileText(this.path)
    if (!res.ok || typeof res.data !== 'string') return null
    return res.data === this.saved || this.recent.includes(res.data) ? null : res.data
  }

  private adopt(disk: string): void {
    clearTimeout(this.timer)
    // Another program may bring back one of these later
    this.recent = []
    this.latest = this.saved = disk
    this.tell('text')
  }

  private tell(update: NoteUpdate, source?: Listener): void {
    for (const listener of [...this.listeners]) listener(listener === source ? 'state' : update)
  }
}

const notes = new Set<OpenNote>()
const findNote = (path: string): OpenNote | undefined => [...notes].find((n) => n.matches(path))

export function openNote(path: string, listener: Listener): OpenNote {
  let note = findNote(path)
  if (!note) {
    note = new OpenNote(path)
    notes.add(note)
  }
  note.attach(path, listener)
  return note
}

/**
 * Changes a note from outside its editor. `change` gives null to leave it as it is.
 * An open note is changed where it is open, so nothing typed in the meantime is lost.
 */
export async function rewriteNote(path: string, change: (text: string) => string | null): Promise<{ ok: boolean; error?: string }> {
  const note = findNote(path)
  await note?.ready
  // Without auto-save, edits that wait for a save must not be saved along
  if (note?.loaded && (autoSaves() || !note.dirty)) {
    const next = change(note.latest)
    if (next === null) return { ok: true }
    note.change(next)
    await note.save()
    return note.error ? { ok: false, error: note.error } : { ok: true }
  }
  const res = await window.reves.fs.readFileText(path)
  if (!res.ok || res.data === undefined) return { ok: false, error: res.error ?? 'The note could not be read.' }
  const next = change(res.data)
  return next === null ? { ok: true } : window.reves.fs.writeFileText(path, next, true)
}
