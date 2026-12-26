import { useEffect, useRef, useState } from 'react'
import { create } from 'zustand'
import { FileText } from 'lucide-react'
import type { NoteMeta } from '@shared/types'
import { normalizePath } from '@shared/utils'
import { useAppStore } from '@/store/useAppStore'
import { absolutePath } from '@/modules/home/dashboardStore'
import { toggleNotes } from '@/modules/browser/browserStore'
import { FolderSelect, Modal } from '@/modules/home/ui'
import { activeEditor, type NoteEditor } from '@/utils/activeEditor'
import type { CommandId } from '@/utils/hotkeys'
import { DEFAULT_DATE_FORMAT, DEFAULT_TIME_FORMAT, fillTemplate, formatDate } from '@/utils/templateText'

const usePicker = create<{ editor: NoteEditor | null }>(() => ({ editor: null }))

export function runCommand(id: CommandId): void {
  if (id === 'browser-notes') {
    toggleNotes()
    return
  }
  const editor = activeEditor()
  const { config, notify } = useAppStore.getState()
  if (!editor) {
    notify('Open a note first.', 'info')
    return
  }
  const { templateDateFormat, templateTimeFormat } = config.settings
  if (id === 'insert-template') usePicker.setState({ editor })
  else if (id === 'insert-date') editor.insert(formatDate(new Date(), templateDateFormat || DEFAULT_DATE_FORMAT), 'text')
  else editor.insert(formatDate(new Date(), templateTimeFormat || DEFAULT_TIME_FORMAT), 'text')
}

async function insertTemplate(editor: NoteEditor, note: NoteMeta): Promise<void> {
  const { config, notify } = useAppStore.getState()
  const res = await window.reves.fs.readFileText(note.path)
  if (!res.ok || res.data === undefined) {
    notify(res.error ?? `Could not read the template "${note.name}".`, 'error')
    return
  }
  const fileName = normalizePath(editor.filePath).split('/').pop() ?? ''
  editor.insert(
    fillTemplate(res.data.replace(/\r\n/g, '\n'), {
      title: fileName.replace(/\.(md|markdown)$/i, ''),
      dateFormat: config.settings.templateDateFormat,
      timeFormat: config.settings.templateTimeFormat
    }),
    'template'
  )
}

/** Lists the notes in the template folder. Asks for that folder while it is not set or missing. */
export function TemplatePicker(): JSX.Element | null {
  const editor = usePicker((s) => s.editor)
  const folder = useAppStore((s) => s.config.settings.templateFolder)
  const root = useAppStore((s) => s.activeWorkspace?.path)
  const [found, setFound] = useState<boolean | null>(null)

  useEffect(() => {
    setFound(null)
    if (!editor || !root) return
    if (!folder) {
      setFound(false)
      return
    }
    let cancelled = false
    window.reves.fs.exists(absolutePath(root, folder)).then((res) => !cancelled && setFound(res.data === true))
    return () => {
      cancelled = true
    }
  }, [editor, folder, root])

  if (!editor || found === null) return null
  const close = (): void => usePicker.setState({ editor: null })
  return found ? (
    <PickTemplate key="pick" folder={folder} onClose={close} onPick={(note) => { close(); void insertTemplate(editor, note) }} />
  ) : (
    <PickFolder key="folder" missing={folder} onClose={close} />
  )
}

function PickFolder({ missing, onClose }: { missing: string; onClose: () => void }): JSX.Element {
  const updateSettings = useAppStore((s) => s.updateSettings)
  const [folder, setFolder] = useState('')
  return (
    <Modal title="Where are your templates?" onClose={onClose}>
      <p className="hm-hint">
        {missing
          ? `The template folder "${missing}" is not in this workspace.`
          : 'Every note in the folder you choose becomes a template. You can change it later in Settings.'}
      </p>
      <FolderSelect value={folder} onChange={setFolder} label="Template folder" emptyLabel="Choose a folder…" />
      <div className="hm-actions">
        <button type="button" className="hm-btn" onClick={onClose}>Cancel</button>
        <button
          type="button"
          className="hm-btn hm-btn-main"
          disabled={!folder}
          onClick={() => updateSettings({ templateFolder: folder })}
        >
          Use this folder
        </button>
      </div>
    </Modal>
  )
}

function PickTemplate({ folder, onClose, onPick }: {
  folder: string
  onClose: () => void
  onPick: (note: NoteMeta) => void
}): JSX.Element {
  const [notes, setNotes] = useState<NoteMeta[] | null>(null)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const listRef = useRef<HTMLDivElement>(null)

  const inside = `${normalizePath(folder)}/`
  const nameOf = (n: NoteMeta): string => normalizePath(n.relativePath).slice(inside.length).replace(/\.(md|markdown)$/i, '')

  useEffect(() => {
    window.reves.index.listNotes().then((res) =>
      setNotes(
        (res.data ?? [])
          .filter((n) => normalizePath(n.relativePath).toLowerCase().startsWith(inside.toLowerCase()))
          .sort((a, b) => nameOf(a).localeCompare(nameOf(b), undefined, { numeric: true }))
      )
    )
  }, [inside])

  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const shown = (notes ?? []).filter((n) => words.every((w) => nameOf(n).toLowerCase().includes(w)))
  const at = Math.min(active, shown.length - 1)

  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [at])

  return (
    <Modal title="Insert template" onClose={onClose}>
      <input
        className="hm-input"
        role="combobox"
        aria-label="Find a template"
        aria-expanded="true"
        aria-controls="template-list"
        aria-activedescendant={at >= 0 ? `template-${at}` : undefined}
        placeholder="Type to find a template…"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value)
          setActive(0)
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') setActive(Math.min(at + 1, shown.length - 1))
          else if (e.key === 'ArrowUp') setActive(Math.max(at - 1, 0))
          else if (e.key === 'Enter' && shown[at]) onPick(shown[at])
          else return
          e.preventDefault()
        }}
      />
      <div ref={listRef} id="template-list" role="listbox" aria-label="Templates" className="tpl-list">
        {shown.map((n, i) => {
          const parts = nameOf(n).split('/')
          const name = parts.pop()
          return (
            <div
              key={n.path}
              id={`template-${i}`}
              role="option"
              aria-selected={i === at}
              onMouseMove={() => i !== at && setActive(i)}
              onClick={() => onPick(n)}
            >
              <FileText />
              <span>{name}</span>
              {parts.length > 0 && <small>{parts.join('/')}</small>}
            </div>
          )
        })}
      </div>
      {notes !== null && shown.length === 0 && (
        <p className="hm-hint">
          {notes.length === 0
            ? `There are no notes in "${folder}" yet. Any note you put there becomes a template.`
            : 'No template has that name.'}
        </p>
      )}
    </Modal>
  )
}
