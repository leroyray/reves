import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import GridLayout, { type Layout } from 'react-grid-layout'
import { GripVertical, Image as ImageIcon, LayoutGrid, Plus, Settings2, Trash2 } from 'lucide-react'
import 'react-grid-layout/css/styles.css'
import './home.css'
import { HOME_ID, newId, WIDGET_INFO, type DashboardPage, type DashboardWidget, type ImageButton, type WidgetType } from '@shared/dashboard'
import type { VaultStats } from '@shared/types'
import { NO_TAGS } from '@shared/utils'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import { GraphView } from '@/modules/GraphView'
import { useAppStore } from '@/store/useAppStore'
import { ImageLightbox } from '@/components/ImageLightbox'
import { useCyber } from '@/theme/cyber'
import { FilteredImage } from '@/theme/FilteredImage'
import { Koi } from '@/theme/Koi'
import { imageUrl, useDashboardStore, usePage } from './dashboardStore'
import { formatTime, greeting, useNow } from './time'
import { Check, Field, FolderSelect, IconButton, ImageField, Modal } from './ui'
import { VaultSearch } from './VaultSearch'
import { ButtonsWidget } from './widgets/ButtonsWidget'
import { HabitsWidget } from './widgets/HabitsWidget'
import { CalendarWidget, ClockWidget, DraftWidget, NotesWidget, PomodoroWidget, ShortcutsWidget, TextWidget, type NotesConfig } from './widgets/SmallWidgets'
import { WeatherSettings, WeatherWidget } from './widgets/WeatherWidget'

// The brain model is large, so it is only read when the widget is on a page
const BrainWidget = lazy(() => import('./widgets/BrainWidget'))
// So are the maps of the globe
const AtlasWidget = lazy(() => import('./widgets/AtlasWidget'))

const ROW = 32
const GAP = 12
const heightOf = (rows: number): number => rows * ROW + (rows - 1) * GAP
const HAS_SETTINGS = new Set<WidgetType>(['clock', 'weather', 'draft', 'notes', 'pomodoro', 'buttons', 'text'])

/** Misty hills, shown until the user picks a banner of their own */
function Scenery(): JSX.Element {
  const ridge = (base: number, height: number, step: number, seed: number): string => {
    let s = seed
    const rand = (): number => (s = (s * 16807) % 2147483647) / 2147483647
    let d = `M0 400 L0 ${base}`
    for (let x = 0; x <= 1600; x += step) {
      const y = base + Math.sin((x + seed) / 190) * 26
      d += ` L${x} ${y} L${x + step / 2} ${y - height * (0.45 + rand() * 0.55)}`
    }
    return `${d} L1600 400 Z`
  }
  return (
    <svg className="hm-scenery" viewBox="0 0 1600 400" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs><linearGradient id="hm-mist" x2="0" y2="1"><stop stopColor="#8c93bb" /><stop offset=".55" stopColor="#5d648f" /><stop offset="1" stopColor="#2b3054" /></linearGradient></defs>
      <rect width="1600" height="400" fill="url(#hm-mist)" />
      <path d={ridge(215, 34, 34, 31)} fill="#747ba6" />
      <path d={ridge(262, 58, 42, 97)} fill="#545b88" />
      <path d={ridge(312, 84, 54, 211)} fill="#383e68" />
      <path d={ridge(362, 116, 70, 503)} fill="#1f2342" />
    </svg>
  )
}

/** `backdrop` is the blurred page background, which only needs the plain colour filter */
function Picture({ image, position, onOpen, backdrop }: { image: string | null; position?: number; onOpen?: (url: string) => void; backdrop?: boolean }): JSX.Element {
  const root = useDashboardStore((s) => s.root)
  const url = imageUrl(root, image)
  const [failed, setFailed] = useState<string | null>(null)
  if (!url || failed === url) return <Scenery />
  if (backdrop) return <img src={url} alt="" onError={() => setFailed(url)} />
  return <FilteredImage src={url} position={position} alt="" title={onOpen && 'Click to enlarge'} onClick={() => onOpen?.(url)} onError={() => setFailed(url)} />
}

function Banner({ page }: { page: DashboardPage }): JSX.Element {
  const { banner } = page
  const clock24h = useAppStore((s) => s.config.settings.clock24h)
  const revision = useAppStore((s) => s.indexRevision)
  const now = useNow()
  const [stats, setStats] = useState<VaultStats | null>(null)
  useEffect(() => {
    if (banner.showStats) window.reves.index.stats().then((res) => setStats(res.data ?? null))
  }, [banner.showStats, revision])
  const [enlarged, setEnlarged] = useState<string | null>(null)
  const cyber = useCyber()
  const hello = greeting(now)
  return (
    <header className="hm-banner" style={{ height: banner.height }}>
      <div className="hm-banner-picture">
        {cyber && banner.koi ? <Koi /> : <Picture image={banner.image} position={banner.position} onOpen={setEnlarged} />}
      </div>
      {enlarged && <ImageLightbox image={{ src: enlarged, alt: 'Banner' }} onClose={() => setEnlarged(null)} />}
      <div className="hm-banner-text">
        <div><h1>&gt; {page.title}</h1>{page.subtitle && <p>// {page.subtitle}</p>}</div>
        {banner.showClock && (
          <div className="hm-banner-clock"><time>{formatTime(now, clock24h, { seconds: true })}</time>
            <p>{now.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric', year: 'numeric' })}</p></div>
        )}
        <div className="hm-banner-side">
          {banner.showGreeting && <><strong>{hello.name}</strong><p>{hello.line}</p></>}
          {banner.showStats && stats && (
            <ul><li><b>{stats.notes}</b> notes</li><li><b>{stats.openTasks}</b> open</li><li><b>{stats.doneTasks}</b> done</li></ul>
          )}
        </div>
      </div>
    </header>
  )
}

function WidgetBody({ widget, pageId, onSettings, adding, onAddOpened }: { widget: DashboardWidget; pageId: string; onSettings: () => void; adding: boolean; onAddOpened: () => void }): JSX.Element {
  const updateConfig = useDashboardStore((s) => s.updateConfig)
  const { config } = widget
  const change = (patch: object): void => updateConfig(pageId, widget.id, patch as Record<string, unknown>)
  switch (widget.type) {
    case 'search': return <VaultSearch />
    case 'clock': return <ClockWidget zones={(config.zones as string[]) ?? []} />
    case 'weather': return <WeatherWidget config={config} onSettings={onSettings} />
    case 'calendar': return <CalendarWidget />
    case 'buttons': return <ButtonsWidget buttons={(config.buttons as ImageButton[]) ?? []} onChange={(buttons) => change({ buttons })} adding={adding} onAddOpened={onAddOpened} />
    case 'habits': return <HabitsWidget />
    case 'brain': return <Suspense fallback={null}><BrainWidget /></Suspense>
    case 'atlas': return <Suspense fallback={null}><AtlasWidget /></Suspense>
    case 'draft': return <DraftWidget config={config} onChange={change} />
    case 'graph': return <GraphView compact />
    case 'notes': return <NotesWidget config={config as NotesConfig} />
    case 'text': return <TextWidget text={String(config.text ?? '')} onChange={(text) => change({ text })} />
    case 'shortcuts': return <ShortcutsWidget />
    case 'pomodoro': return <PomodoroWidget id={widget.id} pageId={pageId} config={config} />
  }
}

function WidgetSettings({ widget, pageId, onClose }: { widget: DashboardWidget; pageId: string; onClose: () => void }): JSX.Element {
  const updateWidget = useDashboardStore((s) => s.updateWidget)
  const updateConfig = useDashboardStore((s) => s.updateConfig)
  const clock24h = useAppStore((s) => s.config.settings.clock24h)
  const updateSettings = useAppStore((s) => s.updateSettings)
  const [tags, setTags] = useState<string[]>([])
  useEffect(() => {
    if (widget.type === 'notes') window.reves.index.listTags().then((r) => setTags((r.data ?? []).map((t) => t.tag)))
  }, [widget.type])
  const change = (patch: object): void => updateConfig(pageId, widget.id, patch as Record<string, unknown>)
  const c = widget.config
  const zones = (c.zones as string[]) ?? []
  const notes = c as NotesConfig
  return (
    <Modal title={`${WIDGET_INFO[widget.type].label} settings`} onClose={onClose}>
      <Field label="Heading">
        <input className="hm-input" value={widget.title ?? ''} placeholder={WIDGET_INFO[widget.type].label}
          onChange={(e) => updateWidget(pageId, widget.id, { title: e.target.value })} />
      </Field>
      {widget.type === 'weather' && <WeatherSettings config={c} onChange={change} />}
      {widget.type === 'clock' && (
        <>
          <Check label="Use a 24-hour clock" checked={clock24h} onChange={(v) => void updateSettings({ clock24h: v })} />
          <Field label="Add another time zone">
            <select className="hm-input" value="" onChange={(e) => e.target.value && change({ zones: [...new Set([...zones, e.target.value])] })}>
              <option value="">Choose…</option>
              {Intl.supportedValuesOf('timeZone').map((z) => <option key={z}>{z}</option>)}
            </select>
          </Field>
          {zones.map((z) => <button key={z} type="button" className="hm-option" onClick={() => change({ zones: zones.filter((x) => x !== z) })}>{z} <small>Remove</small></button>)}
        </>
      )}
      {widget.type === 'draft' && (
        <Field label="Create notes in"><FolderSelect label="Draft folder" value={String(c.folder ?? '')} emptyLabel="Default folder for new notes" onChange={(folder) => change({ folder })} /></Field>
      )}
      {widget.type === 'pomodoro' && (
        <Field label="Minutes"><input className="hm-input" type="number" min={1} max={180} value={Number(c.minutes ?? 25)}
          onChange={(e) => change({ minutes: Math.max(1, Math.min(180, Number(e.target.value) || 25)) })} /></Field>
      )}
      {widget.type === 'notes' && (
        <>
          <Field label="Show"><select className="hm-input" value={notes.source ?? 'recent'} onChange={(e) => change({ source: e.target.value })}>
            <option value="recent">Recently changed notes</option><option value="favorites">Favorites</option><option value="folder">Notes in a folder</option><option value="tag">Notes with a tag</option>
          </select></Field>
          {notes.source === 'folder' && <Field label="Folder"><FolderSelect label="Folder" value={notes.folder ?? ''} emptyLabel="All folders" onChange={(folder) => change({ folder })} /></Field>}
          {notes.source === 'tag' && <Field label="Tag"><select className="hm-input" value={notes.tag ?? ''} onChange={(e) => change({ tag: e.target.value })}>
            <option value="">Choose…</option><option value={NO_TAGS}>No tags</option>{tags.map((t) => <option key={t} value={t}>#{t}</option>)}</select></Field>}
          <Field label="Look"><select className="hm-input" value={notes.view ?? 'list'} onChange={(e) => change({ view: e.target.value })}>
            <option value="list">List</option><option value="covers">Cards with banners</option></select></Field>
        </>
      )}
    </Modal>
  )
}

function PageSettings({ page, onClose }: { page: DashboardPage; onClose: () => void }): JSX.Element {
  const updatePage = useDashboardStore((s) => s.updatePage)
  const set = (patch: Partial<DashboardPage>): void => updatePage(page.id, (p) => ({ ...p, ...patch }))
  const setBanner = (patch: Partial<DashboardPage['banner']>): void => updatePage(page.id, (p) => ({ ...p, banner: { ...p.banner, ...patch } }))
  const setBack = (patch: Partial<DashboardPage['background']>): void => updatePage(page.id, (p) => ({ ...p, background: { ...p.background, ...patch } }))
  const { banner, background } = page
  const cyber = useCyber()
  return (
    <Modal title="Banner and background" onClose={onClose}>
      <Field label="Title"><input className="hm-input" value={page.title} onChange={(e) => set({ title: e.target.value })} /></Field>
      <Field label="Line under the title"><input className="hm-input" value={page.subtitle} onChange={(e) => set({ subtitle: e.target.value })} /></Field>
      <div className="hm-field"><span>Banner image</span><ImageField value={banner.image} emptyText="Built-in scenery" onChange={(image) => setBanner({ image })} /></div>
      {cyber && <Check label="Show the swimming koi here instead of the picture" checked={banner.koi ?? false} onChange={(koi) => setBanner({ koi })} />}
      <div className="hm-row">
        <Field label={`Height: ${banner.height}px`}><input type="range" min={120} max={420} step={10} value={banner.height} onChange={(e) => setBanner({ height: Number(e.target.value) })} /></Field>
        <Field label="Image position"><input type="range" min={0} max={100} value={banner.position} onChange={(e) => setBanner({ position: Number(e.target.value) })} /></Field>
      </div>
      <Check label="Clock" checked={banner.showClock} onChange={(showClock) => setBanner({ showClock })} />
      <Check label="Greeting" checked={banner.showGreeting} onChange={(showGreeting) => setBanner({ showGreeting })} />
      <Check label="Note and task counts" checked={banner.showStats} onChange={(showStats) => setBanner({ showStats })} />
      <div className="hm-field"><span>Page background</span><ImageField value={background.image} emptyText="Same as banner" onChange={(image) => setBack({ image })} /></div>
      <div className="hm-row">
        <Field label="Blur"><input type="range" min={0} max={50} value={background.blur} onChange={(e) => setBack({ blur: Number(e.target.value) })} /></Field>
        <Field label="Dimming"><input type="range" min={0} max={100} value={background.dim} onChange={(e) => setBack({ dim: Number(e.target.value) })} /></Field>
      </div>
    </Modal>
  )
}

export function DashboardView({ pageId }: { pageId: string }): JSX.Element {
  const page = usePage(pageId)
  const ready = useDashboardStore((s) => s.data !== null)
  const error = useDashboardStore((s) => s.error)
  const updatePage = useDashboardStore((s) => s.updatePage)
  const removeHub = useDashboardStore((s) => s.removeHub)
  const workspace = useAppStore((s) => s.activeWorkspace)
  const pickAndAddWorkspace = useAppStore((s) => s.pickAndAddWorkspace)
  const closeHubTabs = useAppStore((s) => s.closeHubTabs)
  const confirm = useAppStore((s) => s.confirm)
  const [editing, setEditing] = useState(false)
  const [adding, setAdding] = useState(false)
  const [pageSettings, setPageSettings] = useState(false)
  const [settingsId, setSettingsId] = useState<string | null>(null)
  const [addingTo, setAddingTo] = useState<string | null>(null)
  const cyber = useCyber()
  const [width, setWidth] = useState(0)
  const bodyRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = bodyRef.current
    if (!el) return
    const watch = new ResizeObserver(([e]) => setWidth(Math.floor(e.contentRect.width)))
    watch.observe(el)
    return () => watch.disconnect()
  }, [page !== null])

  if (!workspace) {
    return <div className="hm-blank"><p>Open a folder to set up your Home page.</p>
      <button type="button" className="hm-btn hm-btn-main" onClick={() => void pickAndAddWorkspace()}>Add workspace</button></div>
  }
  if (!page) {
    return <div className="hm-blank" role="status"><p>{!ready ? (error ?? 'Loading…') : 'This hub page was deleted.'}</p></div>
  }

  const settingsWidget = page.widgets.find((w) => w.id === settingsId)
  const saveLayout = (layout: Layout[]): void =>
    updatePage(pageId, (p) => ({
      ...p,
      widgets: p.widgets.map((w) => {
        const l = layout.find((x) => x.i === w.id)
        return l ? { ...w, x: l.x, y: l.y, w: l.w, h: l.h } : w
      })
    }))
  const addWidget = (type: WidgetType): void => {
    const { w, h } = WIDGET_INFO[type]
    updatePage(pageId, (p) => ({
      ...p,
      widgets: [...p.widgets, { id: newId(type), type, x: 0, y: Math.max(0, ...p.widgets.map((o) => o.y + o.h)), w, h, config: {} }]
    }))
    setAdding(false)
    setTimeout(() => bodyRef.current?.lastElementChild?.scrollIntoView({ block: 'end', behavior: 'smooth' }), 120)
  }

  // Too narrow for columns (a split pane, say): one column in reading order
  const narrow = width > 0 && width < 700
  const canArrange = editing && !narrow

  const frame = (w: DashboardWidget): JSX.Element => (
    <section className={`hm-widget hm-type-${w.type}`} data-widget={w.type} aria-label={w.title || WIDGET_INFO[w.type].label}>
      {(w.type !== 'search' || editing) && (
        <div className="hm-widget-head">
          {canArrange && <GripVertical className="hm-grip" />}
          <h2>{cyber ? '' : '// '}{w.title || WIDGET_INFO[w.type].label}</h2>
          {w.type === 'buttons' && <button type="button" className="hm-btn hm-head-add" onClick={() => setAddingTo(w.id)}><Plus /> Add</button>}
          {HAS_SETTINGS.has(w.type) && <IconButton label={`${w.title || WIDGET_INFO[w.type].label} settings`} onClick={() => setSettingsId(w.id)}><Settings2 /></IconButton>}
          {editing && <IconButton label={`Remove ${WIDGET_INFO[w.type].label}`} onClick={async () => {
            const held = w.type === 'buttons' ? ((w.config.buttons as unknown[]) ?? []).length > 0 : Boolean(w.config.body || w.config.title || w.config.text)
            if (held && !(await confirm({ title: 'Remove this widget?', message: 'What you put in it will be removed too. Hub pages, habits and notes are kept.', confirmLabel: 'Remove', variant: 'danger' }))) return
            updatePage(pageId, (p) => ({ ...p, widgets: p.widgets.filter((x) => x.id !== w.id) }))
          }}><Trash2 /></IconButton>}
        </div>
      )}
      <div className="hm-widget-body">
        <ErrorBoundary fallbackTitle="This widget could not be displayed">
          <WidgetBody widget={w} pageId={pageId} onSettings={() => setSettingsId(w.id)} adding={addingTo === w.id} onAddOpened={() => setAddingTo(null)} />
        </ErrorBoundary>
      </div>
    </section>
  )

  return (
    <div className={`hm-page ${editing ? 'is-editing' : ''}`}>
      <div className="hm-back" aria-hidden="true">
        <div style={{ filter: `blur(${page.background.blur}px)` }}>{!(cyber && page.banner.koi && !page.background.image) && <Picture backdrop image={page.background.image ?? page.banner.image} />}</div>
        <i style={{ opacity: page.background.dim / 100 }} />
      </div>
      <div className="hm-scroll">
        <Banner page={page} />
        <div className="hm-toolbar">
          {error && <span className="hm-error" role="alert">{error}</span>}
          {editing && <span className="hm-hint">{narrow ? 'Widen this pane to move widgets.' : 'Drag a heading to move a widget, or its corner to resize it.'}</span>}
          {editing && pageId !== HOME_ID && (
            <button type="button" className="hm-btn hm-btn-danger" onClick={async () => {
              if (!(await confirm({ title: `Delete the hub "${page.title}"?`, message: 'This removes the page, its widgets, and the buttons that open it. Your notes are kept. It cannot be undone.', confirmLabel: 'Delete hub', variant: 'danger' }))) return
              closeHubTabs(pageId)
              removeHub(pageId)
            }}><Trash2 /> Delete hub</button>
          )}
          {editing && <button type="button" className="hm-btn" onClick={() => setAdding(true)}><Plus /> Add widget</button>}
          <button type="button" className="hm-btn" onClick={() => setPageSettings(true)}><ImageIcon /> Banner</button>
          <button type="button" className={`hm-btn ${editing ? 'hm-btn-main' : ''}`} onClick={() => setEditing((e) => !e)}><LayoutGrid /> {editing ? 'Done' : 'Customize'}</button>
        </div>
        <div ref={bodyRef} className="hm-body">
          {width === 0 ? null : narrow ? (
            <div className="hm-stack">
              {[...page.widgets].sort((a, b) => a.y - b.y || a.x - b.x).map((w) => <div key={w.id} style={{ height: heightOf(w.h) }}>{frame(w)}</div>)}
            </div>
          ) : (
            <GridLayout
              width={width} cols={12} rowHeight={ROW} margin={[GAP, GAP]} containerPadding={[0, 0]}
              isDraggable={canArrange} isResizable={canArrange}
              draggableHandle=".hm-widget-head" draggableCancel="button"
              layout={page.widgets.map((w) => ({ i: w.id, x: w.x, y: w.y, w: w.w, h: w.h, minW: WIDGET_INFO[w.type].minW, minH: WIDGET_INFO[w.type].minH }))}
              onDragStop={saveLayout} onResizeStop={saveLayout}
            >
              {page.widgets.map((w) => <div key={w.id}>{frame(w)}</div>)}
            </GridLayout>
          )}
        </div>
      </div>
      {adding && (
        <Modal title="Add a widget" onClose={() => setAdding(false)}>
          <div className="hm-add">
            {(Object.keys(WIDGET_INFO) as WidgetType[]).map((t) => (
              <button key={t} type="button" onClick={() => addWidget(t)}><b>{WIDGET_INFO[t].label}</b><small>{WIDGET_INFO[t].description}</small></button>
            ))}
          </div>
        </Modal>
      )}
      {pageSettings && <PageSettings page={page} onClose={() => setPageSettings(false)} />}
      {settingsWidget && <WidgetSettings widget={settingsWidget} pageId={pageId} onClose={() => setSettingsId(null)} />}
    </div>
  )
}
