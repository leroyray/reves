import { useEffect, useRef, useState } from 'react'
import { Clock, FilePlus2, FileText, Globe2, Info, Lock, NotebookPen, Search, Star } from 'lucide-react'
import { SEARCH_ENGINES, typedAddress } from '@shared/browser'
import { goTo, hostOf, searchUrl, showNote, newNote, useBrowser, viewOf } from './browserStore'
import { useNotes } from './NotesPanel'

interface Choice {
  id: string
  icon: JSX.Element
  text: string
  hint: string
  run: () => void
}

/** Opens addresses, searches the web, and finds notes, bookmarks and pages seen before */
export function AddressBar({ tabId, url }: { tabId: string; url: string }): JSX.Element {
  const input = useRef<HTMLInputElement>(null)
  const [typed, setTyped] = useState<string | null>(null)
  const [active, setActive] = useState(0)
  const { bookmarks, history, engine, notesOpen } = useBrowser()
  const { find } = useNotes()

  // A new page starts in the address bar
  useEffect(() => {
    if (!url) input.current?.focus()
  }, [url, tabId])

  const words = typed?.trim() ?? ''
  const visit = (to: string) => (): void => goTo(tabId, to)
  const choices: Choice[] = []
  if (words && words !== url) {
    const address = typedAddress(words)
    choices.push(
      address
        ? { id: 'go', icon: <Globe2 />, text: `Go to ${words}`, hint: 'Enter', run: visit(address) }
        : { id: 'search', icon: <Search />, text: `Search the web for "${words}"`, hint: SEARCH_ENGINES[engine].label, run: visit(searchUrl(words)) }
    )
    const notes = find(words, 4)
    for (const n of notes) choices.push({ id: n.path, icon: <FileText />, text: n.stem, hint: 'Open beside page', run: () => showNote(n.path) })
    if (!address && !notes.some((n) => n.stem.toLowerCase() === words.toLowerCase())) {
      choices.push({ id: 'new', icon: <FilePlus2 />, text: `New note called "${words}"`, hint: 'Open beside page', run: () => void newNote(words) })
    }
    const parts = words.toLowerCase().split(/\s+/)
    const fits = (p: { title: string; url: string }): boolean => parts.every((w) => `${p.title} ${p.url}`.toLowerCase().includes(w))
    const kept = bookmarks.filter(fits).slice(0, 4)
    for (const b of kept) choices.push({ id: `b${b.url}`, icon: <Star />, text: b.title, hint: hostOf(b.url), run: visit(b.url) })
    for (const h of history.filter((h) => fits(h) && !kept.some((b) => b.url === h.url)).slice(0, 4)) {
      choices.push({ id: `h${h.url}`, icon: <Clock />, text: h.title || h.url, hint: hostOf(h.url), run: visit(h.url) })
    }
  }
  const at = Math.min(active, choices.length - 1)

  const leave = (): void => {
    setTyped(null)
    input.current?.blur()
  }
  const pick = (choice: Choice | undefined): void => {
    if (!choice && words !== url) return
    leave()
    if (choice) choice.run()
    else goTo(tabId, url)
    viewOf(tabId)?.focus()
  }

  return (
    <div className="web-address" data-open={choices.length > 0}>
      {typed !== null || !url ? <Search /> : url.startsWith('https:') ? <Lock /> : <Info aria-label="Not secure" />}
      {typed === null && url.startsWith('http:') && <small title="Others on the network could read what you send">Not secure</small>}
      <input
        ref={input}
        id={`address-${tabId}`}
        role="combobox"
        aria-label="Address"
        aria-expanded={choices.length > 0}
        aria-controls={`choices-${tabId}`}
        aria-activedescendant={at >= 0 ? `choice-${tabId}-${at}` : undefined}
        spellCheck={false}
        placeholder="Search the web, type an address or find a note"
        value={typed ?? url.replace(/^https?:\/\/(www\.)?/, '').replace(/^([^/?#]+)\/$/, '$1')}
        onFocus={(e) => {
          const field = e.currentTarget
          setTyped(url)
          setActive(0)
          setTimeout(() => document.activeElement === field && field.select())
        }}
        onBlur={() => setTyped(null)}
        onChange={(e) => {
          setTyped(e.target.value)
          setActive(0)
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return
          if (e.key === 'ArrowDown') setActive(Math.min(at + 1, choices.length - 1))
          else if (e.key === 'ArrowUp') setActive(Math.max(at - 1, 0))
          else if (e.key === 'Enter') pick(choices[at])
          else if (e.key === 'Escape') leave()
          else return
          e.preventDefault()
        }}
      />
      <button
        type="button"
        className="web-notes-button"
        aria-pressed={notesOpen}
        title="Notes beside the page"
        onClick={() => useBrowser.setState({ notesOpen: !notesOpen })}
      >
        <NotebookPen /> Notes
      </button>
      {choices.length > 0 && (
        <div id={`choices-${tabId}`} role="listbox" aria-label="Suggestions" className="web-list web-choices">
          {choices.map((c, i) => (
            <div
              key={c.id}
              id={`choice-${tabId}-${i}`}
              role="option"
              aria-selected={i === at}
              onMouseMove={() => i !== at && setActive(i)}
              // Before the address bar loses the keyboard and closes the list
              onMouseDown={(e) => {
                e.preventDefault()
                if (e.button === 0) pick(c)
              }}
            >
              {c.icon}
              <span>{c.text}</span>
              <small>{c.hint}</small>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
