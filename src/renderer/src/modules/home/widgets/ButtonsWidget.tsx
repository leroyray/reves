import { openLink } from '@/modules/browser/browserStore'
import { useEffect, useState } from 'react'
import { ArrowLeft, ArrowRight, Pencil } from 'lucide-react'
import { newId, type ImageButton } from '@shared/dashboard'
import { isMarkdownPath } from '@shared/utils'
import { useAppStore } from '@/store/useAppStore'
import { FilteredImage } from '@/theme/FilteredImage'
import { absolutePath, imageUrl, useDashboardStore } from '../dashboardStore'
import { Field, IconButton, ImageField, Modal } from '../ui'

const NEW_HUB = '__new__'

export function ButtonsWidget({ buttons, onChange, adding, onAddOpened }: {
  buttons: ImageButton[]
  onChange: (buttons: ImageButton[]) => void
  /** Set by the Add button in the panel's heading */
  adding: boolean
  onAddOpened: () => void
}): JSX.Element {
  const root = useDashboardStore((s) => s.root)
  const hubs = useDashboardStore((s) => s.data?.hubs) ?? []
  const openHub = useAppStore((s) => s.openHub)
  const openFileTab = useAppStore((s) => s.openFileTab)
  const notify = useAppStore((s) => s.notify)
  const [editing, setEditing] = useState<ImageButton | null>(null)

  const open = (b: ImageButton): void => {
    if (b.target.type === 'url') openLink(b.target.value)
    else if (b.target.type === 'file') root && openFileTab(absolutePath(root, b.target.value))
    else {
      const hub = hubs.find((h) => h.id === b.target.value)
      if (hub) openHub(hub.id, hub.title)
      else notify('That hub page no longer exists. Edit the button to choose another.', 'error')
    }
  }
  useEffect(() => {
    if (!adding) return
    setEditing({ id: newId('button'), label: '', image: null, target: { type: 'hub', value: NEW_HUB } })
    onAddOpened()
  }, [adding])
  const at = buttons.findIndex((b) => b.id === editing?.id)
  const move = (by: number): void => {
    const next = [...buttons]
    const [item] = next.splice(at, 1)
    next.splice(at + by, 0, item)
    onChange(next)
  }

  return (
    <>
      <div className="hm-cards">
        {buttons.map((b) => (
          <div key={b.id} className="hm-card">
            <button type="button" className="hm-card-open" onClick={() => open(b)}>
              {b.image ? <FilteredImage src={imageUrl(root, b.image) ?? ''} cell={6} alt="" /> : <span className="hm-card-blank">{b.label.slice(0, 1)}</span>}
              <span>{b.label}</span>
            </button>
            <IconButton label={`Edit ${b.label}`} onClick={() => setEditing(b)} className="hm-card-edit"><Pencil /></IconButton>
          </div>
        ))}
      </div>
      {buttons.length === 0 && <p className="hm-hint">No topics yet. Choose Add to make your first one.</p>}
      {editing && (
        <ButtonEditor
          button={editing}
          isNew={at < 0}
          onClose={() => setEditing(null)}
          onRemove={() => { onChange(buttons.filter((b) => b.id !== editing.id)); setEditing(null) }}
          onSave={(b) => { onChange(at < 0 ? [...buttons, b] : buttons.map((x) => (x.id === b.id ? b : x))); setEditing(null) }}
          tools={at >= 0 && (
            <>
              <IconButton label="Move earlier" onClick={() => at > 0 && move(-1)}><ArrowLeft /></IconButton>
              <IconButton label="Move later" onClick={() => at < buttons.length - 1 && move(1)}><ArrowRight /></IconButton>
            </>
          )}
        />
      )}
    </>
  )
}

function ButtonEditor({ button, isNew, onSave, onClose, onRemove, tools }: {
  button: ImageButton
  isNew: boolean
  onSave: (b: ImageButton) => void
  onClose: () => void
  onRemove: () => void
  tools: React.ReactNode
}): JSX.Element {
  const hubs = useDashboardStore((s) => s.data?.hubs) ?? []
  const addHub = useDashboardStore((s) => s.addHub)
  const [draft, setDraft] = useState(button)
  const [files, setFiles] = useState<string[]>([])
  const [error, setError] = useState('')
  useEffect(() => {
    window.reves.index.listFiles().then((res) =>
      setFiles(
        (res.data ?? [])
          .map((f) => f.relativePath)
          .filter((f) => isMarkdownPath(f) || /\.base$/i.test(f))
          .sort((a, b) => a.localeCompare(b))
      )
    )
  }, [])
  const { type, value } = draft.target

  const save = (): void => {
    const label = draft.label.trim()
    if (!label) return setError('Give the button a name.')
    if (type === 'url' && !/^https?:\/\/\S+$/i.test(value.trim())) return setError('Enter a link that starts with https://')
    if (type === 'file' && !files.includes(value)) return setError('Choose a note or base from the list.')
    const target = type === 'hub' && value === NEW_HUB
      ? { type, value: addHub(label, draft.image) }
      : { type, value: value.trim() }
    onSave({ ...draft, label, target })
  }

  return (
    <Modal title={isNew ? 'New image button' : 'Edit image button'} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); save() }}>
        <Field label="Name">
          <input className="hm-input" placeholder="Writing" value={draft.label} onChange={(e) => setDraft({ ...draft, label: e.target.value })} />
        </Field>
        <div className="hm-field"><span>Image</span>
          <ImageField value={draft.image} onChange={(image) => setDraft({ ...draft, image })} />
        </div>
        <Field label="Opens">
          <select className="hm-input" value={type === 'hub' ? `hub:${value}` : type}
            onChange={(e) => {
              const v = e.target.value
              setDraft({ ...draft, target: v.startsWith('hub:') ? { type: 'hub', value: v.slice(4) } : { type: v as 'file' | 'url', value: '' } })
            }}>
            <option value={`hub:${NEW_HUB}`}>A new hub page</option>
            {hubs.map((h) => <option key={h.id} value={`hub:${h.id}`}>Hub: {h.title}</option>)}
            <option value="file">A note or base</option>
            <option value="url">A web link</option>
          </select>
        </Field>
        {type === 'file' && (
          <Field label="Note or base">
            <input className="hm-input" data-suggest="hm-file-list" autoComplete="off" placeholder="Start typing a name, or .base" value={value}
              onChange={(e) => setDraft({ ...draft, target: { type, value: e.target.value } })} />
            <datalist id="hm-file-list">{files.map((f) => <option key={f} value={f} />)}</datalist>
          </Field>
        )}
        {type === 'url' && (
          <Field label="Link">
            <input className="hm-input" placeholder="https://" value={value}
              onChange={(e) => setDraft({ ...draft, target: { type, value: e.target.value } })} />
          </Field>
        )}
        {error && <p className="hm-error" role="alert">{error}</p>}
        <div className="hm-actions">
          {!isNew && <button type="button" className="hm-btn hm-btn-danger" onClick={onRemove}>Remove button</button>}
          <span className="hm-push-right">{tools}</span>
          <button type="button" className="hm-btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="hm-btn hm-btn-main">Save</button>
        </div>
      </form>
    </Modal>
  )
}
