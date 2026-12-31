import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeft, EllipsisVertical, Pencil, Undo2, Volume2 } from 'lucide-react'
import type { Ease, StudyState } from '@shared/flashcards'
import { ContextMenu } from '@/components/ContextMenu'
import { IconButton } from '@/modules/home/ui'
import { useAppStore } from '@/store/useAppStore'
import { CardEditor } from './CardEditor'
import { CardFrame, type CardFrameHandle } from './CardFrame'
import { DeckOptionsForm } from './DeckOptionsForm'
import { call, complain, deckLabel, plural, show } from './flashcardStore'

const GRADES: Array<{ ease: Ease; label: string; className: string }> = [
  { ease: 1, label: 'Again', className: 'fc-again' },
  { ease: 2, label: 'Hard', className: 'fc-hard' },
  { ease: 3, label: 'Good', className: 'fc-good' },
  { ease: 4, label: 'Easy', className: 'fc-easy' }
]

export function StudyView({ deckId }: { deckId: number | null }): JSX.Element {
  const [state, setState] = useState<StudyState | null>(null)
  const [revealed, setRevealed] = useState(false)
  const [typed, setTyped] = useState('')
  const [deckName, setDeckName] = useState('')
  const [editing, setEditing] = useState(false)
  const [options, setOptions] = useState(false)
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
  const page = useRef<HTMLDivElement>(null)
  const frame = useRef<CardFrameHandle>(null)
  const busy = useRef(false)
  const since = useRef(Date.now())

  const card = state?.card ?? null

  /** One step at a time: a second key press must not answer the next card */
  const step = useCallback(async (work: () => Promise<StudyState>) => {
    if (busy.current) return
    busy.current = true
    try {
      setState(await work())
      setRevealed(false)
      setTyped('')
      since.current = Date.now()
    } catch (err) {
      complain(err)
    } finally {
      busy.current = false
    }
  }, [])

  const refresh = useCallback(() => step(() => call('study', deckId)), [step, deckId])
  useEffect(() => {
    void refresh()
    if (deckId !== null) call('options', deckId).then((o) => setDeckName(o.deck.name), () => show({ page: 'decks' }))
  }, [refresh, deckId])

  // Learning cards come back after a few minutes
  const waiting = state?.waiting ?? null
  useEffect(() => {
    if (waiting === null) return undefined
    const timer = setTimeout(() => void refresh(), Math.max(5, Math.min(waiting - 1200, 3600)) * 1000)
    return () => clearTimeout(timer)
  }, [state, waiting, refresh])

  const questionSounds = card ? card.question.sounds.map((_, i) => i) : []
  const answerSounds = card ? card.answer.sounds.map((_, i) => card.question.sounds.length + i) : []

  // Keys work as soon as a card shows; sounds play by themselves unless the deck says otherwise
  useEffect(() => {
    if (!card) return
    if (revealed || card.typed === null) page.current?.focus()
    if (card.autoplay) frame.current?.play(revealed ? answerSounds : questionSounds)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [card, revealed])

  const replay = (): void => frame.current?.play(!revealed ? questionSounds : card?.replayQuestion ? [...questionSounds, ...answerSounds] : answerSounds)
  const reveal = (): void => {
    setTyped(frame.current?.typed() ?? '')
    setRevealed(true)
  }
  const grade = (ease: Ease): void => {
    if (card && revealed) void step(() => call('answer', deckId, card.id, ease, Date.now() - since.current))
  }
  const undo = (): void => {
    if (state?.canUndo) void step(() => call('undo', deckId))
  }
  const setAside = (how: 'bury' | 'suspend'): void => {
    if (!card) return
    void step(async () => {
      if (how === 'bury') return call('bury', deckId, card.id)
      await call('suspend', [card.id], true, true)
      return call('study', deckId)
    })
  }
  const remove = async (): Promise<void> => {
    if (!card) return
    const ok = await useAppStore.getState().confirm({ title: 'Delete this card?', message: 'The card, any other cards made from the same text, and their review history will be deleted. This cannot be undone.', confirmLabel: 'Delete', variant: 'danger' })
    if (ok) await step(async () => { await call('deleteNotes', [card.noteId]); return call('study', deckId) })
  }

  const onKey = (e: KeyboardEvent): void => {
    if (e.defaultPrevented || editing || options) return
    const target = e.target as HTMLElement
    const inText = /^(input|textarea|select)$/i.test(target.tagName) && target.id === 'typeans'
    const fromCard = target.ownerDocument !== document
    if (e.ctrlKey || e.metaKey || e.altKey) {
      if (!inText && e.key.toLowerCase() === 'z' && e.ctrlKey && !e.shiftKey) {
        e.preventDefault()
        undo()
      } else if (fromCard) {
        // Shortcuts of the app, pressed while the card has the focus
        const copy = new KeyboardEvent('keydown', { key: e.key, code: e.code, ctrlKey: e.ctrlKey, altKey: e.altKey, shiftKey: e.shiftKey, metaKey: e.metaKey, bubbles: true, cancelable: true })
        if (!window.dispatchEvent(copy)) e.preventDefault()
      }
      return
    }
    if (!card) return
    if (inText && e.key !== 'Enter') return
    if ((e.key === ' ' || e.key === 'Enter') && target.closest('button, a, video')) return
    const actions: Record<string, () => void> = {
      ' ': () => (revealed ? grade(3) : reveal()), Enter: () => (revealed ? grade(3) : reveal()),
      '1': () => grade(1), '2': () => grade(2), '3': () => grade(3), '4': () => grade(4),
      r: replay, F5: replay, '5': () => frame.current?.pause(), '6': () => frame.current?.skip(-5), '7': () => frame.current?.skip(5),
      u: undo, e: () => setEditing(true), '-': () => setAside('bury'), '@': () => setAside('suspend')
    }
    const action = actions[e.key.length === 1 ? e.key.toLowerCase() : e.key]
    if (!action) return
    e.preventDefault()
    if (!e.repeat) action()
  }

  const title = deckId === null ? 'All decks' : deckLabel(deckName)
  const counts = state?.counts
  return (
    <div className="hm-page fc-page fc-study" ref={page} tabIndex={-1} onKeyDown={(e) => onKey(e.nativeEvent)}>
      <header className="fc-head">
        <button type="button" className="hm-link" onClick={() => show({ page: 'decks' })}>
          <ArrowLeft /> Decks
        </button>
        <h1 title={title}>{title}</h1>
        {counts && (
          <p className="fc-counts" aria-label={`${counts.fresh} new, ${counts.learning} learning, ${counts.due} due`}>
            <span className="fc-new" title="New" data-now={card?.kind === 'fresh'}>{counts.fresh}</span>
            <span className="fc-learn" title="Learning" data-now={card?.kind === 'learning'}>{counts.learning}</span>
            <span className="fc-due" title="Due" data-now={card?.kind === 'due'}>{counts.due}</span>
          </p>
        )}
        <span className="hm-push" />
        {state?.canUndo && <IconButton label="Undo the last answer (Ctrl+Z)" onClick={undo}><Undo2 /></IconButton>}
        {card && (
          <>
            {(questionSounds.length > 0 || (revealed && answerSounds.length > 0)) && <IconButton label="Play the sound again (R)" onClick={replay}><Volume2 /></IconButton>}
            <IconButton label="Edit (E)" onClick={() => setEditing(true)}><Pencil /></IconButton>
            <button type="button" className="hm-icon" aria-label="More" title="More" onClick={(e) => {
              const box = e.currentTarget.getBoundingClientRect()
              setMenu({ x: box.right - 200, y: box.bottom + 4 })
            }}>
              <EllipsisVertical />
            </button>
          </>
        )}
      </header>

      {card ? (
        <>
          <CardFrame
            ref={frame}
            css={card.css}
            ord={card.ord}
            side={revealed ? card.answer : card.question}
            sounds={[...card.question.sounds, ...card.answer.sounds]}
            label={revealed ? 'Answer' : 'Question'}
            isAnswer={revealed}
            comparison={card.typed === null ? null : { typed, wanted: card.typed }}
            onKey={onKey}
          />
          <footer className="fc-foot">
            {revealed ? (
              GRADES.map(({ ease, label, className }) => (
                <button key={ease} type="button" className={`fc-grade ${className}`} title={`${label} (${ease})`} onClick={() => grade(ease)}>
                  <b>{label}</b>
                  <small>{card.intervals[ease - 1]}</small>
                </button>
              ))
            ) : (
              <button type="button" className="fc-grade fc-show" title="Show answer (Space)" onClick={reveal}>
                <b>Show answer</b>
              </button>
            )}
          </footer>
        </>
      ) : (
        state && <Finished state={state} deckId={deckId} onRaise={() => setOptions(true)} />
      )}

      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          onClose={() => setMenu(null)}
          items={[
            { label: 'Hide until tomorrow', shortcut: '-', onClick: () => setAside('bury') },
            { label: 'Suspend card', shortcut: '@', onClick: () => setAside('suspend') },
            { separator: true },
            { label: 'Delete card…', danger: true, onClick: () => void remove() }
          ]}
        />
      )}
      {editing && card && <CardEditor noteId={card.noteId} deckId={null} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); void refresh() }} />}
      {options && deckId !== null && <DeckOptionsForm deckId={deckId} today onClose={() => setOptions(false)} onSaved={() => { setOptions(false); void refresh() }} />}
    </div>
  )
}

function Finished({ state, deckId, onRaise }: { state: StudyState; deckId: number | null; onRaise: () => void }): JSX.Element {
  const { waiting, held } = state
  const more = [held.due > 0 && plural(held.due, 'review'), held.fresh > 0 && plural(held.fresh, 'new card')].filter(Boolean).join(' and ')
  return (
    <div className="hm-blank fc-finished">
      <h2>{waiting === null ? 'Done for today' : 'Done for now'}</h2>
      {waiting !== null && <p>The next learning card is ready in {plural(Math.max(1, Math.round(waiting / 60)), 'minute')}.</p>}
      {more && <p>{more} {held.due + held.fresh === 1 ? 'is' : 'are'} held back by the daily limits.</p>}
      <div className="hm-actions-center">
        {more && deckId !== null && <button type="button" className="hm-btn" onClick={onRaise}>Study more today…</button>}
        <button type="button" className="hm-btn hm-btn-main" onClick={() => show({ page: 'decks' })}>Back to decks</button>
      </div>
    </div>
  )
}
