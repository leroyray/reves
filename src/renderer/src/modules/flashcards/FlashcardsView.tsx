import { useCallback, useEffect, useState } from 'react'
import { ChevronRight, Download, FolderPlus, List, Plus, Settings2, Upload } from 'lucide-react'
import type { DeckOverview, DeckRow } from '@shared/flashcards'
import { ContextMenu } from '@/components/ContextMenu'
import { useAppStore } from '@/store/useAppStore'
import { BrowseCards } from './BrowseCards'
import { CardEditor } from './CardEditor'
import { DeckOptionsForm } from './DeckOptionsForm'
import { call, complain, deckLabel, plural, show, useFlashcards } from './flashcardStore'
import { Octopus } from './Octopus'
import { DeckForm, ExportForm, ImportForm, type DeckTask } from './forms'
import { StudyView } from './StudyView'
import './flashcards.css'

export function FlashcardsView(): JSX.Element {
  const workspaceId = useAppStore((s) => s.activeWorkspace?.id ?? null)
  const { view, workspaceId: viewOf } = useFlashcards()
  if (!workspaceId) return <div className="hm-page"><div className="hm-blank">Open a workspace to keep flashcards in it.</div></div>
  // A deck that was open belongs to its own workspace
  const page = viewOf === workspaceId ? view : ({ page: 'decks' } as const)
  return (
    <div className="fc-water">
      <Octopus />
      {page.page === 'study' ? <StudyView key={`${workspaceId}-${page.deckId}`} deckId={page.deckId} />
        : page.page === 'browse' ? <BrowseCards key={`${workspaceId}-${page.deckId}`} deckId={page.deckId} />
        : <DeckList key={workspaceId} />}
    </div>
  )
}

type Open = { form: 'add'; deckId: number | null } | { form: 'deck'; task: DeckTask } | { form: 'options'; deckId: number } | { form: 'import'; file: string } | { form: 'export'; deckId: number | null }

function DeckList(): JSX.Element {
  const [data, setData] = useState<DeckOverview | null>(null)
  const [problem, setProblem] = useState('')
  const [open, setOpen] = useState<Open | null>(null)
  const [menu, setMenu] = useState<{ x: number; y: number; deck: DeckRow } | null>(null)
  const [dropping, setDropping] = useState(false)

  const load = useCallback(() => call('overview').then((d) => { setData(d); setProblem('') }, (err: Error) => setProblem(err.message)), [])
  useEffect(() => {
    void load()
    // Cards become due while the page is open
    const timer = setInterval(() => void load(), 60_000)
    return () => clearInterval(timer)
  }, [load])

  const pick = async (): Promise<void> => {
    const res = await window.reves.flashcards.pickPackage()
    if (res.ok && res.data) setOpen({ form: 'import', file: res.data })
  }
  const remove = async (deck: DeckRow): Promise<void> => {
    const ok = await useAppStore.getState().confirm({
      title: `Delete "${deckLabel(deck.name)}"?`,
      message: `${deck.hasChildren ? 'The deck, its subdecks' : 'The deck'} and ${plural(deck.total, 'card')} with their review history will be deleted. This cannot be undone.`,
      confirmLabel: 'Delete deck', variant: 'danger'
    })
    if (ok) await call('deleteDeck', deck.id).then(load, complain)
  }
  const toggle = (deck: DeckRow): void => {
    setData((d) => d && { ...d, decks: d.decks.map((x) => (x.id === deck.id ? { ...x, collapsed: !x.collapsed } : x)) })
    call('collapseDeck', deck.id, !deck.collapsed).catch(complain)
  }

  if (problem) return <div className="hm-page"><div className="hm-blank"><p className="hm-error selectable">{problem}</p><button type="button" className="hm-btn" onClick={() => void load()}>Try again</button></div></div>
  if (!data) return <div className="hm-page" />

  const { decks, all, today } = data
  const hidden = decks.filter((d) => d.collapsed).map((d) => `${d.name}::`)
  const shown = decks.filter((d) => !hidden.some((h) => d.name.startsWith(h)))
  const waiting = all.fresh + all.learning + all.due
  const close = (): void => setOpen(null)
  const saved = (): void => { close(); void load() }
  const menuAt = (e: React.MouseEvent, deck: DeckRow, below = false): void => {
    e.preventDefault()
    const box = e.currentTarget.getBoundingClientRect()
    setMenu(below ? { x: box.right - 200, y: box.bottom + 2, deck } : { x: e.clientX, y: e.clientY, deck })
  }

  return (
    <div
      className="hm-page fc-page"
      data-dropping={dropping}
      onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDropping(true) } }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setDropping(false)}
      onDrop={(e) => {
        setDropping(false)
        const file = [...e.dataTransfer.files].find((f) => /\.(apkg|colpkg)$/i.test(f.name))
        if (!e.dataTransfer.files.length) return
        e.preventDefault()
        if (file) setOpen({ form: 'import', file: window.reves.flashcards.pathOf(file) })
        else complain(new Error('Only .apkg decks can be dropped here.'))
      }}
    >
      <header className="fc-head">
        <h1 className="hm-push-right">Flashcards</h1>
        <button type="button" className="hm-btn" onClick={() => void pick()}><Download /> Import .apkg</button>
        <button type="button" className="hm-btn" onClick={() => setOpen({ form: 'deck', task: { mode: 'create', parent: null } })}><FolderPlus /> New deck</button>
        {decks.length > 0 && (
          <>
            <button type="button" className="hm-btn" onClick={() => setOpen({ form: 'add', deckId: null })}><Plus /> Add card</button>
            <button type="button" className="hm-btn hm-btn-main" disabled={!waiting} onClick={() => show({ page: 'study', deckId: null })}>Study all</button>
          </>
        )}
      </header>

      {decks.length === 0 ? (
        <div className="hm-blank fc-finished">
          <h2>No decks yet</h2>
          <p>Create a deck and add cards to it, or import one made with Anki.</p>
          <div className="hm-actions-center">
            <button type="button" className="hm-btn" onClick={() => void pick()}>Import .apkg</button>
            <button type="button" className="hm-btn hm-btn-main" onClick={() => setOpen({ form: 'deck', task: { mode: 'create', parent: null } })}>Create deck</button>
          </div>
        </div>
      ) : (
        <div className="fc-scroll">
          <table className="fc-decks">
            <thead>
              <tr><th scope="col">Deck</th><th scope="col">New</th><th scope="col">Learn</th><th scope="col">Due</th><th scope="col"><span className="sr-only">Options</span></th></tr>
            </thead>
            <tbody>
              {shown.map((d) => {
                const parts = d.name.split('::')
                return (
                  <tr key={d.id} onContextMenu={(e) => menuAt(e, d)}>
                    <th scope="row">
                      <div style={{ paddingLeft: (parts.length - 1) * 20 }}>
                        {d.hasChildren ? (
                          <button type="button" className="hm-icon" aria-expanded={!d.collapsed} aria-label={`Subdecks of ${parts.at(-1)}`} onClick={() => toggle(d)}><ChevronRight /></button>
                        ) : <i />}
                        <button type="button" className="fc-deck" title={`Study ${deckLabel(d.name)}`} onClick={() => show({ page: 'study', deckId: d.id })}>{parts.at(-1)}</button>
                      </div>
                    </th>
                    <td className="fc-new" data-none={!d.fresh}>{d.fresh}</td>
                    <td className="fc-learn" data-none={!d.learning}>{d.learning}</td>
                    <td className="fc-due" data-none={!d.due}>{d.due}</td>
                    <td><button type="button" className="hm-icon" aria-label={`Options for ${parts.at(-1)}`} title="Deck options" aria-haspopup="menu" onClick={(e) => menuAt(e, d, true)}><Settings2 /></button></td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          <footer className="fc-today">
            <p className="hm-hint hm-push-right">{today.cards ? `Studied ${plural(today.cards, 'card')} today in ${plural(Math.max(1, Math.round(today.ms / 60000)), 'minute')}` : 'No cards studied today'}</p>
            <button type="button" className="hm-link" onClick={() => show({ page: 'browse', deckId: null })}><List /> All cards</button>
            <button type="button" className="hm-link" onClick={() => setOpen({ form: 'export', deckId: null })}><Upload /> Export</button>
          </footer>
        </div>
      )}

      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          onClose={() => setMenu(null)}
          items={[
            { label: 'Options and daily limits…', onClick: () => setOpen({ form: 'options', deckId: menu.deck.id }) },
            { label: 'Add card…', onClick: () => setOpen({ form: 'add', deckId: menu.deck.id }) },
            { label: 'See cards', onClick: () => show({ page: 'browse', deckId: menu.deck.id }) },
            { separator: true },
            { label: 'New subdeck…', onClick: () => setOpen({ form: 'deck', task: { mode: 'create', parent: menu.deck.id } }) },
            { label: 'Rename or move…', onClick: () => setOpen({ form: 'deck', task: { mode: 'rename', deck: menu.deck } }) },
            { label: 'Export…', onClick: () => setOpen({ form: 'export', deckId: menu.deck.id }) },
            { separator: true },
            { label: 'Delete deck…', danger: true, onClick: () => void remove(menu.deck) }
          ]}
        />
      )}
      {open?.form === 'add' && <CardEditor noteId={null} deckId={open.deckId} onClose={close} onSaved={() => void load()} />}
      {open?.form === 'deck' && <DeckForm task={open.task} decks={decks} onClose={close} onSaved={saved} />}
      {open?.form === 'options' && <DeckOptionsForm deckId={open.deckId} onClose={close} onSaved={saved} />}
      {open?.form === 'import' && <ImportForm file={open.file} onClose={close} onDone={() => void load()} />}
      {open?.form === 'export' && <ExportForm deckId={open.deckId} decks={decks} onClose={close} />}
    </div>
  )
}
