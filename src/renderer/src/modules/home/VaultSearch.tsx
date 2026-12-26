import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Search, X } from 'lucide-react'
import type { MentionHit, MentionResults, SearchKind } from '@shared/types'
import { displayFileName } from '@shared/utils'
import { FileTypeIcon } from '@/components/IconHelper'
import { useAppStore } from '@/store/useAppStore'

const KINDS: { id: SearchKind | 'all'; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'note', label: 'Notes' },
  { id: 'image', label: 'Images' },
  { id: 'pdf', label: 'PDFs' },
  { id: 'base', label: 'Bases' }
]

function Highlight({ text, query }: { text: string; query: string }): JSX.Element {
  const terms = query.replace(/"/g, ' ').split(/\s+/).filter(Boolean)
  if (terms.length === 0) return <>{text}</>
  const escaped = terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  const parts = text.split(new RegExp(`(?<![\\p{L}\\p{N}])(${escaped.join('|')})`, 'giu'))
  return <>{parts.map((p, i) => (i % 2 ? <mark key={i}>{p}</mark> : p))}</>
}

export function SearchHitRow({ hit, query, active, onOpen }: {
  hit: MentionHit
  query: string
  active?: boolean
  onOpen: () => void
}): JSX.Element {
  const hideMd = useAppStore((s) => s.config.settings.hideMarkdownExtension)
  const ref = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (active) ref.current?.scrollIntoView({ block: 'nearest' })
  }, [active])
  return (
    <button ref={ref} type="button" title={hit.relativePath} onClick={onOpen} className={`hm-hit ${active ? 'is-active' : ''}`}>
      <FileTypeIcon extension={hit.ext} className="w-3.5 h-3.5 shrink-0" />
      <span className="hm-hit-text">
        <span className="hm-hit-name"><Highlight text={displayFileName(hit.name, hideMd)} query={query} /></span>
        {hit.snippet && <span className="hm-hit-snippet"><Highlight text={hit.snippet} query={query} /></span>}
        <span className="hm-hit-folder">{hit.folder || '/'}</span>
      </span>
      <span className="hm-count" title={`Mentioned ${hit.mentions} time${hit.mentions === 1 ? '' : 's'}`}>{hit.mentions}</span>
    </button>
  )
}

export function VaultSearch(): JSX.Element {
  const openFileTab = useAppStore((s) => s.openFileTab)
  const revision = useAppStore((s) => s.indexRevision)
  const [query, setQuery] = useState('')
  const [kind, setKind] = useState<SearchKind | 'all'>('all')
  const [results, setResults] = useState<MentionResults | null>(null)
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const [box, setBox] = useState<DOMRect | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const wrapRef = useRef<HTMLDivElement>(null)
  const popRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!query.trim()) {
      setResults(null)
      return
    }
    let stale = false
    const timer = setTimeout(async () => {
      const res = await window.reves.index.searchAll(query, 200)
      if (!stale && res.ok && res.data) {
        setResults(res.data)
        setActive(0)
      }
    }, 140)
    return () => {
      stale = true
      clearTimeout(timer)
    }
  }, [query, revision])

  useEffect(() => {
    const focus = (): void => inputRef.current?.focus()
    window.addEventListener('reves:focus-search', focus)
    return () => window.removeEventListener('reves:focus-search', focus)
  }, [])

  // The list floats above the other widgets, so it has to follow the box itself
  const showList = open && query.trim() !== ''
  useEffect(() => {
    if (!showList) return
    const measure = (): void => setBox(wrapRef.current?.getBoundingClientRect() ?? null)
    const onDown = (e: MouseEvent): void => {
      if (!wrapRef.current?.contains(e.target as Node) && !popRef.current?.contains(e.target as Node)) setOpen(false)
    }
    measure()
    window.addEventListener('resize', measure)
    window.addEventListener('scroll', measure, true)
    window.addEventListener('mousedown', onDown)
    return () => {
      window.removeEventListener('resize', measure)
      window.removeEventListener('scroll', measure, true)
      window.removeEventListener('mousedown', onDown)
    }
  }, [showList])

  const hits = (results?.hits ?? []).filter((h) => kind === 'all' || h.kind === kind)
  const go = (hit: MentionHit | undefined): void => {
    if (!hit) return
    setOpen(false)
    openFileTab(hit.path)
  }

  return (
    <div ref={wrapRef} className="hm-search">
      <Search />
      <input
        ref={inputRef}
        type="text"
        aria-label="Search notes, images, PDFs and bases"
        placeholder="Search notes, images, PDFs and bases…"
        value={query}
        onFocus={() => setOpen(true)}
        onChange={(e) => {
          setQuery(e.target.value)
          setOpen(true)
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            setActive((a) => Math.max(0, Math.min(hits.length - 1, a + (e.key === 'ArrowDown' ? 1 : -1))))
          } else if (e.key === 'Enter') go(hits[active])
          else if (e.key === 'Escape') setOpen(false)
        }}
      />
      {query && (
        <button type="button" className="hm-icon" aria-label="Clear search" onClick={() => { setQuery(''); inputRef.current?.focus() }}>
          <X />
        </button>
      )}
      {showList && box && createPortal(
        <div ref={popRef} className="hm-results"
          style={{ left: box.left, top: box.bottom + 6, width: Math.max(320, box.width), maxHeight: Math.max(180, window.innerHeight - box.bottom - 20) }}>
          <div className="hm-kinds">
            {KINDS.map((k) => (
              <button key={k.id} type="button" aria-pressed={kind === k.id} onClick={() => { setKind(k.id); setActive(0) }}>{k.label}</button>
            ))}
            <span>{results ? `${hits.length} file${hits.length === 1 ? '' : 's'}` : 'Searching…'}</span>
          </div>
          <div className="hm-hits">
            {hits.map((hit, i) => (
              <SearchHitRow key={hit.path} hit={hit} query={query} active={i === active} onOpen={() => go(hit)} />
            ))}
            {results && hits.length === 0 && <p className="hm-hint">Nothing mentions “{query.trim()}”.</p>}
          </div>
          {results && results.pendingPdfs > 0 && (
            <p className="hm-hint hm-pending">Still reading {results.pendingPdfs} PDF{results.pendingPdfs === 1 ? '' : 's'}. More results may appear.</p>
          )}
        </div>,
        document.body
      )}
    </div>
  )
}
