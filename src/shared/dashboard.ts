/** Data model for the Home dashboard and topic hubs. Saved per workspace in .reves/dashboard.json */

export type WidgetType =
  | 'search'
  | 'clock'
  | 'weather'
  | 'calendar'
  | 'buttons'
  | 'habits'
  | 'draft'
  | 'graph'
  | 'notes'
  | 'text'
  | 'shortcuts'
  | 'pomodoro'
  | 'brain'
  | 'atlas'

export interface DashboardWidget {
  id: string
  type: WidgetType
  x: number
  y: number
  w: number
  h: number
  title?: string
  config: Record<string, unknown>
}

export interface PageBanner {
  /** Path relative to the workspace, or an https address. Null shows the built-in scenery. */
  image: string | null
  /** Vertical focus point in percent */
  position: number
  height: number
  showClock: boolean
  showGreeting: boolean
  showStats: boolean
  /** Shows the swimming koi in place of the picture, in the Cyberpunk theme only */
  koi?: boolean
}

export interface MusicBanner {
  /** Like PageBanner. Undefined until the first picture is chosen; null once it was removed. */
  image?: string | null
  position: number
  height: number
  koi?: boolean
}

export interface PageBackground {
  /** Null reuses the banner image */
  image: string | null
  blur: number
  /** How much of the page colour covers the picture, in percent */
  dim: number
}

export interface DashboardPage {
  id: string
  title: string
  subtitle: string
  banner: PageBanner
  background: PageBackground
  widgets: DashboardWidget[]
}

export interface Habit {
  id: string
  name: string
  color: string
  createdAt: string
  /** Completed days as YYYY-MM-DD */
  done: string[]
}

export interface ImageButton {
  id: string
  label: string
  image: string | null
  target: { type: 'hub' | 'file' | 'url'; value: string }
}

export interface DashboardData {
  version: 1
  home: DashboardPage
  hubs: DashboardPage[]
  habits: Habit[]
  /** Banner of the Music page */
  music: MusicBanner
}

export const HOME_ID = 'home'

export const WIDGET_INFO: Record<
  WidgetType,
  { label: string; description: string; w: number; h: number; minW: number; minH: number }
> = {
  search: { label: 'Search', description: 'Notes, images, PDFs and bases by mentions', w: 6, h: 2, minW: 3, minH: 2 },
  clock: { label: 'Clock', description: 'Time, date and other time zones', w: 3, h: 4, minW: 2, minH: 3 },
  weather: { label: 'Weather', description: 'Live sky, forecast and air quality', w: 3, h: 12, minW: 3, minH: 5 },
  calendar: { label: 'Calendar', description: 'Month view that opens daily notes', w: 3, h: 9, minW: 3, minH: 8 },
  buttons: { label: 'Collection', description: 'Image buttons that open topic hubs', w: 6, h: 9, minW: 2, minH: 4 },
  habits: { label: 'Habits', description: 'Daily habits with a heatmap', w: 12, h: 9, minW: 4, minH: 6 },
  draft: { label: 'Quick draft', description: 'Write a note and open it when done', w: 3, h: 7, minW: 3, minH: 5 },
  graph: { label: 'Graph', description: 'Your notes and how they connect', w: 6, h: 9, minW: 3, minH: 5 },
  notes: { label: 'Notes list', description: 'Recent, favorite, or by folder or tag', w: 4, h: 7, minW: 3, minH: 4 },
  text: { label: 'Text', description: 'A goal, quote or reminder', w: 3, h: 4, minW: 2, minH: 3 },
  shortcuts: { label: 'Shortcuts', description: 'One-click actions', w: 3, h: 4, minW: 2, minH: 3 },
  pomodoro: { label: 'Pomodoro', description: 'Focus timer', w: 3, h: 4, minW: 2, minH: 4 },
  brain: { label: 'Brain Atlas', description: 'The brain in characters, opening the atlas', w: 4, h: 9, minW: 3, minH: 6 },
  atlas: { label: 'Atlas', description: 'A turning globe in characters, opening the Atlas', w: 4, h: 9, minW: 3, minH: 6 }
}

export const newId = (prefix: string): string =>
  `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`

type Place = [type: WidgetType, x: number, y: number, w: number, h: number, extra?: Partial<DashboardWidget>]

const place = (items: Place[]): DashboardWidget[] =>
  items.map(([type, x, y, w, h, extra]) => ({ id: newId(type), type, x, y, w, h, config: {}, ...extra }))

const banner = (extra: Partial<PageBanner> = {}): PageBanner => ({
  image: null,
  position: 50,
  height: 230,
  showClock: true,
  showGreeting: true,
  showStats: true,
  ...extra
})

const background = (): PageBackground => ({ image: null, blur: 18, dim: 55 })

export function createHomePage(name = 'My Vault'): DashboardPage {
  return {
    id: HOME_ID,
    title: name,
    subtitle: 'notes, thoughts & things that matter',
    banner: banner(),
    background: background(),
    widgets: place([
      ['text', 0, 0, 3, 4, { title: "Today's goal" }],
      ['weather', 0, 4, 3, 12],
      ['shortcuts', 0, 16, 3, 4],
      ['search', 3, 0, 6, 2],
      ['buttons', 3, 2, 6, 9],
      ['graph', 3, 11, 6, 9],
      ['calendar', 9, 0, 3, 9],
      ['draft', 9, 9, 3, 7],
      ['pomodoro', 9, 16, 3, 4],
      ['habits', 0, 20, 12, 9]
    ])
  }
}

export function createHubPage(title: string, image: string | null = null): DashboardPage {
  return {
    id: newId('hub'),
    title,
    subtitle: 'everything about this topic',
    banner: banner({ image, showClock: false, showGreeting: false, showStats: false }),
    background: background(),
    widgets: place([
      ['notes', 0, 0, 5, 9, { config: { source: 'recent' } }],
      ['buttons', 5, 0, 7, 9],
      ['text', 0, 9, 5, 6, { title: 'About' }],
      ['draft', 5, 9, 7, 6]
    ])
  }
}

const musicBanner = (): MusicBanner => ({ position: 50, height: 240 })

export function createDashboard(name?: string): DashboardData {
  return { version: 1, home: createHomePage(name), hubs: [], habits: [], music: musicBanner() }
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

function normalizePage(raw: unknown, fallback: DashboardPage): DashboardPage {
  if (!isObject(raw)) return fallback
  const widgets = Array.isArray(raw.widgets)
    ? raw.widgets.filter(
        (w): w is DashboardWidget =>
          isObject(w) && typeof w.id === 'string' && String(w.type) in WIDGET_INFO &&
          [w.x, w.y, w.w, w.h].every((n) => typeof n === 'number' && Number.isFinite(n))
      )
    : fallback.widgets
  return {
    id: typeof raw.id === 'string' ? raw.id : fallback.id,
    title: typeof raw.title === 'string' ? raw.title : fallback.title,
    subtitle: typeof raw.subtitle === 'string' ? raw.subtitle : fallback.subtitle,
    banner: { ...fallback.banner, ...(isObject(raw.banner) ? raw.banner : {}) },
    background: { ...fallback.background, ...(isObject(raw.background) ? raw.background : {}) },
    widgets: widgets.map((w) => ({ ...w, config: isObject(w.config) ? w.config : {} }))
  }
}

/** Fills gaps so a hand-edited or older file still loads. */
export function normalizeDashboard(raw: unknown, name?: string): DashboardData {
  const fresh = createDashboard(name)
  if (!isObject(raw)) return fresh
  return {
    version: 1,
    home: { ...normalizePage(raw.home, fresh.home), id: HOME_ID },
    hubs: Array.isArray(raw.hubs)
      ? raw.hubs.filter(isObject).map((h) => normalizePage(h, createHubPage('Untitled')))
      : [],
    habits: Array.isArray(raw.habits)
      ? raw.habits
          .filter((h): h is Record<string, unknown> => isObject(h) && typeof h.id === 'string')
          .map((h) => ({
            id: String(h.id),
            name: String(h.name ?? 'Habit'),
            color: /^#[0-9a-f]{6}$/i.test(String(h.color)) ? String(h.color) : '#7c8cf5',
            createdAt: String(h.createdAt ?? ''),
            done: Array.isArray(h.done) ? h.done.filter((d): d is string => typeof d === 'string') : []
          }))
      : [],
    music: { ...fresh.music, ...(isObject(raw.music) ? raw.music : {}) }
  }
}
