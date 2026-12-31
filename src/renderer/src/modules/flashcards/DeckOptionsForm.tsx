import { useEffect, useState } from 'react'
import { Copy, Pencil, Plus, Trash2 } from 'lucide-react'
import type { DeckLimits, DeckOptions, Preset } from '@shared/flashcards'
import { Check, Field, IconButton, Modal } from '@/modules/home/ui'
import { call, complain, deckLabel, messageOf, plural } from './flashcardStore'

type Scope = 'preset' | 'deck' | 'today'
type EditablePreset = DeckOptions['presets'][number]

const UNITS: Record<string, number> = { s: 1 / 60, m: 1, h: 60, d: 1440 }

/** Minutes as "1m 10m 1d" */
function writeSteps(steps: number[]): string {
  return steps.map((m) => (m >= 1440 && m % 1440 === 0 ? `${m / 1440}d` : m >= 60 && m % 60 === 0 ? `${m / 60}h` : m < 1 ? `${Math.round(m * 60)}s` : `${m}m`)).join(' ')
}

function readSteps(text: string): number[] | null {
  const steps = text.trim().split(/[\s,]+/).filter(Boolean).map((part) => {
    const m = part.match(/^(\d+(?:\.\d+)?)([smhd]?)$/i)
    return m ? Number(m[1]) * UNITS[(m[2] || 'm').toLowerCase()] : NaN
  })
  return steps.every((n) => n > 0 && n <= 525600) ? steps : null
}

/** A number that can be empty or half typed while it is edited */
function NumberField({ label, value, onChange, min, max, step = 1, hint }: { label: string; value: number; onChange: (n: number) => void; min: number; max: number; step?: number; hint?: string }): JSX.Element {
  const [text, setText] = useState(String(value))
  useEffect(() => setText((t) => (t !== '' && Number(t) === value ? t : String(value))), [value])
  return (
    <Field label={label}>
      <input
        className="hm-input" type="number" required min={min} max={max} step={step} title={hint} value={text}
        onChange={(e) => {
          setText(e.target.value)
          if (e.target.value !== '' && e.target.validity.valid) onChange(Number(e.target.value))
        }}
      />
    </Field>
  )
}

function StepsField({ label, value, onChange }: { label: string; value: number[]; onChange: (steps: number[]) => void }): JSX.Element {
  const [text, setText] = useState(writeSteps(value))
  return (
    <Field label={label}>
      <input
        className="hm-input" value={text} placeholder="None" title="Times such as 30s, 10m, 1h or 1d, with spaces between them"
        onChange={(e) => {
          setText(e.target.value)
          const steps = readSteps(e.target.value)
          e.target.setCustomValidity(steps ? '' : 'Write times such as 1m 10m 1d.')
          if (steps) onChange(steps)
        }}
      />
    </Field>
  )
}

export function DeckOptionsForm({ deckId, today = false, onClose, onSaved }: { deckId: number; today?: boolean; onClose: () => void; onSaved: () => void }): JSX.Element | null {
  const [data, setData] = useState<DeckOptions | null>(null)
  const [presets, setPresets] = useState<EditablePreset[]>([])
  const [presetId, setPresetId] = useState(0)
  const [limits, setLimits] = useState<DeckLimits>({ newPerDay: null, reviewsPerDay: null, newToday: null, reviewsToday: null })
  const [scope, setScope] = useState<Scope>(today ? 'today' : 'preset')
  const [naming, setNaming] = useState<{ mode: 'new' | 'copy' | 'rename'; name: string } | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    call('options', deckId).then((d) => {
      setData(d)
      setPresets(d.presets)
      setPresetId(d.deck.presetId)
      setLimits(d.limits)
      if (!today) setScope(d.limits.newToday !== null || d.limits.reviewsToday !== null ? 'today' : d.limits.newPerDay !== null || d.limits.reviewsPerDay !== null ? 'deck' : 'preset')
    }, (err) => { complain(err); onClose() })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deckId])

  const preset = presets.find((p) => p.id === presetId)
  if (!data || !preset) return null

  const change = (patch: Partial<Preset>): void => setPresets((all) => all.map((p) => (p.id === presetId ? { ...p, ...patch } : p)))
  const users = preset.decks - (data.deck.presetId === presetId ? 1 : 0)

  // What applies when a narrower limit is not set
  const forDeck = { fresh: limits.newPerDay ?? preset.newPerDay, due: limits.reviewsPerDay ?? preset.reviewsPerDay }
  const shown = scope === 'preset' ? { fresh: preset.newPerDay, due: preset.reviewsPerDay } : scope === 'deck' ? forDeck : { fresh: limits.newToday ?? forDeck.fresh, due: limits.reviewsToday ?? forDeck.due }
  const setLimit = (kind: 'fresh' | 'due', n: number): void => {
    if (scope === 'preset') change(kind === 'fresh' ? { newPerDay: n } : { reviewsPerDay: n })
    else if (scope === 'deck') setLimits((l) => ({ ...l, [kind === 'fresh' ? 'newPerDay' : 'reviewsPerDay']: n }))
    else setLimits((l) => ({ ...l, [kind === 'fresh' ? 'newToday' : 'reviewsToday']: n }))
  }
  const isOwn = scope === 'deck' ? limits.newPerDay !== null || limits.reviewsPerDay !== null : scope === 'today' && (limits.newToday !== null || limits.reviewsToday !== null)

  const finishNaming = (): void => {
    const name = naming?.name.trim()
    if (!naming || !name) return
    if (naming.mode === 'rename') change({ name })
    else {
      const id = Math.min(0, ...presets.map((p) => p.id)) - 1
      const from = naming.mode === 'copy' ? preset : presets.find((p) => p.id === 1) ?? preset
      setPresets((all) => [...all, { ...from, id, name, decks: 0 }])
      setPresetId(id)
    }
    setNaming(null)
  }

  const save = async (): Promise<void> => {
    try {
      await call('saveOptions', deckId, presetId, presets.map(({ decks: _decks, ...p }) => p), limits)
      onSaved()
    } catch (err) {
      setError(messageOf(err))
    }
  }

  return (
    <Modal title={`Options for ${deckLabel(data.deck.name)}`} onClose={onClose} wide>
      {naming && (
        <form className="fc-naming" onSubmit={(e) => { e.preventDefault(); finishNaming() }}>
          <div className="hm-row">
            <input className="hm-input" autoFocus required maxLength={100} aria-label="Preset name" placeholder="Preset name" value={naming.name} onChange={(e) => setNaming({ ...naming, name: e.target.value })} />
            <button type="submit" className="hm-btn hm-btn-main">{naming.mode === 'rename' ? 'Rename' : 'Create'}</button>
            <button type="button" className="hm-btn" onClick={() => setNaming(null)}>Cancel</button>
          </div>
        </form>
      )}
      <form key={presetId} className="fc-options" onSubmit={(e) => { e.preventDefault(); void save() }}>
        <div className="fc-preset">
          <Field label="Preset">
            <select className="hm-input" value={presetId} onChange={(e) => setPresetId(Number(e.target.value))}>
              {presets.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </Field>
          <IconButton label="New preset" onClick={() => setNaming({ mode: 'new', name: '' })}><Plus /></IconButton>
          <IconButton label="Copy this preset" onClick={() => setNaming({ mode: 'copy', name: `${preset.name} copy` })}><Copy /></IconButton>
          <IconButton label="Rename this preset" onClick={() => setNaming({ mode: 'rename', name: preset.name })}><Pencil /></IconButton>
          {preset.id !== 1 && (
            <IconButton label="Delete this preset. Decks that use it go back to Default." onClick={() => { setPresets((all) => all.filter((p) => p.id !== presetId)); setPresetId(1) }}><Trash2 /></IconButton>
          )}
        </div>
        {users > 0 && <p className="hm-hint">{plural(users, 'other deck')} {users === 1 ? 'uses' : 'use'} this preset, and will change too. Limits can be set for this deck alone.</p>}

        <h3>Daily limits</h3>
        <div className="hm-kinds fc-scope" role="group" aria-label="Limits apply to">
          <button type="button" aria-pressed={scope === 'preset'} onClick={() => setScope('preset')}>Preset</button>
          <button type="button" aria-pressed={scope === 'deck'} onClick={() => setScope('deck')}>This deck</button>
          <button type="button" aria-pressed={scope === 'today'} onClick={() => setScope('today')}>Today only</button>
          {isOwn && (
            <button type="button" className="fc-clear" onClick={() => setLimits((l) => (scope === 'deck' ? { ...l, newPerDay: null, reviewsPerDay: null } : { ...l, newToday: null, reviewsToday: null }))}>
              Remove these limits
            </button>
          )}
        </div>
        <div className="hm-row" key={scope}>
          <NumberField label={scope === 'today' ? 'New cards today' : 'New cards a day'} min={0} max={9999} value={shown.fresh} onChange={(n) => setLimit('fresh', n)} />
          <NumberField label={scope === 'today' ? 'Most reviews today' : 'Most reviews a day'} min={0} max={9999} value={shown.due} onChange={(n) => setLimit('due', n)} />
        </div>
        <p className="hm-hint">A deck’s limit also counts the cards from its subdecks. Learning cards always come back, whatever the limit.</p>

        <h3>New cards</h3>
        <div className="hm-row">
          <StepsField label="Learning steps" value={preset.learningSteps} onChange={(learningSteps) => change({ learningSteps })} />
          <NumberField label="First interval after Good (days)" min={1} max={36500} value={preset.graduatingInterval} onChange={(graduatingInterval) => change({ graduatingInterval })} />
          <NumberField label="First interval after Easy (days)" min={1} max={36500} value={preset.easyInterval} onChange={(easyInterval) => change({ easyInterval })} />
        </div>
        <div className="hm-row">
          <Field label="Order">
            <select className="hm-input" value={preset.randomNewOrder ? 'random' : 'added'} onChange={(e) => change({ randomNewOrder: e.target.value === 'random' })}>
              <option value="added">Oldest first</option>
              <option value="random">Random</option>
            </select>
          </Field>
          <Field label="Show new cards">
            <select className="hm-input" value={preset.newCards} onChange={(e) => change({ newCards: e.target.value as Preset['newCards'] })}>
              <option value="mixed">Mixed with reviews</option>
              <option value="after">After reviews</option>
              <option value="before">Before reviews</option>
            </select>
          </Field>
        </div>

        <h3>Forgotten cards</h3>
        <div className="hm-row">
          <StepsField label="Relearning steps" value={preset.relearningSteps} onChange={(relearningSteps) => change({ relearningSteps })} />
          <NumberField label="Shortest interval (days)" min={1} max={36500} value={preset.minimumInterval} onChange={(minimumInterval) => change({ minimumInterval })} />
          <NumberField label="Lapses until marked as a leech" hint="A leech is a card that you keep forgetting. 0 turns this off." min={0} max={9999} value={preset.leechThreshold} onChange={(leechThreshold) => change({ leechThreshold })} />
        </div>
        <Check label="Suspend leeches as well as tagging them" checked={preset.leechSuspend} onChange={(leechSuspend) => change({ leechSuspend })} />

        <h3>Sound and display</h3>
        <Check label="Play sounds automatically" checked={preset.autoplay} onChange={(autoplay) => change({ autoplay })} />
        <Check label="Include the question’s sounds when replaying an answer" checked={preset.replayQuestion} onChange={(replayQuestion) => change({ replayQuestion })} />
        <Check label="Hide related cards until the next day" checked={preset.burySiblings} onChange={(burySiblings) => change({ burySiblings })} />

        <details>
          <summary>Advanced intervals</summary>
          <div className="fc-grid">
            <NumberField label="Starting ease" step={0.01} min={1.3} max={10} value={preset.startingEase} onChange={(startingEase) => change({ startingEase })} />
            <NumberField label="Easy bonus" step={0.01} min={1} max={10} value={preset.easyBonus} onChange={(easyBonus) => change({ easyBonus })} />
            <NumberField label="Hard interval" step={0.01} min={0.1} max={5} value={preset.hardInterval} onChange={(hardInterval) => change({ hardInterval })} />
            <NumberField label="Interval modifier" step={0.01} min={0.01} max={100} value={preset.intervalModifier} onChange={(intervalModifier) => change({ intervalModifier })} />
            <NumberField label="Interval kept after forgetting" step={0.01} min={0} max={1} value={preset.lapseInterval} onChange={(lapseInterval) => change({ lapseInterval })} />
            <NumberField label="Longest interval (days)" min={1} max={36500} value={preset.maximumInterval} onChange={(maximumInterval) => change({ maximumInterval })} />
          </div>
        </details>

        {error && <p className="hm-error" role="alert">{error}</p>}
        <div className="hm-actions">
          <button type="button" className="hm-btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="hm-btn hm-btn-main">Save</button>
        </div>
      </form>
    </Modal>
  )
}
