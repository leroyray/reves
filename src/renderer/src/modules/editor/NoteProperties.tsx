import { useMemo, useRef, useState, type DragEvent } from 'react'
import {
  AlignLeft,
  Braces,
  Calendar,
  CheckSquare,
  Clock,
  CornerUpRight,
  FileText,
  Hash,
  Image as ImageIcon,
  Link2,
  List,
  Plus,
  Tag,
  X
} from 'lucide-react'
import { openLink } from '@/modules/browser/browserStore'
import { useAppStore } from '@/store/useAppStore'
import type { VaultFile } from '@shared/types'
import { isMarkdownPath } from '@shared/utils'
import { getEmbedKind } from './embedUtils'
import { attachFiles, FILE_DRAG, IMAGE_DRAG, linkTo, pastedFiles } from './imageDrag'
import { OPEN_LINK, rankFiles, targetOf } from './linkCompletion'
import { fold, matchFile } from './linkMatch'
import {
  convert,
  isLink,
  kindOf,
  LINK_IN_TEXT,
  propertyUses,
  toList,
  toText,
  type PropertyEdit,
  type PropertyKind,
  type PropertyUse
} from './properties'
import { SuggestField, type Suggestion } from './SuggestField'

const KINDS: Array<{ kind: PropertyKind; label: string }> = [
  { kind: 'text', label: 'Text' },
  { kind: 'list', label: 'List' },
  { kind: 'number', label: 'Number' },
  { kind: 'checkbox', label: 'Checkbox' },
  { kind: 'date', label: 'Date' },
  { kind: 'datetime', label: 'Date & time' }
]
const ICONS = {
  text: AlignLeft,
  list: List,
  number: Hash,
  checkbox: CheckSquare,
  date: Calendar,
  datetime: Clock,
  other: Braces
}

function KindIcon({ name, kind }: { name: string; kind: PropertyKind }): JSX.Element {
  const Icon = /^tags$/i.test(name) ? Tag : /^aliases$/i.test(name) ? CornerUpRight : ICONS[kind]
  return <Icon aria-hidden="true" />
}

/** Kinds chosen for properties that are still empty. The note itself cannot say it. */
const chosenKinds = new Map<string, PropertyKind>()

const NEW = '\n new'

/** Names every note may want, offered even when no note has them yet */
const COMMON: Array<[string, PropertyKind]> = [
  ['aliases', 'list'],
  ['banner', 'text'],
  ['cssclasses', 'list'],
  ['tags', 'list']
]

interface Props {
  properties: Record<string, unknown> | null
  isBroken: boolean
  notePath: string
  files: VaultFile[]
  onEdit: (edit: PropertyEdit) => void
  onUndo: () => void
  onShowSource: () => void
}

export function NoteProperties({ properties, isBroken, notePath, files, onEdit, onUndo, onShowSource }: Props): JSX.Element {
  const notify = useAppStore((s) => s.notify)
  const uses = useMemo(() => propertyUses(files), [files])
  /** The property whose value, or name, has a field open */
  const [editing, setEditing] = useState<{ key: string; part: 'value' | 'name' } | null>(null)
  const [, redraw] = useState(0)
  const [dropAt, setDropAt] = useState<string | null>(null)
  /** Links that wait for the name of a new property */
  const pending = useRef<string[]>([])
  const entries = Object.entries(properties ?? {})
  const has = (name: string): boolean => entries.some(([k]) => k.toLowerCase() === name.toLowerCase())

  const kindFor = (key: string, value: unknown): PropertyKind => {
    const own = kindOf(key, value)
    const chosen = chosenKinds.get(key)
    // Text that looks like a date can still be text
    if (chosen && (own === null || chosen === 'text')) return own === 'other' ? own : chosen
    return own ?? uses.get(key.toLowerCase())?.kind ?? 'text'
  }

  const putLinks = (key: string, value: unknown, links: string[]): void => {
    if (links.length === 0) return
    if (kindFor(key, value) === 'list') {
      const now = toList(key, value)
      onEdit({ type: 'set', key, value: [...now, ...links.filter((l) => !now.includes(l))] })
    } else onEdit({ type: 'set', key, value: links[0] })
  }

  const attach = async (list: File[]): Promise<string[]> => {
    try {
      return (await attachFiles(notePath, list, true)).map((t) => `[[${t.replace(/\.(md|markdown)$/i, '')}]]`)
    } catch (error) {
      notify((error as Error).message, 'error')
      return []
    }
  }

  // --- Dropping pictures and files ---
  const isLinkable = (e: DragEvent): boolean =>
    [IMAGE_DRAG, FILE_DRAG, 'Files'].some((t) => e.dataTransfer.types.includes(t))

  /** A row that can hold a link, or the place for a new property. Null for a number, a date or a tick box. */
  const targetAt = (e: DragEvent): string | null => {
    const key = (e.target as Element).closest<HTMLElement>('[data-property]')?.dataset.property
    if (key === undefined) return NEW
    return ['text', 'list'].includes(kindFor(key, properties?.[key])) ? key : null
  }

  const onDragOver = (e: DragEvent): void => {
    if (!isLinkable(e) || isBroken) return
    e.preventDefault()
    e.stopPropagation()
    const target = targetAt(e)
    e.dataTransfer.dropEffect = target === null ? 'none' : 'copy'
    if (target !== dropAt) setDropAt(target)
  }

  const onDrop = async (e: DragEvent): Promise<void> => {
    if (!isLinkable(e) || isBroken) return
    e.preventDefault()
    e.stopPropagation()
    const target = targetAt(e)
    setDropAt(null)
    if (target === null) return
    const source = e.dataTransfer.getData(IMAGE_DRAG) || e.dataTransfer.getData(FILE_DRAG)
    // Read before waiting, as the browser empties it afterwards
    const dropped = [...e.dataTransfer.files]
    const links = source ? [linkTo(source, files)] : await attach(dropped)
    if (links.length === 0) return
    if (target === NEW) {
      pending.current = links
      setEditing({ key: NEW, part: 'name' })
    } else putLinks(target, properties?.[target], links)
  }

  const onPasteFiles = (key: string, value: unknown) => (data: DataTransfer): boolean => {
    const pasted = pastedFiles(data)
    if (pasted.length === 0) return false
    void attach(pasted).then((links) => putLinks(key, value, links))
    return true
  }

  // --- Suggestions ---
  const suggestNames = (current: string | null) => (text: string): Suggestion[] => {
    const typed = text.trim()
    const known = new Map([...uses.values()].map((u) => [u.name.toLowerCase(), u]))
    for (const [name, kind] of COMMON) if (!known.has(name)) known.set(name, { name, kind, count: 0, values: [], links: null })
    const found = [...known.values()]
      .filter((u) => !has(u.name) || u.name === current)
      .flatMap((use) => {
        const match = matchFile(fold(typed), use.name, '')
        return match ? [{ use, tier: match.tier }] : []
      })
      .sort((a, b) => a.tier - b.tier || b.use.count - a.use.count || a.use.name.localeCompare(b.use.name))
      .slice(0, 60)
      .map(({ use }): Suggestion => ({
        value: use.name,
        label: use.name,
        icon: <KindIcon name={use.name} kind={use.kind} />,
        detail: use.count > 0 ? String(use.count) : undefined
      }))
    if (typed && !known.has(typed.toLowerCase()) && !has(typed)) {
      const create = { value: typed, label: `New property "${typed}"`, icon: <Plus aria-hidden="true" /> }
      // A loose match must not take the place of a new name
      if (found[0]?.value.toLowerCase().startsWith(typed.toLowerCase())) found.push(create)
      else found.unshift(create)
    }
    return found
  }

  const suggestValues = (key: string, taken: string[]) => (text: string, caret: number): Suggestion[] => {
    const use: PropertyUse | undefined = uses.get(key.toLowerCase())
    const fileRows = (query: string, make: (target: string) => Partial<Suggestion>): Suggestion[] =>
      rankFiles(query, use?.links === 'media', files).map(({ file }) => {
        const target = targetOf(file, files)
        return {
          value: `[[${target}]]`,
          label: isMarkdownPath(file.path) ? file.stem : file.name,
          under: file.folder ? `${file.folder}/` : undefined,
          icon: linkIcon(`[[${target}]]`),
          ...make(target)
        }
      })

    const link = text.slice(0, caret).match(OPEN_LINK)
    if (link) return fileRows(link[2], () => ({ from: caret - link[0].length }))

    const query = fold(text.trim())
    const used = (use?.values ?? [])
      .filter((v) => !taken.includes(v.value))
      .flatMap((v) => {
        const match = matchFile(query, linkLabel(v.value), '')
        return match ? [{ ...v, tier: match.tier }] : []
      })
      .sort((a, b) => a.tier - b.tier || b.count - a.count)
      .slice(0, 60)
      .map((v): Suggestion => ({
        value: v.value,
        label: linkLabel(v.value),
        icon: linkIcon(v.value),
        detail: String(v.count)
      }))
    // Where links are usual, other files that match come after what was used before
    if (query && use?.links) {
      const shown = new Set([...used.map((u) => u.value), ...taken])
      used.push(...fileRows(text, () => ({})).filter((r) => !shown.has(r.value)).slice(0, 20))
    }
    return used
  }

  const setValue = (key: string, before: unknown, value: unknown): void => {
    if (JSON.stringify(before ?? null) !== JSON.stringify(value ?? null)) onEdit({ type: 'set', key, value })
  }

  const nameProperty = (current: string | null, typed: string, by: 'enter' | 'blur' | 'pick'): void => {
    const name = typed.trim().replace(/\s+/g, ' ')
    const links = pending.current
    pending.current = []
    setEditing(null)
    if (!name || name === current) return
    if (has(name) && name.toLowerCase() !== current?.toLowerCase()) {
      const existing = entries.find(([k]) => k.toLowerCase() === name.toLowerCase())!
      if (current === null && links.length > 0) putLinks(existing[0], existing[1], links)
      else if (current === null) setEditing({ key: existing[0], part: 'value' })
      else notify(`This note already has a property named "${existing[0]}".`, 'error')
      return
    }
    if (current !== null) {
      onEdit({ type: 'rename', key: current, to: name })
      return
    }
    const kind = kindFor(name, null)
    if (links.length > 0) {
      putLinks(name, null, links)
      return
    }
    onEdit({ type: 'set', key: name, value: kind === 'list' ? [] : kind === 'checkbox' ? false : null })
    if (by !== 'blur') setEditing({ key: name, part: 'value' })
  }

  if (isBroken) {
    return (
      <div className="np-empty">
        <p>The properties of this note are not written in a valid way, so they cannot be edited here.</p>
        <button type="button" className="np-add" onClick={onShowSource}>
          Fix them in Source
        </button>
      </div>
    )
  }

  return (
    <div
      className="np"
      onDragEnter={onDragOver}
      onDragOver={onDragOver}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropAt(null)
      }}
      onDrop={(e) => void onDrop(e)}
      onKeyDown={(e) => {
        const isField = e.target instanceof HTMLInputElement && !['checkbox'].includes(e.target.type)
        if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && !isField) {
          e.preventDefault()
          onUndo()
        }
      }}
    >
      {entries.length === 0 && editing?.key !== NEW && <p className="np-none">This note has no properties yet.</p>}

      {entries.map(([key, value]) => {
        const kind = kindFor(key, value)
        const isEditing = editing?.key === key && editing.part === 'value'
        return (
          <div key={key} className="np-row" data-property={key} data-drop={dropAt === key || undefined}>
            <label className="np-kind" title={kind === 'other' ? 'Can only be edited in Source' : 'Change the type'}>
              <KindIcon name={key} kind={kind} />
              {kind !== 'other' && (
                <select
                  value={kind}
                  aria-label={`Type of ${key}`}
                  disabled={/^(tags|aliases|cssclasses)$/i.test(key)}
                  onChange={(e) => {
                    const next = e.target.value as PropertyKind
                    chosenKinds.set(key, next)
                    setValue(key, value, convert(key, value, next))
                    redraw((n) => n + 1)
                  }}
                >
                  {KINDS.map((k) => (
                    <option key={k.kind} value={k.kind}>
                      {k.label}
                    </option>
                  ))}
                </select>
              )}
            </label>

            <div className="np-name">
              {editing?.key === key && editing.part === 'name' ? (
                <SuggestField
                  initial={key}
                  label={`Name of ${key}`}
                  suggest={suggestNames(key)}
                  onCommit={(text, by) => nameProperty(key, text, by)}
                  onCancel={() => setEditing(null)}
                />
              ) : (
                <button type="button" title="Rename" onClick={() => setEditing({ key, part: 'name' })}>
                  {key}
                </button>
              )}
            </div>

            <div className="np-value">
              {kind === 'checkbox' ? (
                <input
                  type="checkbox"
                  aria-label={key}
                  checked={value === true}
                  onChange={(e) => setValue(key, value, e.target.checked)}
                />
              ) : kind === 'number' || kind === 'date' || kind === 'datetime' ? (
                <PlainField
                  key={toText(value)}
                  kind={kind}
                  label={key}
                  value={toText(value)}
                  isFocused={isEditing}
                  onCommit={(text) => {
                    setEditing(null)
                    setValue(key, value, convert(key, text, kind))
                  }}
                />
              ) : kind === 'other' ? (
                <button type="button" className="np-text" title="Edit in Source" onClick={onShowSource}>
                  {toText(value)}
                </button>
              ) : kind === 'list' ? (
                <ListValue
                  name={key}
                  items={toList(key, value)}
                  isEditing={isEditing}
                  notePath={notePath}
                  suggest={suggestValues(key, toList(key, value))}
                  onOpen={() => setEditing({ key, part: 'value' })}
                  onClose={() => setEditing((now) => (now?.key === key ? null : now))}
                  onChange={(items) => setValue(key, value, items)}
                  onPasteFiles={onPasteFiles(key, value)}
                />
              ) : isEditing ? (
                <SuggestField
                  initial={toText(value)}
                  placeholder="No value"
                  label={key}
                  hint="Type [[ to link a file"
                  suggest={suggestValues(key, [])}
                  onCommit={(text) => {
                    setEditing((now) => (now?.key === key ? null : now))
                    if (text.trim() !== toText(value).trim()) setValue(key, value, text.trim() || null)
                  }}
                  onCancel={() => setEditing(null)}
                  onPasteFiles={onPasteFiles(key, value)}
                />
              ) : (
                <div
                  role="button"
                  tabIndex={0}
                  className="np-text"
                  aria-label={`Edit ${key}`}
                  onClick={() => setEditing({ key, part: 'value' })}
                  onKeyDown={(e) => {
                    if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return
                    e.preventDefault()
                    setEditing({ key, part: 'value' })
                  }}
                >
                  {toText(value) ? <LinkedText text={toText(value)} notePath={notePath} /> : <span className="np-blank">No value</span>}
                </div>
              )}
            </div>

            <button
              type="button"
              className="np-remove"
              title={`Remove ${key} (Ctrl+Z here brings it back)`}
              aria-label={`Remove ${key}`}
              onClick={(e) => {
                // Stays in the panel, so that Ctrl+Z works right away
                e.currentTarget.closest<HTMLElement>('.np')?.querySelector<HTMLElement>('.np-add')?.focus()
                onEdit({ type: 'remove', key })
              }}
            >
              <X aria-hidden="true" />
            </button>
          </div>
        )
      })}

      {editing?.key === NEW && (
        <div className="np-row">
          <span className="np-kind">
            <AlignLeft aria-hidden="true" />
          </span>
          <div className="np-name np-name-new">
            <SuggestField
              placeholder={pending.current.length > 0 ? `Property for ${linkLabel(pending.current[0])}` : 'Property name'}
              label="Name of the new property"
              pickFirst
              suggest={suggestNames(null)}
              onCommit={(text, by) => nameProperty(null, text, by)}
              onCancel={() => {
                pending.current = []
                setEditing(null)
              }}
            />
          </div>
        </div>
      )}

      <button
        type="button"
        className="np-add"
        data-drop={dropAt === NEW || undefined}
        onClick={() => setEditing({ key: NEW, part: 'name' })}
      >
        <Plus aria-hidden="true" />
        {dropAt === NEW ? 'Drop for a new property' : 'Add property'}
      </button>
    </div>
  )
}

function linkLabel(value: string): string {
  const inner = value.trim().match(/^!?\[\[([^\n]+)\]\]$/)?.[1]
  if (!inner) return value
  const [target, alias] = inner.split('|')
  return alias?.trim() || (target.split('/').pop() ?? target).trim()
}

function linkIcon(value: string): JSX.Element {
  if (!isLink(value)) return /^https?:/i.test(value) ? <Link2 aria-hidden="true" /> : <AlignLeft aria-hidden="true" />
  const kind = getEmbedKind(value.replace(/^!?\[\[|\]\]$/g, '').split('|')[0])
  return kind === 'image' ? <ImageIcon aria-hidden="true" /> : kind === 'note' ? <FileText aria-hidden="true" /> : <Link2 aria-hidden="true" />
}

/** Text whose links can be clicked. A click beside them edits. */
function LinkedText({ text, notePath }: { text: string; notePath: string }): JSX.Element {
  const parts: Array<string | JSX.Element> = []
  let at = 0
  for (const m of text.matchAll(LINK_IN_TEXT)) {
    parts.push(text.slice(at, m.index))
    at = m.index! + m[0].length
    parts.push(
      <a
        key={m.index}
        href="#"
        title={m[1] ?? m[2]}
        draggable={false}
        onClick={(e) => {
          e.preventDefault()
          e.stopPropagation()
          if (m[2]) openLink(m[2])
          else void useAppStore.getState().openOrCreateNoteByLink(m[1], notePath)
        }}
      >
        {m[2] ?? linkLabel(`[[${m[1]}]]`)}
      </a>
    )
  }
  parts.push(text.slice(at))
  return <>{parts}</>
}

function ListValue({
  name,
  items,
  isEditing,
  notePath,
  suggest,
  onOpen,
  onClose,
  onChange,
  onPasteFiles
}: {
  name: string
  items: string[]
  isEditing: boolean
  notePath: string
  suggest: (text: string, caret: number) => Suggestion[]
  onOpen: () => void
  onClose: () => void
  onChange: (items: string[]) => void
  onPasteFiles: (data: DataTransfer) => boolean
}): JSX.Element {
  const isTags = /^tags$/i.test(name)
  // A fresh field after each value, for the next one
  const [round, setRound] = useState(0)
  return (
    <div className="np-list" onClick={(e) => e.target === e.currentTarget && onOpen()}>
      {items.map((item, i) => (
        <span key={`${i}-${item}`} className="np-chip">
          <span>
            <LinkedText text={isTags ? item.replace(/^#/, '') : item} notePath={notePath} />
          </span>
          <button type="button" aria-label={`Remove ${linkLabel(item)}`} onClick={() => onChange(items.filter((_, j) => j !== i))}>
            <X aria-hidden="true" />
          </button>
        </span>
      ))}
      {isEditing ? (
        <SuggestField
          key={round}
          placeholder={items.length === 0 ? 'No value' : ''}
          label={`Add to ${name}`}
          hint={isTags ? undefined : 'Type [[ to link a file'}
          suggest={suggest}
          onCommit={(text, by) => {
            const value = isTags ? text.trim().replace(/^#/, '').replace(/\s+/g, '-') : text.trim()
            if (value && !items.includes(value)) onChange([...items, value])
            if (by === 'blur' || !value) onClose()
            else setRound(round + 1)
          }}
          onCancel={onClose}
          onBackspace={() => {
            if (items.length > 0) onChange(items.slice(0, -1))
            setRound(round + 1)
          }}
          onPasteFiles={onPasteFiles}
        />
      ) : (
        <button type="button" className="np-more" aria-label={`Add to ${name}`} title="Add a value" onClick={onOpen}>
          {items.length === 0 ? <span className="np-blank">No value</span> : <Plus aria-hidden="true" />}
        </button>
      )}
    </div>
  )
}

function PlainField({
  kind,
  label,
  value,
  isFocused,
  onCommit
}: {
  kind: 'number' | 'date' | 'datetime'
  label: string
  value: string
  isFocused: boolean
  onCommit: (text: string) => void
}): JSX.Element {
  const shown = kind === 'datetime' ? value.replace(' ', 'T') : value
  const [text, setText] = useState(shown)
  return (
    <input
      type={kind === 'datetime' ? 'datetime-local' : kind}
      step={kind === 'number' ? 'any' : undefined}
      aria-label={label}
      autoFocus={isFocused}
      value={text}
      placeholder="No value"
      className="np-plain"
      onChange={(e) => setText(e.target.value)}
      onBlur={(e) => {
        if (document.activeElement !== e.target && text !== shown) onCommit(text)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur()
        if (e.key === 'Escape') setText(shown)
      }}
    />
  )
}
