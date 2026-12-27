import { openLink } from '@/modules/browser/browserStore'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, Filter, LayoutGrid, ListChecks, Play, Plus, Scaling, Table2, Trash2, X } from 'lucide-react'
import type { VaultFile } from '@shared/types'
import { formatFileSize, isMarkdownPath, isSamePath, LINK_TARGET } from '@shared/utils'
import { useAppStore } from '@/store/useAppStore'
import { registerFlusher } from '@/utils/flushRegistry'
import { getEmbedKind, parseBannerSource } from '@/modules/editor/embedUtils'
import { toFileUrl } from '@/modules/editor/fileUrl'
import { resolveMediaUrl } from '@/modules/editor/hydrateMarkdown'
import { useLibrary } from '@/modules/music/library'
import { entriesOf, playEntry } from '@/modules/music/playerStore'
import { PlayButton } from '@/modules/music/PlayButton'
import { getProperty, isEmptyValue } from './baseExpression'
import {
  expressionToRow,
  FILE_PROPERTIES,
  FILTER_OPS,
  filterErrors,
  fromGroup,
  normalizeId,
  parseBase,
  propertyLabel,
  queryBase,
  rowToExpression,
  serializeBase,
  toGroup,
  type BaseFile,
  type BaseViewDef,
  type Conjunction,
  type FilterNode
} from './baseModel'

const PAGE = 200
const inputClass =
  'px-2 py-1 rounded bg-bg-input border border-border-default text-xs text-fg-primary focus:border-accent focus:outline-none min-w-0'

export function BaseView({ filePath }: { filePath: string }): JSX.Element {
  const indexRevision = useAppStore((s) => s.indexRevision)
  const notify = useAppStore((s) => s.notify)
  const [base, setBase] = useState<BaseFile | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [files, setFiles] = useState<VaultFile[]>([])
  const [viewIndex, setViewIndex] = useState(0)
  const [panel, setPanel] = useState<'filter' | 'cards' | 'properties' | null>(null)
  const [shown, setShown] = useState(PAGE)

  const diskRef = useRef('')
  const pendingRef = useRef<string | null>(null)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const save = useCallback(async () => {
    const text = pendingRef.current
    if (text === null) return
    pendingRef.current = null
    diskRef.current = text
    const res = await window.reves.fs.writeFileText(filePath, text, true)
    if (!res.ok) notify(res.error ?? 'Could not save this base.', 'error')
  }, [filePath, notify])

  useEffect(() => {
    let cancelled = false
    const load = async (): Promise<void> => {
      const res = await window.reves.fs.readFileText(filePath)
      if (cancelled) return
      if (!res.ok) {
        setError(res.error ?? 'Could not read this base.')
        return
      }
      const text = res.data ?? ''
      if (pendingRef.current !== null || (diskRef.current && text === diskRef.current)) return
      diskRef.current = text
      try {
        setBase(parseBase(text))
        setError(null)
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      }
    }
    load()
    const unsubscribe = window.reves.fs.onChange((e) => {
      if (e.event !== 'unlink' && isSamePath(e.path, filePath)) load()
    })
    const unregister = registerFlusher(save)
    return () => {
      cancelled = true
      unsubscribe()
      unregister()
      if (timerRef.current) clearTimeout(timerRef.current)
      save()
    }
  }, [filePath, save])

  useEffect(() => {
    window.reves.index.listFiles().then((res) => {
      if (res.ok && res.data) setFiles(res.data)
    })
  }, [indexRevision])

  const change = (next: BaseFile): void => {
    setBase(next)
    pendingRef.current = serializeBase(next)
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(save, 500)
  }

  const index = base ? Math.min(viewIndex, base.views.length - 1) : 0
  const view = base?.views[index]
  const rows = useMemo(() => (base && view ? queryBase(base, view, files) : []), [base, view, files])

  // Rows whose notes hold audio can be played, in the order shown here
  const songs = useLibrary((s) => s.songs)
  useEffect(() => {
    void useLibrary.getState().ensure()
  }, [])
  const entries = useMemo(() => entriesOf(rows.map((r) => r.path), songs), [rows, songs])
  const listName = `${filePath.replace(/^.*[\\/]|\.base$/gi, '')}${base && base.views.length > 1 && view ? `: ${view.name}` : ''}`
  const playButton = (file: VaultFile, className: string): JSX.Element | null => {
    const entry = entries.find((e) => e.song.path === file.path)
    return entry ? (
      <PlayButton entry={entry} className={className} onPlay={() => playEntry(entries, entry, listName)} />
    ) : null
  }

  const allProperties = useMemo(() => {
    const keys = new Set<string>()
    for (const f of files) for (const k of Object.keys(f.properties)) keys.add(`note.${k}`)
    return [
      ...Object.keys(FILE_PROPERTIES),
      ...Object.keys(base?.formulas ?? {}).map((k) => `formula.${k}`),
      ...Array.from(keys).sort((a, b) => a.localeCompare(b))
    ]
  }, [files, base?.formulas])

  if (error) {
    return (
      <div className="h-full flex flex-col items-center justify-center p-6 text-center">
        <p className="text-sm font-medium text-fg-primary">This base could not be opened</p>
        <p className="mt-1 max-w-md text-xs text-fg-muted whitespace-pre-wrap">{error}</p>
      </div>
    )
  }
  if (!base || !view) {
    return (
      <div className="h-full flex items-center justify-center text-xs text-fg-muted">
        Loading base...
      </div>
    )
  }

  const updateView = (patch: Partial<BaseViewDef>): void => {
    const next = { ...view, ...patch }
    for (const k of Object.keys(next)) if (next[k] === undefined) delete next[k]
    change({ ...base, views: base.views.map((v, i) => (i === index ? next : v)) })
  }
  const order = view.order?.length ? view.order : ['file.name']
  const filterCount = toGroup(base.filters).items.length + toGroup(view.filters).items.length
  const problems = [...filterErrors(base.filters), ...filterErrors(view.filters)]
  const isCards = view.type === 'cards'
  const visibleRows = rows.slice(0, shown)

  const toggleSort = (id: string): void => {
    const current = view.sort?.[0]
    const same = current && normalizeId(current.property) === normalizeId(id)
    const desc = same && String(current.direction).toUpperCase() !== 'DESC'
    updateView({ sort: [{ property: id, direction: desc ? 'DESC' : 'ASC' }] })
  }

  return (
    <div className="h-full flex flex-col overflow-hidden bg-bg-surface">
      <div className="shrink-0 flex items-center gap-1 px-3 py-1.5 border-b border-border-subtle overflow-x-auto">
        {base.views.map((v, i) => (
          <button
            key={i}
            type="button"
            onClick={() => {
              setViewIndex(i)
              setShown(PAGE)
            }}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-xs shrink-0 ${
              i === index
                ? 'bg-bg-active text-fg-primary font-medium'
                : 'text-fg-muted hover:text-fg-primary hover:bg-bg-hover'
            }`}
          >
            {v.type === 'cards' ? (
              <LayoutGrid className="w-3.5 h-3.5" />
            ) : (
              <Table2 className="w-3.5 h-3.5" />
            )}
            {v.name}
          </button>
        ))}
        <button
          type="button"
          title="Add View"
          onClick={() => {
            change({
              ...base,
              views: [...base.views, { type: 'table', name: `View ${base.views.length + 1}` }]
            })
            setViewIndex(base.views.length)
            setPanel('properties')
          }}
          className="w-6 h-6 rounded flex items-center justify-center shrink-0 text-fg-muted hover:text-fg-primary hover:bg-bg-hover"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>

        <span className="ml-auto pl-3 text-2xs text-fg-subtle shrink-0">
          {rows.length} {rows.length === 1 ? 'result' : 'results'}
        </span>
        {entries.length > 0 && (
          <PanelButton
            label="Play all"
            icon={<Play className="w-3.5 h-3.5" />}
            onClick={() => playEntry(entries, entries[0], listName)}
          />
        )}
        <PanelButton
          label={filterCount ? `Filter (${filterCount})` : 'Filter'}
          icon={<Filter className="w-3.5 h-3.5" />}
          open={panel === 'filter'}
          onClick={() => setPanel(panel === 'filter' ? null : 'filter')}
        />
        {isCards && (
          <PanelButton
            label="Card Size"
            icon={<Scaling className="w-3.5 h-3.5" />}
            open={panel === 'cards'}
            onClick={() => setPanel(panel === 'cards' ? null : 'cards')}
          />
        )}
        <PanelButton
          label="View & Properties"
          icon={<ListChecks className="w-3.5 h-3.5" />}
          open={panel === 'properties'}
          onClick={() => setPanel(panel === 'properties' ? null : 'properties')}
        />
      </div>

      {problems.length > 0 && (
        <div role="alert" className="shrink-0 px-4 py-2 text-2xs bg-status-dangerSoft text-status-danger">
          A filter could not be read, so it matches nothing. {problems[0]}
        </div>
      )}

      <div className="flex-1 min-h-0 flex">
        <div className="flex-1 min-w-0 overflow-auto">
          {rows.length === 0 ? (
            <p className="p-10 text-center text-xs text-fg-muted">No files match these filters.</p>
          ) : isCards ? (
            <div
              className="grid justify-center gap-3 p-4"
              style={{
                gridTemplateColumns: `repeat(auto-fill, min(100%, ${cardSizeOf(view)}px))`
              }}
            >
              {visibleRows.map((file) => (
                <Card key={file.path} file={file} view={view} base={base} order={order} play={playButton(file, 'mu-play-card')} />
              ))}
            </div>
          ) : (
            <table className="w-max min-w-full text-xs border-collapse">
              <thead>
                <tr>
                  {order.map((id) => {
                    const rule = view.sort?.find((s) => normalizeId(s.property) === normalizeId(id))
                    return (
                      <th
                        key={id}
                        className="sticky top-0 z-10 bg-bg-elevated border-b border-r border-border-subtle p-0 text-left font-medium"
                      >
                        <button
                          type="button"
                          title="Sort by this property"
                          onClick={() => toggleSort(id)}
                          className="w-full flex items-center gap-1 px-3 py-1.5 text-fg-secondary hover:text-fg-primary"
                        >
                          {propertyLabel(id, base)}
                          {rule &&
                            (String(rule.direction).toUpperCase() === 'DESC' ? (
                              <ArrowDown className="w-3 h-3 text-accent" />
                            ) : (
                              <ArrowUp className="w-3 h-3 text-accent" />
                            ))}
                        </button>
                      </th>
                    )
                  })}
                </tr>
              </thead>
              <tbody>
                {visibleRows.map((file) => (
                  <tr key={file.path} className="hover:bg-bg-hover">
                    {order.map((id, column) => (
                      <td
                        key={id}
                        className="border-b border-r border-border-subtle px-3 py-1.5 max-w-[360px] align-top text-fg-primary"
                      >
                        {column === 0 ? (
                          <div className="flex items-center gap-2">
                            {playButton(file, 'mu-play-row')}
                            <PropertyValue id={id} file={file} base={base} />
                          </div>
                        ) : (
                          <PropertyValue id={id} file={file} base={base} />
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {rows.length > shown && (
            <div className="p-4 text-center">
              <button
                type="button"
                onClick={() => setShown((n) => n + PAGE)}
                className="px-3 py-1.5 rounded border border-border-default text-xs text-fg-secondary hover:text-fg-primary hover:bg-bg-hover"
              >
                Show {Math.min(PAGE, rows.length - shown)} more
              </button>
            </div>
          )}
        </div>

        {panel && (panel !== 'cards' || isCards) && (
          <aside className="w-[340px] shrink-0 overflow-y-auto border-l border-border-subtle bg-bg-rail/40 p-3.5 space-y-5">
            {panel === 'cards' ? (
              <CardLook view={view} base={base} properties={allProperties} onChange={updateView} />
            ) : panel === 'filter' ? (
              <>
                <FilterEditor
                  title="This view"
                  value={view.filters}
                  properties={allProperties}
                  base={base}
                  onChange={(filters) => updateView({ filters })}
                />
                <FilterEditor
                  title="All views"
                  value={base.filters}
                  properties={allProperties}
                  base={base}
                  onChange={(filters) => {
                    const next = { ...base, filters }
                    if (!filters) delete next.filters
                    change(next)
                  }}
                />
              </>
            ) : (
              <ViewSettings
                key={index}
                view={view}
                base={base}
                rows={rows}
                order={order}
                properties={allProperties}
                onChange={updateView}
                onDelete={
                  base.views.length > 1
                    ? () => {
                        change({ ...base, views: base.views.filter((_, i) => i !== index) })
                        setViewIndex(Math.max(0, index - 1))
                      }
                    : undefined
                }
              />
            )}
          </aside>
        )}
      </div>
    </div>
  )
}

function PanelButton({
  label,
  icon,
  open,
  onClick
}: {
  label: string
  icon: JSX.Element
  open?: boolean
  onClick: () => void
}): JSX.Element {
  return (
    <button
      type="button"
      aria-expanded={open}
      onClick={onClick}
      className={`flex items-center gap-1.5 px-2 py-1 rounded text-xs shrink-0 ${
        open
          ? 'bg-accent-soft text-accent'
          : 'text-fg-secondary hover:text-fg-primary hover:bg-bg-hover'
      }`}
    >
      {icon}
      {label}
    </button>
  )
}

function PropertyOptions({ properties, base }: { properties: string[]; base: BaseFile }): JSX.Element {
  const groups: [string, string][] = [
    ['File', 'file.'],
    ['Formulas', 'formula.'],
    ['Note properties', 'note.']
  ]
  return (
    <>
      {groups.map(([label, prefix]) => {
        const ids = properties.filter((p) => p.startsWith(prefix))
        return ids.length === 0 ? null : (
          <optgroup key={prefix} label={label}>
            {ids.map((id) => (
              <option key={id} value={id}>
                {propertyLabel(id, base)}
              </option>
            ))}
          </optgroup>
        )
      })}
    </>
  )
}

function FilterEditor({
  title,
  value,
  properties,
  base,
  onChange
}: {
  title: string
  value: FilterNode | undefined
  properties: string[]
  base: BaseFile
  onChange: (next: FilterNode | undefined) => void
}): JSX.Element {
  const { conj, items } = toGroup(value)
  const setItem = (i: number, next: FilterNode): void =>
    onChange(fromGroup(conj, items.map((x, j) => (j === i ? next : x))))

  return (
    <section aria-label={`Filters: ${title}`}>
      <div className="flex items-center justify-between mb-2">
        <h3 className="text-xs font-semibold text-fg-primary">{title}</h3>
        {items.length > 0 && (
          <select
            aria-label="How filters combine"
            value={conj}
            onChange={(e) => onChange(fromGroup(e.target.value as Conjunction, items))}
            className={inputClass}
          >
            <option value="and">All are true</option>
            <option value="or">Any are true</option>
            <option value="not">None are true</option>
          </select>
        )}
      </div>

      <div className="space-y-2">
        {items.map((item, i) => {
          const row = typeof item === 'string' ? expressionToRow(item) : null
          const op = FILTER_OPS.find((o) => o.id === row?.op)
          return (
            <div key={i} className="flex items-start gap-1.5">
              <div className="flex-1 min-w-0 grid grid-cols-2 gap-1.5">
                {typeof item !== 'string' ? (
                  <p className="col-span-2 px-2 py-1 rounded border border-border-subtle text-2xs text-fg-muted font-mono break-words">
                    Group: {JSON.stringify(item)}
                  </p>
                ) : row ? (
                  <>
                    <select
                      aria-label="Property"
                      value={row.property}
                      onChange={(e) => {
                        const property = e.target.value
                        const keep = !op?.only || op.only === property
                        setItem(i, rowToExpression({ ...row, property, op: keep ? row.op : '==' }))
                      }}
                      className={inputClass}
                    >
                      {!properties.includes(row.property) && (
                        <option value={row.property}>{propertyLabel(row.property, base)}</option>
                      )}
                      <PropertyOptions properties={properties} base={base} />
                    </select>
                    <select
                      aria-label="Condition"
                      value={row.op}
                      onChange={(e) => setItem(i, rowToExpression({ ...row, op: e.target.value }))}
                      className={inputClass}
                    >
                      {FILTER_OPS.filter((o) => !o.only || o.only === row.property).map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.id === 'isEmpty' && /^(file|note)\.tags$/.test(row.property)
                            ? 'has no tags'
                            : o.label}
                        </option>
                      ))}
                    </select>
                    {!op?.noValue && (
                      <input
                        aria-label="Value"
                        value={row.value}
                        placeholder="Value"
                        onChange={(e) => setItem(i, rowToExpression({ ...row, value: e.target.value }))}
                        className={`${inputClass} col-span-2`}
                      />
                    )}
                  </>
                ) : (
                  <input
                    aria-label="Filter expression"
                    value={item}
                    spellCheck={false}
                    onChange={(e) => setItem(i, e.target.value)}
                    className={`${inputClass} col-span-2 font-mono`}
                  />
                )}
              </div>
              <button
                type="button"
                title="Remove Filter"
                onClick={() => onChange(fromGroup(conj, items.filter((_, j) => j !== i)))}
                className="p-1.5 rounded text-fg-muted hover:text-status-danger hover:bg-status-dangerSoft"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          )
        })}
      </div>

      <button
        type="button"
        onClick={() =>
          onChange(
            fromGroup(conj, [
              ...items,
              rowToExpression({ property: 'file.name', op: 'contains', value: '' })
            ])
          )
        }
        className="mt-2 flex items-center gap-1 text-xs text-accent hover:underline"
      >
        <Plus className="w-3 h-3" />
        Add filter
      </button>
    </section>
  )
}

function ViewSettings({
  view,
  base,
  rows,
  order,
  properties,
  onChange,
  onDelete
}: {
  view: BaseViewDef
  base: BaseFile
  rows: VaultFile[]
  order: string[]
  properties: string[]
  onChange: (patch: Partial<BaseViewDef>) => void
  onDelete?: () => void
}): JSX.Element {
  const [query, setQuery] = useState('')
  const enabled = order.map(normalizeId)
  const sort = view.sort?.[0]

  // Offer the properties these results actually have before the rest of the vault's
  const listed = useMemo(() => {
    const inRows = new Set(rows.flatMap((r) => Object.keys(r.properties).map((k) => `note.${k}`)))
    const rest = properties.filter((p) => !enabled.includes(p))
    return [
      ...order,
      ...rest.filter((p) => !p.startsWith('note.') || inRows.has(p)),
      ...(query ? rest.filter((p) => p.startsWith('note.') && !inRows.has(p)) : [])
    ].filter((p) => propertyLabel(p, base).toLowerCase().includes(query.trim().toLowerCase()))
  }, [rows, properties, order.join('\n'), query, base])

  const move = (i: number, by: number): void => {
    const next = [...order]
    next.splice(i + by, 0, ...next.splice(i, 1))
    onChange({ order: next })
  }

  return (
    <>
      <section className="grid grid-cols-[84px_1fr] items-center gap-2 text-xs text-fg-secondary">
        <label htmlFor="base-view-name">Name</label>
        <input
          id="base-view-name"
          value={view.name}
          onChange={(e) => onChange({ name: e.target.value })}
          className={inputClass}
        />
        <label htmlFor="base-view-type">Layout</label>
        <select
          id="base-view-type"
          value={view.type === 'cards' ? 'cards' : 'table'}
          onChange={(e) => onChange({ type: e.target.value })}
          className={inputClass}
        >
          <option value="table">Table</option>
          <option value="cards">Cards</option>
        </select>
        <label htmlFor="base-view-sort">Sort by</label>
        <div className="flex gap-1.5">
          <select
            id="base-view-sort"
            value={sort ? normalizeId(sort.property) : 'file.name'}
            onChange={(e) =>
              onChange({ sort: [{ property: e.target.value, direction: sort?.direction ?? 'ASC' }] })
            }
            className={`${inputClass} flex-1`}
          >
            <PropertyOptions properties={properties} base={base} />
          </select>
          <button
            type="button"
            title="Reverse Order"
            onClick={() =>
              onChange({
                sort: [
                  {
                    property: sort?.property ?? 'file.name',
                    direction: sort?.direction === 'DESC' ? 'ASC' : 'DESC'
                  }
                ]
              })
            }
            className="px-1.5 rounded border border-border-default text-fg-secondary hover:text-fg-primary"
          >
            {sort?.direction === 'DESC' ? (
              <ArrowDown className="w-3.5 h-3.5" />
            ) : (
              <ArrowUp className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
      </section>

      {view.type === 'cards' && <CardLook view={view} base={base} properties={properties} onChange={onChange} />}

      <section>
        <h3 className="text-xs font-semibold text-fg-primary mb-2">Properties</h3>
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Find a property..."
          aria-label="Find a property"
          className={`${inputClass} w-full mb-1.5`}
        />
        <ul>
          {listed.map((id) => {
            const at = enabled.indexOf(normalizeId(id))
            return (
              <li key={id} className="group flex items-center rounded hover:bg-bg-hover pr-1">
                <label className="flex-1 min-w-0 flex items-center gap-2 px-1.5 py-1 text-xs text-fg-primary cursor-pointer">
                  <input
                    type="checkbox"
                    checked={at >= 0}
                    disabled={at >= 0 && order.length === 1}
                    onChange={() =>
                      onChange({ order: at >= 0 ? order.filter((_, i) => i !== at) : [...order, id] })
                    }
                    className="accent-[var(--accent)]"
                  />
                  <span className="truncate">{propertyLabel(id, base)}</span>
                </label>
                {at > 0 && (
                  <button
                    type="button"
                    title="Move Earlier"
                    onClick={() => move(at, -1)}
                    className="p-0.5 text-fg-subtle hover:text-fg-primary opacity-0 group-hover:opacity-100 focus:opacity-100"
                  >
                    <ArrowUp className="w-3 h-3" />
                  </button>
                )}
                {at >= 0 && at < order.length - 1 && (
                  <button
                    type="button"
                    title="Move Later"
                    onClick={() => move(at, 1)}
                    className="p-0.5 text-fg-subtle hover:text-fg-primary opacity-0 group-hover:opacity-100 focus:opacity-100"
                  >
                    <ArrowDown className="w-3 h-3" />
                  </button>
                )}
              </li>
            )
          })}
        </ul>
      </section>

      {onDelete && (
        <button
          type="button"
          onClick={onDelete}
          className="flex items-center gap-1.5 text-xs text-status-danger hover:underline"
        >
          <Trash2 className="w-3 h-3" />
          Delete this view
        </button>
      )}
    </>
  )
}

const DEFAULT_SIZE = 200
const DEFAULT_RATIO = 0.6
const cardSizeOf = (view: BaseViewDef): number => Number(view.cardSize) || DEFAULT_SIZE
/** Height divided by width, as .base files store it */
const ratioOf = (view: BaseViewDef): number => {
  const ratio = Number(view.imageAspectRatio)
  return ratio > 0 ? ratio : DEFAULT_RATIO
}

const SHAPES = [
  { label: '16:9', name: 'Wide', ratio: 0.56 },
  { label: '3:2', name: 'Landscape', ratio: 0.67 },
  { label: '1:1', name: 'Square', ratio: 1 },
  { label: '2:3', name: 'Portrait', ratio: 1.5 },
  { label: '9:16', name: 'Tall', ratio: 1.78 }
]

/** How large the cards are, and the shape of their pictures */
function CardLook({
  view,
  base,
  properties,
  onChange
}: {
  view: BaseViewDef
  base: BaseFile
  properties: string[]
  onChange: (patch: Partial<BaseViewDef>) => void
}): JSX.Element {
  const size = cardSizeOf(view)
  const ratio = ratioOf(view)
  const choice = (on: boolean): string =>
    `flex flex-col items-center justify-end gap-1.5 rounded border py-1.5 text-2xs ${
      on
        ? 'border-accent bg-accent-soft text-accent'
        : 'border-border-default text-fg-secondary hover:text-fg-primary hover:bg-bg-hover'
    }`
  return (
    <section className="space-y-3.5 text-xs text-fg-secondary">
      <div>
        <label className="flex justify-between mb-1">
          <span>Card size</span>
          <output className="tabular-nums text-fg-muted">{size} px</output>
        </label>
        <input
          type="range"
          aria-label="Card size"
          min={100}
          max={800}
          step={10}
          value={size}
          onChange={(e) => onChange({ cardSize: Number(e.target.value) })}
          className="block w-full accent-[var(--accent)]"
        />
      </div>

      <div className="grid grid-cols-[84px_1fr] items-center gap-2">
        <label htmlFor="base-view-image">Image</label>
        <select
          id="base-view-image"
          value={view.image ? normalizeId(view.image) : ''}
          onChange={(e) => onChange({ image: e.target.value || undefined })}
          className={inputClass}
        >
          <option value="">None</option>
          <PropertyOptions properties={properties.filter((p) => !p.startsWith('file.'))} base={base} />
        </select>
      </div>

      <div>
        <div className="flex justify-between mb-1.5">
          <span>Image shape</span>
          <output className="tabular-nums text-fg-muted">
            {ratio <= 1 ? `${+(1 / ratio).toFixed(2)} : 1` : `1 : ${+ratio.toFixed(2)}`}
          </output>
        </div>
        <div className="grid grid-cols-5 gap-1.5">
          {SHAPES.map((s) => (
            <button
              key={s.label}
              type="button"
              title={s.name}
              aria-label={`${s.name}, ${s.label}`}
              aria-pressed={Math.abs(s.ratio - ratio) < 0.01}
              onClick={() => onChange({ imageAspectRatio: s.ratio })}
              className={choice(Math.abs(s.ratio - ratio) < 0.01)}
            >
              <span className="h-6 flex items-center">
                <i
                  className="block rounded-[2px] border-[1.5px] border-current"
                  style={s.ratio > 1 ? { height: 24, width: 24 / s.ratio } : { width: 24, height: 24 * s.ratio }}
                />
              </span>
              {s.label}
            </button>
          ))}
        </div>
        <input
          type="range"
          aria-label="Image height"
          title="Any shape in between"
          min={0.25}
          max={2.5}
          step={0.01}
          value={ratio}
          onChange={(e) => onChange({ imageAspectRatio: Number(e.target.value) })}
          className="mt-2 block w-full accent-[var(--accent)]"
        />
      </div>

      <div className="grid grid-cols-[84px_1fr] items-center gap-2">
        <label htmlFor="base-view-fit">Image fit</label>
        <select
          id="base-view-fit"
          value={view.imageFit === 'contain' ? 'contain' : 'cover'}
          onChange={(e) => onChange({ imageFit: e.target.value === 'contain' ? 'contain' : undefined })}
          className={inputClass}
        >
          <option value="cover">Fill the shape</option>
          <option value="contain">Show the whole image</option>
        </select>
      </div>

      {(view.cardSize !== undefined || view.imageAspectRatio !== undefined || view.imageFit !== undefined) && (
        <button
          type="button"
          onClick={() => onChange({ cardSize: undefined, imageAspectRatio: undefined, imageFit: undefined })}
          className="text-accent hover:underline"
        >
          Reset size and shape
        </button>
      )}
    </section>
  )
}

function Card({
  file,
  view,
  base,
  order,
  play
}: {
  file: VaultFile
  view: BaseViewDef
  base: BaseFile
  order: string[]
  play: JSX.Element | null
}): JSX.Element {
  const openFileTab = useAppStore((s) => s.openFileTab)
  const source = view.image
    ? parseBannerSource(getProperty(view.image, { file, formulas: base.formulas ?? {} }))
    : null
  const ownImage = getEmbedKind(file.name) === 'image' ? toFileUrl(file.path) : null
  const [url, setUrl] = useState<string | null>(ownImage)

  useEffect(() => {
    if (!source) {
      setUrl(ownImage)
      return
    }
    let cancelled = false
    resolveMediaUrl(source, file.path).then((u) => {
      if (!cancelled) setUrl(u)
    })
    return () => {
      cancelled = true
    }
  }, [source, ownImage, file.path])

  return (
    <div
      onClick={() => openFileTab(file.path, file.name)}
      className="group relative flex flex-col rounded-lg overflow-hidden border border-border-default bg-bg-elevated hover:border-accent cursor-pointer"
    >
      {play}
      {(view.image || ownImage) && (
        <div
          // The picture lies on top of its box, so a tall one cannot stretch it
          className="relative shrink-0 overflow-hidden bg-bg-input"
          style={{ aspectRatio: String(1 / ratioOf(view)) }}
        >
          {url && (
            <img
              src={url}
              alt=""
              loading="lazy"
              className={`absolute inset-0 w-full h-full ${view.imageFit === 'contain' ? 'object-contain' : 'object-cover'}`}
            />
          )}
        </div>
      )}
      <div className="p-2.5 space-y-1.5 text-xs text-fg-primary">
        {order.map((id, i) => {
          const value = getProperty(id, { file, formulas: base.formulas ?? {} })
          if (isEmptyValue(value)) return null
          return (
            <div key={id} className={i === 0 ? 'font-medium' : ''}>
              {i > 0 && (
                <div className="text-[10px] text-fg-subtle leading-tight">
                  {propertyLabel(id, base)}
                </div>
              )}
              <PropertyValue id={id} file={file} base={base} />
            </div>
          )
        })}
      </div>
    </div>
  )
}

function PropertyValue({
  id,
  file,
  base
}: {
  id: string
  file: VaultFile
  base: BaseFile
}): JSX.Element | null {
  const openFileTab = useAppStore((s) => s.openFileTab)
  const norm = normalizeId(id)
  if (norm === 'file.name') {
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation()
          openFileTab(file.path, file.name)
        }}
        className="text-left hover:text-accent break-words max-w-full"
      >
        {isMarkdownPath(file.name) ? file.stem : file.name}
      </button>
    )
  }
  const value = getProperty(id, { file, formulas: base.formulas ?? {} })
  if (norm === 'file.size') return <>{formatFileSize(Number(value))}</>
  const isTags = norm === 'file.tags' || norm === 'note.tags'
  return <Value value={value} isTags={isTags} notePath={file.path} />
}

const LINK_RE = new RegExp(String.raw`^!?\[\[(${LINK_TARGET}(?:#[^\]|]+)?)(?:\|([^\]]+))?\]\]$`)

function Value({
  value,
  isTags,
  notePath
}: {
  value: unknown
  isTags: boolean
  notePath: string
}): JSX.Element | null {
  if (isEmptyValue(value)) return null
  if (Array.isArray(value)) {
    return (
      <span className="flex flex-wrap gap-x-2 gap-y-1">
        {value.map((v, i) => (
          <Value key={i} value={v} isTags={isTags} notePath={notePath} />
        ))}
      </span>
    )
  }
  if (typeof value === 'boolean') return <>{value ? 'Yes' : 'No'}</>
  if (value instanceof Date) return <>{value.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</>
  if (typeof value === 'object') return <>{JSON.stringify(value)}</>

  const text = String(value)
  const act = (label: string, fn: () => void, className: string): JSX.Element => (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation()
        fn()
      }}
      className={`text-left break-words max-w-full ${className}`}
    >
      {label}
    </button>
  )
  const store = useAppStore.getState()
  if (isTags) {
    const tag = text.replace(/^#/, '')
    return act(`#${tag}`, () => store.openTag(tag), 'px-2 rounded-full bg-accent-soft text-accent text-2xs')
  }
  const link = text.match(LINK_RE)
  if (link) {
    return act(
      link[2] ?? link[1].split('/').pop()!,
      () => store.openOrCreateNoteByLink(link[1], notePath),
      'text-accent hover:underline'
    )
  }
  if (/^https?:\/\/\S+$/i.test(text)) {
    return act(text, () => openLink(text), 'text-accent hover:underline')
  }
  return <span className="break-words">{text}</span>
}
