import { useEffect, useMemo, useState } from 'react'
import { CalendarDays, ChevronLeft, ChevronRight, FilePlus, FileText, Files, Pause, Play, RotateCcw, Search, Settings, Share2 } from 'lucide-react'
import { create } from 'zustand'
import type { NoteMeta } from '@shared/types'
import { isSamePath, NO_TAGS } from '@shared/utils'
import { parseBannerSource } from '@/modules/editor/embedUtils'
import { resolveMediaUrl } from '@/modules/editor/hydrateMarkdown'
import { getDefaultNoteDir, useAppStore } from '@/store/useAppStore'
import { openDailyNote } from '../dailyNotes'
import { absolutePath, useDashboardStore } from '../dashboardStore'
import { addDays, dayKey, formatTime, startOfWeek, useNow, weekdayNames } from '../time'
import { IconButton } from '../ui'

export function ClockWidget({ zones }: { zones: string[] }): JSX.Element {
  const clock24h = useAppStore((s) => s.config.settings.clock24h)
  const now = useNow()
  return (
    <div className="hm-clock">
      <time>{formatTime(now, clock24h, { seconds: true })}</time>
      <p>{now.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}</p>
      {zones.map((z) => (
        <div key={z} className="hm-zone"><span>{z.split('/').pop()?.replace(/_/g, ' ')}</span><b>{formatTime(now, clock24h, { timeZone: z })}</b></div>
      ))}
    </div>
  )
}

export function CalendarWidget(): JSX.Element {
  const { dailyNoteFolder, weekStartsMonday } = useAppStore((s) => s.config.settings)
  const revision = useAppStore((s) => s.indexRevision)
  const today = useNow('minute')
  const [month, setMonth] = useState(() => new Date(today.getFullYear(), today.getMonth(), 1))
  const [existing, setExisting] = useState<Set<string>>(new Set())

  useEffect(() => {
    if (dailyNoteFolder === null) return setExisting(new Set())
    window.reves.index.listNotes().then((res) =>
      setExisting(new Set((res.data ?? []).filter((n) => n.folder === dailyNoteFolder).map((n) => n.stem)))
    )
  }, [dailyNoteFolder, revision])

  const first = startOfWeek(month, weekStartsMonday)
  const step = (by: number): void => setMonth(new Date(month.getFullYear(), month.getMonth() + by, 1))
  return (
    <div className="hm-cal">
      <div className="hm-cal-head">
        <IconButton label="Previous month" onClick={() => step(-1)}><ChevronLeft /></IconButton>
        <button type="button" className="hm-link" title="Back to this month" onClick={() => setMonth(new Date(today.getFullYear(), today.getMonth(), 1))}>
          {month.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}
        </button>
        <IconButton label="Next month" onClick={() => step(1)}><ChevronRight /></IconButton>
      </div>
      <div className="hm-cal-grid">
        {weekdayNames(weekStartsMonday).map((n) => <span key={n}>{n.slice(0, 2)}</span>)}
        {Array.from({ length: 42 }, (_, i) => {
          const day = addDays(first, i)
          const key = dayKey(day)
          const has = existing.has(key)
          return (
            <button key={key} type="button" data-day={key} data-note={has || undefined}
              aria-label={`${day.toLocaleDateString('en-US', { month: 'long', day: 'numeric' })}: ${has ? 'open' : 'create'} daily note`}
              title={has ? 'Open daily note' : 'Create daily note'}
              aria-current={key === dayKey(today) ? 'date' : undefined}
              className={day.getMonth() === month.getMonth() ? '' : 'is-other'}
              onClick={() => void openDailyNote(day)}>{day.getDate()}</button>
          )
        })}
      </div>
    </div>
  )
}

export function DraftWidget({ config, onChange }: {
  config: { title?: string; body?: string; folder?: string }
  onChange: (patch: { title?: string; body?: string }) => void
}): JSX.Element {
  const createNoteAt = useAppStore((s) => s.createNoteAt)
  const root = useDashboardStore((s) => s.root)
  const defaultFolder = useAppStore((s) => s.config.settings.defaultNewNoteFolder)
  const [busy, setBusy] = useState(false)
  const { title = '', body = '', folder } = config
  const target = folder || defaultFolder
  const canSave = Boolean(title.trim() || body.trim()) && !busy

  const finish = async (): Promise<void> => {
    if (!canSave || !root) return
    setBusy(true)
    // Without a title, the first line names the note
    const firstLine = body.trim().split('\n')[0]?.replace(/^#+\s*/, '').slice(0, 60)
    const name = title.trim() || firstLine || `Draft ${dayKey(new Date())}`
    const ok = await createNoteAt(folder ? absolutePath(root, folder) : getDefaultNoteDir(), name, `${body.trim()}\n`, true)
    // The draft is only cleared once the file exists
    if (ok) onChange({ title: '', body: '' })
    setBusy(false)
  }
  return (
    <form className="hm-draft" onSubmit={(e) => { e.preventDefault(); void finish() }}
      onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void finish() } }}>
      <input aria-label="Draft title" placeholder="Title" value={title} onChange={(e) => onChange({ title: e.target.value })} />
      <textarea aria-label="Draft text" placeholder="Start writing. Markdown works here." value={body} onChange={(e) => onChange({ body: e.target.value })} />
      <footer><small title="Where the note is created">{target || 'Workspace root'}</small>
        <button type="submit" className="hm-btn hm-btn-main" disabled={!canSave} title="Ctrl+Enter">Create note</button></footer>
    </form>
  )
}

export function TextWidget({ text, onChange }: { text: string; onChange: (text: string) => void }): JSX.Element {
  return <textarea className="hm-text" aria-label="Text" placeholder="Click to write…" value={text} onChange={(e) => onChange(e.target.value)} />
}

export function ShortcutsWidget(): JSX.Element {
  const openModule = useAppStore((s) => s.openModule)
  const createNote = useAppStore((s) => s.createNote)
  const updateSettings = useAppStore((s) => s.updateSettings)
  const items: [string, JSX.Element, () => void][] = [
    ['daily', <CalendarDays key="i" />, () => void openDailyNote(new Date())],
    ['search', <Search key="i" />, () => {
      // Use the search box on this page if there is one, otherwise the one in the sidebar
      if (document.querySelector('.hm-search input')) window.dispatchEvent(new Event('reves:focus-search'))
      else void updateSettings({ sidebarOpen: true }).then(() => window.dispatchEvent(new Event('reves:focus-sidebar-search')))
    }],
    ['graph', <Share2 key="i" />, () => openModule('graph')],
    ['new', <FilePlus key="i" />, () => void createNote()],
    ['notes', <Files key="i" />, () => openModule('notes')],
    ['settings', <Settings key="i" />, () => openModule('settings')]
  ]
  return (
    <div className="hm-shortcuts">
      {items.map(([label, icon, run]) => <button key={label} type="button" onClick={run}>{icon}<span>{label}</span></button>)}
    </div>
  )
}

export interface NotesConfig { source?: 'recent' | 'favorites' | 'folder' | 'tag'; folder?: string; tag?: string; view?: 'list' | 'covers' }

function Cover({ note }: { note: NoteMeta }): JSX.Element {
  const [url, setUrl] = useState<string | null>(null)
  const source = parseBannerSource(note.frontmatter.banner)
  useEffect(() => {
    let stale = false
    setUrl(null)
    if (source) void resolveMediaUrl(source, note.path).then((u) => !stale && setUrl(u))
    return () => { stale = true }
  }, [source, note.path])
  return url ? <img src={url} alt="" loading="lazy" /> : <span className="hm-card-blank"><FileText /></span>
}

export function NotesWidget({ config }: { config: NotesConfig }): JSX.Element {
  const revision = useAppStore((s) => s.indexRevision)
  const favorites = useAppStore((s) => s.metadata.favoritePaths)
  const openFileTab = useAppStore((s) => s.openFileTab)
  const [notes, setNotes] = useState<NoteMeta[]>([])
  useEffect(() => { window.reves.index.listNotes().then((res) => setNotes(res.data ?? [])) }, [revision])
  const { source = 'recent', folder = '', tag = '', view = 'list' } = config
  const shown = useMemo(() => notes.filter((n) => {
    if (source === 'favorites') return favorites.some((p) => isSamePath(p, n.path))
    if (source === 'folder') return !folder || n.folder === folder || n.folder.startsWith(`${folder}/`)
    if (source === 'tag') return tag === NO_TAGS ? n.tags.length === 0 : n.tags.some((t) => t === tag || t.startsWith(`${tag}/`))
    return true
  }).slice(0, 40), [notes, source, folder, tag, favorites])

  if (shown.length === 0) return <div className="hm-empty"><p>No notes here yet.</p></div>
  return view === 'covers' ? (
    <div className="hm-cards">
      {shown.map((n) => <div key={n.path} className="hm-card"><button type="button" className="hm-card-open" onClick={() => openFileTab(n.path)}><Cover note={n} /><span>{n.stem}</span></button></div>)}
    </div>
  ) : (
    <ul className="hm-list">
      {shown.map((n) => (
        <li key={n.path}><button type="button" title={n.relativePath} onClick={() => openFileTab(n.path)}><FileText /><span>{n.stem}</span>
          <small>{new Date(n.modifiedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</small></button></li>
      ))}
    </ul>
  )
}

interface Timer { endsAt: number | null; left: number | null }
/** Kept outside the page, so the timer runs on while you work in a note */
const useTimers = create<Record<string, Timer>>(() => ({}))
const alarms = new Map<string, ReturnType<typeof setTimeout>>()

function chime(): void {
  try {
    const audio = new AudioContext()
    const tone = audio.createOscillator()
    const level = audio.createGain()
    tone.frequency.value = 660
    level.gain.setValueAtTime(0.12, audio.currentTime)
    level.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + 1.2)
    tone.connect(level).connect(audio.destination)
    tone.start()
    tone.stop(audio.currentTime + 1.2)
    tone.onended = () => void audio.close()
  } catch {
    // The message on screen is enough
  }
}

export function PomodoroWidget({ id, pageId, config }: {
  id: string
  pageId: string
  config: { minutes?: number; day?: string; count?: number }
}): JSX.Element {
  const timer = useTimers((s) => s[id]) ?? { endsAt: null, left: null }
  const now = useNow()
  const length = (config.minutes ?? 25) * 60_000
  const left = timer.endsAt ? Math.max(0, timer.endsAt - now.getTime()) : (timer.left ?? length)
  const today = dayKey(now)
  const count = config.day === today ? (config.count ?? 0) : 0
  const set = (t: Timer): void => {
    clearTimeout(alarms.get(id))
    useTimers.setState({ [id]: t })
  }
  const start = (): void => {
    set({ endsAt: Date.now() + left, left: null })
    alarms.set(id, setTimeout(() => {
      useTimers.setState({ [id]: { endsAt: null, left: null } })
      const { data, updateConfig } = useDashboardStore.getState()
      const page = [data?.home, ...(data?.hubs ?? [])].find((p) => p?.id === pageId)
      const saved = page?.widgets.find((w) => w.id === id)?.config
      const day = dayKey(new Date())
      updateConfig(pageId, id, { day, count: (saved?.day === day ? Number(saved.count ?? 0) : 0) + 1 })
      useAppStore.getState().notify('Focus session finished. Take a break.', 'success')
      chime()
    }, left))
  }
  const secs = Math.ceil(left / 1000)
  return (
    <div className="hm-pomo">
      <time>{Math.floor(secs / 60)}:{String(secs % 60).padStart(2, '0')}</time>
      <div>
        {timer.endsAt
          ? <IconButton label="Pause" onClick={() => set({ endsAt: null, left })}><Pause /></IconButton>
          : <IconButton label="Start" onClick={start}><Play /></IconButton>}
        <IconButton label="Reset" onClick={() => set({ endsAt: null, left: null })}><RotateCcw /></IconButton>
      </div>
      <small>today: {count}</small>
    </div>
  )
}
