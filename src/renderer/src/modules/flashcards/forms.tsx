import { useState } from 'react'
import type { DeckRow, ImportResult } from '@shared/flashcards'
import { Check, Field, Modal } from '@/modules/home/ui'
import { useAppStore } from '@/store/useAppStore'
import { call, deckLabel, messageOf, plural } from './flashcardStore'

export type DeckTask = { mode: 'create'; parent: number | null } | { mode: 'rename'; deck: DeckRow }

/** Creates a deck, or renames or moves one */
export function DeckForm({ task, decks, onClose, onSaved }: { task: DeckTask; decks: DeckRow[]; onClose: () => void; onSaved: (deckId: number) => void }): JSX.Element {
  const parts = task.mode === 'rename' ? task.deck.name.split('::') : []
  const [name, setName] = useState(parts.at(-1) ?? '')
  const [parent, setParent] = useState(task.mode === 'create' ? decks.find((d) => d.id === task.parent)?.name ?? '' : parts.slice(0, -1).join('::'))
  const [problem, setProblem] = useState('')
  // A deck cannot go inside itself
  const possible = task.mode === 'create' ? decks : decks.filter((d) => d.id !== task.deck.id && !d.name.startsWith(`${task.deck.name}::`))

  const save = async (): Promise<void> => {
    const full = [parent, name.trim()].filter(Boolean).join('::')
    try {
      if (task.mode === 'create') return onSaved(await call('createDeck', full))
      await call('renameDeck', task.deck.id, full)
      onSaved(task.deck.id)
    } catch (err) {
      setProblem(messageOf(err))
    }
  }
  return (
    <Modal title={task.mode === 'create' ? 'New deck' : 'Rename or move deck'} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void save() }}>
        <Field label="Name">
          <input className="hm-input" required maxLength={200} value={name} onChange={(e) => { setName(e.target.value); setProblem('') }} />
        </Field>
        {possible.length > 0 && (
          <Field label="Inside">
            <select className="hm-input" value={parent} onChange={(e) => { setParent(e.target.value); setProblem('') }}>
              <option value="">No other deck</option>
              {possible.map((d) => <option key={d.id} value={d.name}>{deckLabel(d.name)}</option>)}
            </select>
          </Field>
        )}
        {problem && <p className="hm-error" role="alert">{problem}</p>}
        <div className="hm-actions">
          <button type="button" className="hm-btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="hm-btn hm-btn-main">{task.mode === 'create' ? 'Create deck' : 'Save'}</button>
        </div>
      </form>
    </Modal>
  )
}

export function ImportForm({ file, onClose, onDone }: { file: string; onClose: () => void; onDone: () => void }): JSX.Element {
  const [progress, setProgress] = useState(true)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const [result, setResult] = useState<ImportResult | null>(null)

  const run = async (): Promise<void> => {
    setBusy(true)
    setProblem('')
    const res = await window.reves.flashcards.importPackage(file, progress)
    setBusy(false)
    if (!res.ok || !res.data) return setProblem(res.error ?? 'The deck could not be imported.')
    setResult(res.data)
    onDone()
  }
  const close = (): void => {
    if (!busy) onClose()
  }
  if (result) {
    const lines = [
      result.added > 0 && `${plural(result.added, 'new note')}, ${plural(result.cards, 'card')}`,
      result.updated > 0 && `${plural(result.updated, 'note')} updated`,
      result.unchanged > 0 && `${plural(result.unchanged, 'note')} you already had`,
      result.media > 0 && plural(result.media, 'picture or sound', 'pictures and sounds')
    ].filter(Boolean) as string[]
    return (
      <Modal title={result.decks.length ? `Imported ${result.decks.slice(0, 3).join(', ')}` : 'Import finished'} onClose={onClose}>
        <ul className="fc-result">{lines.length ? lines.map((l) => <li key={l}>{l}</li>) : <li>There was nothing new in this file.</li>}</ul>
        {result.missing.length > 0 && <p className="hm-error">{plural(result.missing.length, 'media file')} could not be read from this package: {result.missing.slice(0, 5).join(', ')}{result.missing.length > 5 && '…'}</p>}
        <div className="hm-actions"><button type="button" className="hm-btn hm-btn-main" onClick={onClose}>Done</button></div>
      </Modal>
    )
  }
  return (
    <Modal title="Import deck" onClose={close}>
      <p className="hm-hint selectable">{file.split(/[\\/]/).pop()}</p>
      <Check label="Keep the review progress and options in this file" checked={progress} onChange={setProgress} />
      <p className="hm-hint">Cards you already have keep their own progress. Their text is updated if the file is newer.</p>
      {problem && <p className="hm-error" role="alert">{problem}</p>}
      <div className="hm-actions">
        <button type="button" className="hm-btn" disabled={busy} onClick={close}>Cancel</button>
        <button type="button" className="hm-btn hm-btn-main" disabled={busy} onClick={() => void run()}>{busy ? 'Importing…' : 'Import'}</button>
      </div>
    </Modal>
  )
}

export function ExportForm({ deckId, decks, onClose }: { deckId: number | null; decks: DeckRow[]; onClose: () => void }): JSX.Element {
  const [chosen, setChosen] = useState(deckId)
  const [progress, setProgress] = useState(true)
  const [media, setMedia] = useState(true)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')

  const run = async (): Promise<void> => {
    setBusy(true)
    setProblem('')
    const res = await window.reves.flashcards.exportPackage({ deckId: chosen, progress, media }, decks.find((d) => d.id === chosen)?.name ?? 'Flashcards')
    setBusy(false)
    if (res.cancelled) return
    if (!res.ok || !res.data) return setProblem(res.error ?? 'The deck could not be exported.')
    const { cards, missing, file } = res.data
    useAppStore.getState().notify(`Exported ${plural(cards, 'card')} to ${file.split(/[\\/]/).pop()}.${missing.length ? ` ${plural(missing.length, 'media file')} could not be found.` : ''}`, missing.length ? 'info' : 'success')
    onClose()
  }
  return (
    <Modal title="Export to .apkg" onClose={() => !busy && onClose()}>
      <Field label="Cards">
        <select className="hm-input" value={chosen ?? ''} onChange={(e) => setChosen(e.target.value ? Number(e.target.value) : null)}>
          <option value="">All decks</option>
          {decks.map((d) => <option key={d.id} value={d.id}>{deckLabel(d.name)}</option>)}
        </select>
      </Field>
      <Check label="Include my review progress and deck options" checked={progress} onChange={setProgress} />
      <Check label="Include pictures and sounds" checked={media} onChange={setMedia} />
      <p className="hm-hint">Leave the progress out when you share a deck with someone.</p>
      {problem && <p className="hm-error" role="alert">{problem}</p>}
      <div className="hm-actions">
        <button type="button" className="hm-btn" disabled={busy} onClick={onClose}>Cancel</button>
        <button type="button" className="hm-btn hm-btn-main" disabled={busy} onClick={() => void run()}>{busy ? 'Exporting…' : 'Export…'}</button>
      </div>
    </Modal>
  )
}
