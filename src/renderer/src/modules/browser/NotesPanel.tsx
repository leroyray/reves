import { useEffect, useRef, useState } from 'react'
import { ChevronDown, FilePlus2, FileText, PanelRight, Plus, TextQuote, X } from 'lucide-react'
import type { NoteMeta } from '@shared/types'
import { isSamePath } from '@shared/utils'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import { MarkdownEditorView } from '@/modules/editor/MarkdownEditorView'
import { useAppStore } from '@/store/useAppStore'
import { addSelection, currentNote, newNote, showNote, useBrowser } from './browserStore'

const nameOf = (path: string): string => path.replace(/\\/g, '/').split('/').pop()!.replace(/\.(md|markdown)$/i, '')

/** Recently used notes first, then by name */
export function useNotes(): { notes: NoteMeta[]; find: (words: string, limit: number) => NoteMeta[] } {
  const revision = useAppStore((s) => s.indexRevision)
  const recent = useAppStore((s) => s.metadata.recentPaths)
  const [notes, setNotes] = useState<NoteMeta[]>([])
  useEffect(() => {
    let cancelled = false
    void window.reves.index.listNotes().then((res) => !cancelled && setNotes(res.data ?? []))
    return () => {
      cancelled = true
    }
  }, [revision])
  const find = (words: string, limit: number): NoteMeta[] => {
    const parts = words.toLowerCase().split(/\s+/).filter(Boolean)
    const rank = (n: NoteMeta): number => {
      const at = recent.findIndex((p) => isSamePath(p, n.path))
      return (parts[0] && n.stem.toLowerCase().startsWith(parts[0]) ? 0 : 1000) + (at < 0 ? 500 : at)
    }
    return notes
      .filter((n) => parts.every((p) => n.stem.toLowerCase().includes(p)))
      .map((n) => ({ n, rank: rank(n) }))
      .sort((a, b) => a.rank - b.rank || a.n.stem.localeCompare(b.n.stem, undefined, { numeric: true }))
      .slice(0, limit)
      .map(({ n }) => n)
  }
  return { notes, find }
}

/** A note beside the web page, in the same editor as everywhere else */
export function NotesPanel({ tabId }: { tabId: string }): JSX.Element {
  const note = useBrowser((s) => s.note)
  const openFileTab = useAppStore((s) => s.openFileTab)
  const revision = useAppStore((s) => s.indexRevision)
  const [path, setPath] = useState<string | null>(null)
  const [choosing, setChoosing] = useState(false)

  useEffect(() => {
    let cancelled = false
    void currentNote().then((found) => !cancelled && setPath(found))
    return () => {
      cancelled = true
    }
    // The revision changes when notes are deleted
  }, [note, revision])

  return (
    <section className="web-notes" aria-label="Notes">
      <header>
        <button type="button" className="web-note-name" aria-expanded={choosing} title="Choose a note" onClick={() => setChoosing(!choosing)}>
          <FileText />
          <span>{path ? nameOf(path) : 'Choose a note'}</span>
          <ChevronDown />
        </button>
        <button type="button" aria-label="Add selected text" title="Add the text selected on the page" onClick={() => void addSelection(tabId)}>
          <TextQuote />
        </button>
        <button type="button" aria-label="New note" title="New note" onClick={() => void newNote('Untitled')}>
          <Plus />
        </button>
        {path && (
          <button type="button" aria-label="Open note in a tab" title="Open in a tab" onClick={() => openFileTab(path)}>
            <PanelRight />
          </button>
        )}
        <button type="button" aria-label="Close notes" title="Close notes" onClick={() => useBrowser.setState({ notesOpen: false })}>
          <X />
        </button>
        {choosing && <NoteList onClose={() => setChoosing(false)} />}
      </header>
      {path ? (
        <ErrorBoundary key={path} fallbackTitle="This note could not be displayed">
          <MarkdownEditorView key={path} filePath={path} compact />
        </ErrorBoundary>
      ) : (
        <div className="web-notes-empty">
          <p>Write in a note while you browse.</p>
          <button type="button" className="hm-btn" onClick={() => setChoosing(true)}>Choose a note</button>
          <button type="button" className="hm-btn" onClick={() => void newNote('Untitled')}>New note</button>
        </div>
      )}
    </section>
  )
}

function NoteList({ onClose }: { onClose: () => void }): JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  const { find } = useNotes()
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const found = find(query, 40)
  const name = query.trim()
  const offerNew = name !== '' && !found.some((n) => n.stem.toLowerCase() === name.toLowerCase())
  const count = found.length + Number(offerNew)

  useEffect(() => {
    const outside = (e: MouseEvent): void => {
      const target = e.target as Node
      if (!ref.current?.contains(target) && !(target as Element).closest?.('.web-note-name')) onClose()
    }
    window.addEventListener('mousedown', outside)
    return () => window.removeEventListener('mousedown', outside)
  }, [onClose])
  useEffect(() => ref.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }), [active])

  const pick = (i: number): void => {
    onClose()
    if (found[i]) showNote(found[i].path)
    else if (offerNew) void newNote(name)
  }
  return (
    <div ref={ref} className="web-list web-note-list">
      <input
        autoFocus
        role="combobox"
        aria-label="Find a note"
        aria-expanded="true"
        aria-controls="web-note-options"
        placeholder="Find or create a note…"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value)
          setActive(0)
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') setActive(Math.min(active + 1, count - 1))
          else if (e.key === 'ArrowUp') setActive(Math.max(active - 1, 0))
          else if (e.key === 'Enter') pick(active)
          else if (e.key === 'Escape') onClose()
          else return
          e.preventDefault()
        }}
      />
      <div id="web-note-options" role="listbox" aria-label="Notes">
        {found.map((n, i) => (
          <div key={n.path} role="option" aria-selected={i === active} onMouseMove={() => i !== active && setActive(i)} onClick={() => pick(i)}>
            <FileText />
            <span>{n.stem}</span>
            <small>{n.folder}</small>
          </div>
        ))}
        {offerNew && (
          <div role="option" aria-selected={active === found.length} onMouseMove={() => setActive(found.length)} onClick={() => pick(found.length)}>
            <FilePlus2 />
            <span>New note called "{name}"</span>
          </div>
        )}
      </div>
    </div>
  )
}
