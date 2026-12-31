import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeft, Pause, Play, Plus, Search, Trash2 } from 'lucide-react'
import type { CardRow } from '@shared/flashcards'
import { IconButton } from '@/modules/home/ui'
import { useAppStore } from '@/store/useAppStore'
import { CardEditor } from './CardEditor'
import { call, complain, deckLabel, plural, show } from './flashcardStore'

export function BrowseCards({ deckId }: { deckId: number | null }): JSX.Element {
  const [query, setQuery] = useState('')
  const [rows, setRows] = useState<CardRow[]>([])
  const [total, setTotal] = useState<number | null>(null)
  const [name, setName] = useState('')
  const [editing, setEditing] = useState<number | 'new' | null>(null)
  const latest = useRef(0)

  const load = useCallback(async (offset: number, keep = 0): Promise<void> => {
    const turn = ++latest.current
    try {
      const found: CardRow[] = []
      let count = 0
      // After a change, as many rows as were shown before
      do {
        const page = await call('browse', deckId, query, offset + found.length)
        found.push(...page.rows)
        count = page.total
        if (!page.rows.length) break
      } while (found.length < Math.min(keep, count))
      if (turn !== latest.current) return
      setRows((before) => (offset ? [...before, ...found] : found))
      setTotal(count)
    } catch (err) {
      complain(err)
    }
  }, [deckId, query])

  useEffect(() => {
    const timer = setTimeout(() => void load(0), 150)
    return () => clearTimeout(timer)
  }, [load])
  useEffect(() => {
    if (deckId !== null) call('options', deckId).then((o) => setName(o.deck.name), () => show({ page: 'decks' }))
  }, [deckId])

  const reload = (): Promise<void> => load(0, rows.length)
  const remove = async (row: CardRow): Promise<void> => {
    const same = rows.filter((r) => r.noteId === row.noteId).length
    const ok = await useAppStore.getState().confirm({
      title: 'Delete this card?',
      message: `${same > 1 ? `This text makes ${same} cards, which are all deleted` : 'The card is deleted'} together with the review history. This cannot be undone.`,
      detail: row.text, confirmLabel: 'Delete', variant: 'danger'
    })
    if (ok) await call('deleteNotes', [row.noteId]).then(reload, complain)
  }

  return (
    <div className="hm-page fc-page">
      <header className="fc-head">
        <button type="button" className="hm-link" onClick={() => show({ page: 'decks' })}>
          <ArrowLeft /> Decks
        </button>
        <h1>{deckId === null ? 'All cards' : deckLabel(name)}</h1>
        <label className="fc-search">
          <Search />
          <input className="hm-input" type="search" autoFocus aria-label="Search cards" placeholder="Search text and tags" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
        <button type="button" className="hm-btn" onClick={() => setEditing('new')}><Plus /> Add card</button>
      </header>
      <div className="fc-scroll">
        {total !== null && <p className="hm-hint fc-found" role="status">{plural(total, 'card')}</p>}
        <ul className="fc-cards">
          {rows.map((r) => (
            <li key={r.id} data-off={r.suspended}>
              <button type="button" className="fc-card-open" title="Edit" onClick={() => setEditing(r.noteId)}>
                <span>{r.text}</span>
                <small>{[deckLabel(r.deck), r.type].join(' · ')}</small>
              </button>
              <small className="fc-card-due">{r.due}</small>
              <IconButton label={r.suspended ? 'Study this card again' : 'Suspend: leave this card out'} onClick={() => void call('suspend', [r.id], !r.suspended, false).then(reload, complain)}>
                {r.suspended ? <Play /> : <Pause />}
              </IconButton>
              <IconButton label="Delete" onClick={() => void remove(r)}><Trash2 /></IconButton>
            </li>
          ))}
        </ul>
        {total !== null && rows.length < total && (
          <button type="button" className="hm-btn fc-more" onClick={() => void load(rows.length)}>Show more</button>
        )}
      </div>
      {editing !== null && (
        <CardEditor
          noteId={editing === 'new' ? null : editing}
          deckId={editing === 'new' ? deckId : null}
          onClose={() => setEditing(null)}
          onSaved={() => { if (editing !== 'new') setEditing(null); void reload() }}
        />
      )}
    </div>
  )
}
