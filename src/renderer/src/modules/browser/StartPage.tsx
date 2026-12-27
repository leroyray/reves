import { useEffect, useRef, useState } from 'react'
import { ArrowRight, Folder, History, Search } from 'lucide-react'
import { SEARCH_ENGINES, type Bookmark } from '@shared/browser'
import { useAppStore } from '@/store/useAppStore'
import { FolderList } from './Bookmarks'
import { Jellyfish } from './Jellyfish'
import { addressFor, goTo, hostOf, showSide, useBrowser } from './browserStore'

const TILES = 10

/** What a new tab shows: a search bar and bookmarks, with a jellyfish swimming behind them */
export function StartPage({ tabId }: { tabId: string }): JSX.Element {
  const { bookmarks, folders, engine } = useBrowser()
  const input = useRef<HTMLInputElement>(null)
  const [words, setWords] = useState('')
  const [open, setOpen] = useState<{ id: string; x: number; y: number } | null>(null)
  useEffect(() => input.current?.focus(), [tabId])

  const label = `Search ${SEARCH_ENGINES[engine].label} or type an address`
  const loose = bookmarks.filter((b) => !b.folder)
  const shown = loose.slice(0, Math.max(0, TILES - folders.length))

  return (
    <div className="web-start">
      <Jellyfish />
      <div className="web-start-main">
        <h1>Rêves</h1>
        <form
          role="search"
          className="web-search"
          onSubmit={(e) => {
            e.preventDefault()
            if (words.trim()) goTo(tabId, addressFor(words))
          }}
        >
          <Search />
          <input ref={input} aria-label={label} placeholder={label} value={words} spellCheck={false} autoComplete="off" onChange={(e) => setWords(e.target.value)} />
          <button type="submit" aria-label="Search" title="Search" disabled={!words.trim()}>
            <ArrowRight />
          </button>
        </form>
        {folders.length + shown.length > 0 && (
          <div className="web-tiles">
            {folders.slice(0, TILES).map((f) => (
              <button
                key={f.id}
                type="button"
                aria-haspopup="true"
                aria-expanded={open?.id === f.id}
                onClick={(e) => {
                  const { left, bottom } = e.currentTarget.getBoundingClientRect()
                  setOpen(open?.id === f.id ? null : { id: f.id, x: left, y: bottom + 6 })
                }}
              >
                <i><Folder /></i>
                <span>{f.name}</span>
              </button>
            ))}
            {shown.map((b) => (
              <Tile key={b.url} page={b} onOpen={() => goTo(tabId, b.url)} />
            ))}
          </div>
        )}
        <button type="button" className="web-start-history" onClick={() => showSide('history')}>
          <History /> History
        </button>
      </div>
      {open && <FolderList folderId={open.id} tabId={tabId} x={open.x} y={open.y} onClose={() => setOpen(null)} />}
    </div>
  )
}

function Tile({ page, onOpen }: { page: Bookmark; onOpen: () => void }): JSX.Element {
  return (
    <button
      type="button"
      title={`${page.title}\n${page.url}`}
      onClick={onOpen}
      onAuxClick={(e) => e.button === 1 && useAppStore.getState().openWeb(page.url)}
    >
      <i>{[...hostOf(page.url)][0]?.toUpperCase()}</i>
      <span>{page.title}</span>
    </button>
  )
}
