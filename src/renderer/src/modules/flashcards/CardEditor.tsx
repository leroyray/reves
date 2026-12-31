import { useEffect, useRef, useState } from 'react'
import { Bold, Eye, Image, Italic, Mic, Paperclip, Square, Subscript, Superscript, Underline } from 'lucide-react'
import type { DeckRow, NoteDraft, NotePreview, NoteType } from '@shared/flashcards'
import { Field, IconButton, Modal } from '@/modules/home/ui'
import { useAppStore } from '@/store/useAppStore'
import { CardFields, type CardFieldsHandle } from './CardFields'
import { CardFrame, type CardFrameHandle } from './CardFrame'
import { call, complain, deckLabel, messageOf, plural } from './flashcardStore'

const LAST_TYPE = 'reves-flashcard-type'
const LAST_DECK = 'reves-flashcard-deck'

const stamp = (): string => new Date().toISOString().replace(/\D/g, '').slice(0, 14)

/** Makes cards, or changes one. Cards are only ever made here, never from notes. */
export function CardEditor({ noteId, deckId, onClose, onSaved }: { noteId: number | null; deckId: number | null; onClose: () => void; onSaved: () => void }): JSX.Element | null {
  const [types, setTypes] = useState<NoteType[]>([])
  const [decks, setDecks] = useState<DeckRow[]>([])
  const [typeId, setTypeId] = useState(0)
  const [target, setTarget] = useState(0)
  const [tags, setTags] = useState('')
  const [problem, setProblem] = useState('')
  const [isDouble, setIsDouble] = useState(false)
  const [added, setAdded] = useState('')
  const [preview, setPreview] = useState<NotePreview | null>(null)
  const [recorder, setRecorder] = useState<MediaRecorder | null>(null)
  const fields = useRef<CardFieldsHandle>(null)
  const kept = useRef<string[]>([])
  const picker = useRef<HTMLInputElement>(null)
  const pickKind = useRef('image/*')
  const dirty = useRef(false)
  const anyAdded = useRef(false)

  useEffect(() => {
    void Promise.all([call('noteTypes'), call('overview'), noteId === null ? null : call('note', noteId)]).then(([allTypes, overview, note]) => {
      setTypes(allTypes)
      setDecks(overview.decks)
      kept.current = note?.fields ?? []
      setTags(note?.tags.join(' ') ?? '')
      const lastType = Number(localStorage.getItem(LAST_TYPE))
      setTypeId(note?.typeId ?? (allTypes.find((t) => t.id === lastType) ?? allTypes.find((t) => t.name === 'Basic') ?? allTypes[0]).id)
      const lastDeck = Number(localStorage.getItem(LAST_DECK))
      setTarget(note?.deckId ?? deckId ?? (overview.decks.find((d) => d.id === lastDeck) ?? overview.decks[0])?.id ?? 1)
    }).catch((err) => { complain(err); onClose() })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // The fields load on their own, and then take the text that is waiting for them
  useEffect(() => {
    if (typeId && !preview) fields.current?.setValues(kept.current)
  }, [typeId, preview])

  useEffect(() => () => recorder?.stream.getTracks().forEach((t) => t.stop()), [recorder])

  const type = types.find((t) => t.id === typeId)
  if (!type) return null

  const draft = (): NoteDraft => {
    if (!preview) kept.current = fields.current?.values() ?? kept.current
    return { id: noteId, typeId, deckId: target, fields: type.fields.map((_, i) => kept.current[i] ?? ''), tags: tags.split(/[\s,]+/).filter(Boolean) }
  }

  const close = async (): Promise<void> => {
    const app = useAppStore.getState()
    if (app.confirmRequest) return
    const text = draft().fields.some((f) => f.trim())
    if (dirty.current && text && !(await app.confirm({ title: 'Close without saving?', message: 'What you wrote on this card will be lost.', confirmLabel: 'Close', cancelLabel: 'Keep editing', variant: 'warning' }))) return
    if (anyAdded.current) onSaved()
    onClose()
  }

  const save = async (anyway = false): Promise<void> => {
    const note = draft()
    setProblem('')
    setAdded('')
    try {
      if (noteId === null && !anyway && (await call('isDuplicate', note))) return setIsDouble(true)
      setIsDouble(false)
      const { cards } = await call('saveNote', note)
      dirty.current = false
      if (noteId !== null) return onSaved()
      anyAdded.current = true
      localStorage.setItem(LAST_TYPE, String(typeId))
      localStorage.setItem(LAST_DECK, String(target))
      setAdded(`Added ${plural(cards, 'card')} to ${deckLabel(decks.find((d) => d.id === target)?.name ?? '')}.`)
      kept.current = []
      if (preview) setPreview(null)
      else fields.current?.setValues([])
    } catch (err) {
      setProblem(messageOf(err))
    }
  }

  const togglePreview = async (): Promise<void> => {
    if (preview) return setPreview(null)
    setProblem('')
    try {
      const shown = await call('preview', draft())
      if (!shown.cards.length) return setProblem(type.cloze ? 'Hide at least one word first: select it and press [...].' : 'There is nothing on the front yet.')
      setPreview(shown)
    } catch (err) {
      setProblem(messageOf(err))
    }
  }

  const pick = (accept: string): void => {
    pickKind.current = accept
    picker.current!.accept = accept
    picker.current!.click()
  }

  const record = async (): Promise<void> => {
    if (recorder) return recorder.stop()
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      // Phones that sync with Anki cannot all play WebM
      const mp4 = 'audio/mp4;codecs=mp4a.40.2'
      const kind = MediaRecorder.isTypeSupported(mp4) ? mp4 : 'audio/webm;codecs=opus'
      const machine = new MediaRecorder(stream, { mimeType: kind })
      const parts: Blob[] = []
      machine.ondataavailable = (e) => parts.push(e.data)
      machine.onstop = () => {
        stream.getTracks().forEach((t) => t.stop())
        setRecorder(null)
        dirty.current = true
        void fields.current?.addFiles([{ name: `recording-${stamp()}.${kind === mp4 ? 'm4a' : 'webm'}`, file: new Blob(parts, { type: kind }) }])
      }
      machine.start()
      setRecorder(machine)
    } catch {
      complain(new Error('No microphone could be used. Check that one is connected, and allowed in the Windows privacy settings.'))
    }
  }

  const tool = (label: string, icon: JSX.Element, run: () => void, active?: boolean): JSX.Element => (
    // Keeps the selection in the field
    <span onMouseDown={(e) => e.preventDefault()}>
      <IconButton label={label} active={active} onClick={run}>{icon}</IconButton>
    </span>
  )

  return (
    <Modal title={noteId === null ? 'Add card' : 'Edit card'} onClose={() => void close()} wide>
      <div className="hm-row">
        <Field label="Type">
          <select className="hm-input" value={typeId} disabled={noteId !== null || preview !== null} onChange={(e) => { draft(); setTypeId(Number(e.target.value)) }}>
            {types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </Field>
        <Field label="Deck">
          <select className="hm-input" value={target} onChange={(e) => { dirty.current = true; setTarget(Number(e.target.value)) }}>
            {decks.map((d) => <option key={d.id} value={d.id}>{deckLabel(d.name)}</option>)}
          </select>
        </Field>
      </div>

      <div className="fc-tools" role="toolbar" aria-label="Card tools">
        {!preview && (
          <>
            {tool('Bold (Ctrl+B)', <Bold />, () => fields.current?.command('bold'))}
            {tool('Italic (Ctrl+I)', <Italic />, () => fields.current?.command('italic'))}
            {tool('Underline (Ctrl+U)', <Underline />, () => fields.current?.command('underline'))}
            {tool('Subscript', <Subscript />, () => fields.current?.command('subscript'))}
            {tool('Superscript', <Superscript />, () => fields.current?.command('superscript'))}
            <i />
            {tool('Add a picture', <Image />, () => pick('image/*'))}
            {tool('Add a sound or video', <Paperclip />, () => pick('audio/*,video/*'))}
            {tool(recorder ? 'Stop recording' : 'Record your voice', recorder ? <Square /> : <Mic />, () => void record(), Boolean(recorder))}
            {recorder && <small className="fc-recording" role="status">Recording…</small>}
            {type.cloze && (
              <button type="button" className="hm-btn fc-cloze" title="Hide the selected words (Ctrl+Shift+C). Hold Shift to hide them together with the last ones." onMouseDown={(e) => e.preventDefault()} onClick={(e) => fields.current?.cloze(e.shiftKey)}>
                [...]
              </button>
            )}
          </>
        )}
        <button type="button" className="hm-link hm-push" aria-pressed={preview !== null} onClick={() => void togglePreview()}>
          <Eye /> {preview ? 'Back to editing' : 'Preview'}
        </button>
      </div>

      {preview ? (
        <Preview preview={preview} />
      ) : (
        <CardFields
          key={typeId}
          ref={fields}
          names={type.fields}
          onInput={() => { dirty.current = true; setIsDouble(false); setProblem(''); setAdded('') }}
          onSubmit={() => void save()}
          onEscape={() => void close()}
        />
      )}
      <input ref={picker} type="file" multiple hidden onChange={(e) => {
        const files = [...(e.target.files ?? [])].map((file) => ({ file, name: file.name }))
        e.target.value = ''
        dirty.current = true
        void fields.current?.addFiles(files)
      }} />

      <Field label="Tags">
        <input className="hm-input" value={tags} placeholder="Separated by spaces" onChange={(e) => { setTags(e.target.value); dirty.current = true }} />
      </Field>

      {problem && <p className="hm-error" role="alert">{problem}</p>}
      {isDouble && <p className="fc-double" role="alert">You already have a card with this {type.fields[0].toLowerCase()}.</p>}
      <div className="hm-actions">
        <span className="hm-hint hm-push-right" role="status">{added}</span>
        <button type="button" className="hm-btn" onClick={() => void close()}>{noteId === null ? 'Close' : 'Cancel'}</button>
        <button type="button" className="hm-btn hm-btn-main" title="Ctrl+Enter" onClick={() => void save(isDouble)}>
          {noteId !== null ? 'Save' : isDouble ? 'Add anyway' : 'Add card'}
        </button>
      </div>
    </Modal>
  )
}

function Preview({ preview }: { preview: NotePreview }): JSX.Element {
  const [at, setAt] = useState(0)
  const [front, back] = [useRef<CardFrameHandle>(null), useRef<CardFrameHandle>(null)]
  const card = preview.cards[Math.min(at, preview.cards.length - 1)]
  const sounds = [...card.question.sounds, ...card.answer.sounds]
  return (
    <div className="fc-preview">
      {preview.cards.length > 1 && (
        <div className="hm-kinds" role="group" aria-label="Card">
          {preview.cards.map((c, i) => <button key={c.ord} type="button" aria-pressed={i === at} onClick={() => setAt(i)}>{c.name}</button>)}
        </div>
      )}
      <div className="fc-sides">
        <CardFrame ref={front} css={preview.css} ord={card.ord} side={card.question} sounds={sounds} label="Front" isAnswer={false} />
        <CardFrame ref={back} css={preview.css} ord={card.ord} side={card.answer} sounds={sounds} label="Back" isAnswer={false} comparison={card.typed === null ? null : { typed: '', wanted: card.typed }} />
      </div>
    </div>
  )
}
