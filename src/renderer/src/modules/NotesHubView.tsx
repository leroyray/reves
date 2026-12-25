import { useEffect, useState } from 'react'
import { FilePlus, FileText, Hash, Network, Search, X } from 'lucide-react'
import type { NoteMeta, VaultSearchHit } from '@shared/types'
import { formatRelativeDate, NO_TAGS } from '@shared/utils'
import { useAppStore } from '@/store/useAppStore'

export function NotesHubView(): JSX.Element {
  const activeWorkspace = useAppStore((s) => s.activeWorkspace)
  const indexRevision = useAppStore((s) => s.indexRevision)
  const pickAndAddWorkspace = useAppStore((s) => s.pickAndAddWorkspace)
  const createNote = useAppStore((s) => s.createNote)
  const tagFilter = useAppStore((s) => s.tagFilter)
  const openFileTab = useAppStore((s) => s.openFileTab)
  const openModule = useAppStore((s) => s.openModule)

  const [notes, setNotes] = useState<NoteMeta[]>([])
  const [tags, setTags] = useState<{ tag: string; count: number }[]>([])
  const [query, setQuery] = useState('')
  const [selectedTag, setSelectedTag] = useState<string | null>(null)
  const [searchHits, setSearchHits] = useState<VaultSearchHit[]>([])

  useEffect(() => {
    if (!activeWorkspace) return
    window.reves.index.listNotes().then((res) => {
      if (res.ok && res.data) setNotes(res.data)
    })
    window.reves.index.listTags().then((res) => {
      if (res.ok && res.data) setTags(res.data)
    })
  }, [activeWorkspace, indexRevision])

  // A tag bubble was clicked in a note
  useEffect(() => {
    if (!tagFilter) return
    setQuery('')
    setSelectedTag(tagFilter)
    useAppStore.setState({ tagFilter: null })
  }, [tagFilter])

  useEffect(() => {
    if (selectedTag === NO_TAGS) return
    const q = selectedTag ? `#${selectedTag}` : query.trim()
    if (!q) {
      setSearchHits([])
      return
    }
    window.reves.index.search(q, 50).then((res) => {
      if (res.ok && res.data) setSearchHits(res.data)
    })
  }, [query, selectedTag, indexRevision])

  if (!activeWorkspace) {
    return (
      <div className="h-full flex flex-col items-center justify-center p-8 text-center">
        <FileText className="w-10 h-10 text-accent mb-3" />
        <h2 className="text-sm font-semibold text-fg-primary">No Workspace Open</h2>
        <p className="mt-1 text-xs text-fg-muted max-w-sm">
          Open a local folder as your workspace to browse, search, and edit Markdown notes.
        </p>
        <button
          type="button"
          onClick={pickAndAddWorkspace}
          className="mt-4 px-3 py-1.5 rounded-md bg-accent text-accent-fg hover:bg-accent-hover text-xs font-medium"
        >
          Open Workspace Folder...
        </button>
      </div>
    )
  }

  const onlyUntagged = selectedTag === NO_TAGS
  const showingSearch = !onlyUntagged && Boolean(query.trim() || selectedTag)
  const untagged = notes.filter((n) => n.tags.length === 0)
  const listedNotes = onlyUntagged ? untagged : notes

  return (
    <div className="h-full overflow-y-auto px-8 py-7">
      <div className="max-w-4xl mx-auto">
        <div className="flex items-center justify-between gap-4 mb-5">
          <div>
            <h1 className="text-lg font-semibold text-fg-primary">Notes</h1>
            <p className="text-xs text-fg-muted">
              {notes.length} Markdown note{notes.length === 1 ? '' : 's'} in {activeWorkspace.name}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => openModule('graph')}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-border-default text-xs text-fg-secondary hover:text-fg-primary hover:bg-bg-hover transition-colors"
            >
              <Network className="w-3.5 h-3.5" />
              <span>Graph View</span>
            </button>
            <button
              type="button"
              onClick={() => createNote()}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-accent text-accent-fg hover:bg-accent-hover text-xs font-medium transition-colors"
            >
              <FilePlus className="w-3.5 h-3.5" />
              <span>New Note</span>
            </button>
          </div>
        </div>

        {/* Full-text search bar */}
        <div className="relative flex items-center mb-4">
          <Search className="w-4 h-4 text-fg-subtle absolute left-3 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => {
              setSelectedTag(null)
              setQuery(e.target.value)
            }}
            placeholder="Search notes by title, content, or #tag..."
            className="w-full pl-9 pr-8 py-2 rounded-md bg-bg-input border border-border-default focus:border-accent focus:outline-none text-xs text-fg-primary placeholder:text-fg-subtle"
          />
          {(query || selectedTag) && (
            <button
              type="button"
              onClick={() => {
                setQuery('')
                setSelectedTag(null)
              }}
              className="absolute right-2.5 text-fg-muted hover:text-fg-primary"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Tag pills */}
        {tags.length > 0 && (
          <div className="flex items-center gap-1.5 flex-wrap mb-5">
            {(untagged.length > 0 || onlyUntagged) && (
              <button
                type="button"
                aria-pressed={onlyUntagged}
                onClick={() => {
                  setQuery('')
                  setSelectedTag(onlyUntagged ? null : NO_TAGS)
                }}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-2xs border border-dashed transition-colors ${
                  onlyUntagged
                    ? 'bg-accent text-accent-fg border-accent'
                    : 'bg-bg-elevated border-border-default text-fg-secondary hover:border-border-strong'
                }`}
              >
                <span>No tags</span>
                <span className="opacity-60">{untagged.length}</span>
              </button>
            )}
            {tags.slice(0, 18).map((t) => {
              const active = selectedTag === t.tag
              return (
                <button
                  key={t.tag}
                  type="button"
                  onClick={() => {
                    setQuery('')
                    setSelectedTag(active ? null : t.tag)
                  }}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-2xs border transition-colors ${
                    active
                      ? 'bg-accent text-accent-fg border-accent'
                      : 'bg-bg-elevated border-border-subtle text-fg-secondary hover:border-border-strong'
                  }`}
                >
                  <Hash className="w-2.5 h-2.5 opacity-70" />
                  <span>{t.tag}</span>
                  <span className="opacity-60">{t.count}</span>
                </button>
              )
            })}
          </div>
        )}

        {/* Notes List / Search Hits */}
        {showingSearch ? (
          <div className="rounded-lg border border-border-subtle divide-y divide-border-subtle bg-bg-rail/40 overflow-hidden">
            {searchHits.length === 0 ? (
              <div className="p-6 text-center text-xs text-fg-muted">No matching notes found.</div>
            ) : (
              searchHits.map((hit) => (
                <button
                  key={hit.path}
                  type="button"
                  onClick={() => openFileTab(hit.path, hit.name)}
                  className="w-full p-3.5 text-left hover:bg-bg-hover transition-colors"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-fg-primary">{hit.stem}</span>
                    <span className="text-2xs text-fg-subtle">{hit.relativePath}</span>
                  </div>
                  {hit.snippet && (
                    <p className="mt-1 text-2xs text-fg-muted line-clamp-2">{hit.snippet}</p>
                  )}
                </button>
              ))
            )}
          </div>
        ) : (
          <div className="rounded-lg border border-border-subtle divide-y divide-border-subtle bg-bg-rail/40 overflow-hidden">
            {listedNotes.length === 0 ? (
              <div className="p-8 text-center text-xs text-fg-muted">
                {onlyUntagged
                  ? 'Every note has a tag.'
                  : 'No Markdown notes in this workspace yet. Click “New Note” to create one.'}
              </div>
            ) : (
              listedNotes.map((note) => (
                <button
                  key={note.path}
                  type="button"
                  onClick={() => openFileTab(note.path, note.name)}
                  className="w-full px-4 py-2.5 flex items-center justify-between gap-4 text-left hover:bg-bg-hover transition-colors"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <FileText className="w-3.5 h-3.5 text-accent shrink-0" />
                      <span className="text-xs font-medium text-fg-primary truncate">
                        {note.stem}
                      </span>
                      {note.tags.slice(0, 3).map((tag) => (
                        <span
                          key={tag}
                          className="px-1.5 py-0 rounded-full text-[10px] bg-accent-soft text-accent"
                        >
                          #{tag}
                        </span>
                      ))}
                    </div>
                    <div className="mt-0.5 text-2xs text-fg-subtle truncate">
                      {note.relativePath} · {note.wordCount} words · {note.outgoingLinks.length} links
                    </div>
                  </div>
                  <span className="text-2xs text-fg-subtle shrink-0">
                    {formatRelativeDate(note.modifiedAt)}
                  </span>
                </button>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  )
}
