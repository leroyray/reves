import type { PickedWord } from './dictionary'
import type { LoginMenu, LoginMenuKey, LoginOffer, Passwords } from './passwords'

/** Websites keep their sign-ins here, apart from the app itself */
export const WEB_PARTITION = 'persist:web'

export interface WebPage {
  title: string
  url: string
}

export interface Bookmark extends WebPage {
  /** The folder it is in. Without one it sits on the bar itself. */
  folder?: string
}
export interface BookmarkFolder {
  id: string
  name: string
}

/** Saved for the whole app, not per workspace */
export interface BrowserData {
  bookmarks: Bookmark[]
  folders: BookmarkFolder[]
  history: Array<WebPage & { at: number }>
  engine: SearchEngine
  keepHistory: boolean
  /** Whether links in notes open in Rêves, or in the normal browser */
  openLinks: boolean
  notesOpen: boolean
  /** Whether highlighting words on a page shows what they mean */
  dictionary: boolean
  /** The note last used beside a page */
  note: string | null
}

export const SEARCH_ENGINES = {
  duckduckgo: { label: 'DuckDuckGo', url: 'https://duckduckgo.com/?q=' },
  google: { label: 'Google', url: 'https://www.google.com/search?q=' },
  bing: { label: 'Bing', url: 'https://www.bing.com/search?q=' },
  brave: { label: 'Brave Search', url: 'https://search.brave.com/search?q=' },
  ecosia: { label: 'Ecosia', url: 'https://www.ecosia.org/search?q=' }
} as const
export type SearchEngine = keyof typeof SEARCH_ENGINES

export const EMPTY_BROWSER: BrowserData = {
  bookmarks: [],
  folders: [],
  history: [],
  engine: 'google',
  keepHistory: true,
  openLinks: false,
  notesOpen: false,
  dictionary: false,
  note: null
}

export const MAX_HISTORY = 1000

/** A key pressed in a page that belongs to the app */
export interface WebKey {
  key: string
  code: string
  ctrl: boolean
  alt: boolean
  shift: boolean
}

/** A file saved from a website since the app was opened */
export interface Download {
  id: number
  name: string
  path: string
  url: string
  /** `missing` when the file is no longer where it was saved */
  state: 'progressing' | 'completed' | 'failed' | 'missing'
  received: number
  /** 0 when the website does not say */
  total: number
  /** The file's own icon in Windows, as a data URL */
  icon: string | null
}

/** What a website can ask to use */
export type Sense = 'camera' | 'microphone'
/** By website, such as https://meet.example.com */
export type SiteChoices = Record<string, Partial<Record<Sense, 'allow' | 'block'>>>
export interface SiteQuestion {
  id: number
  site: string
  senses: Sense[]
}

export type ProxyKind = 'https' | 'http' | 'socks5'
/** Lost: the settings were damaged, so pages stay closed until the user chooses again */
export type ProxyState = 'off' | 'checking' | 'working' | 'refused' | 'failed' | 'lost'
interface ProxyServer {
  kind: ProxyKind
  host: string
  port: number
  user: string
}

/** Ad blocking and the proxy. The proxy's password never leaves the main process. */
export interface WebGuard {
  blockAds: boolean
  /** Names of the websites where ads are not blocked */
  allowed: string[]
  lists: { state: 'none' | 'loading' | 'ready' | 'failed'; updated: number | null }
  proxy: ProxyServer & { on: boolean; hasPassword: boolean; state: ProxyState }
  /** The saved choices could not be read, so these are new */
  damaged: boolean
}
export interface GuardChange {
  blockAds?: boolean
  site?: { name: string; block: boolean }
  blockEverywhere?: true
  /** Without a password, the saved one stays as long as the server is the same */
  proxy?: ProxyServer & { password?: string }
  proxyOn?: boolean
}

/** What happens in a page and concerns the app. `from` is the page's web contents id. */
export type WebEvent =
  | { type: 'open'; from: number; url: string; background: boolean }
  | { type: 'quote'; from: number; text: string; newNote: boolean }
  | { type: 'key'; from: number; key: WebKey }
  /** Words highlighted on a page, or null when they no longer are */
  | { type: 'word'; from: number; word: PickedWord | null }
  | { type: 'define'; from: number; text: string }
  | { type: 'ask'; from: number; ask: SiteQuestion | null }
  | { type: 'download'; item: Download }
  | { type: 'download-gone'; id: number }
  | { type: 'blocked'; from: number; count: number }
  | { type: 'guard'; guard: WebGuard }
  /** Saved logins for the field the user is in, or null to close them */
  | { type: 'logins'; from: number; menu: LoginMenu | null }
  | { type: 'login-key'; from: number; key: LoginMenuKey }
  | { type: 'offer'; from: number; offer: LoginOffer | null }
  | { type: 'passwords'; passwords: Passwords }
  | { type: 'notice'; text: string; tone: 'info' | 'success' | 'error' }

export const isWebUrl = (url: string): boolean => {
  try {
    return /^https?:$/.test(new URL(url).protocol)
  } catch {
    return false
  }
}

/** How a website is called in lists of websites */
export const siteName = (url: string): string => new URL(url).hostname.replace(/^www\./, '')

/** The address someone typed, or null when it reads like a search */
export function typedAddress(input: string): string | null {
  const text = input.trim()
  if (!text || /\s/.test(text)) return null
  if (/^https?:\/\//i.test(text)) return isWebUrl(text) ? text : null
  const local = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?([/?#]|$)/i.test(text)
  const named = /^([\p{L}\p{N}-]+\.)+(\p{L}{2,}|xn--[\w-]+)(:\d+)?([/?#]|$)/iu.test(text)
  const numbered = /^\d{1,3}(\.\d{1,3}){3}(:\d+)?([/?#]|$)/.test(text)
  if (!local && !named && !numbered) return null
  const url = `${local || numbered ? 'http' : 'https'}://${text}`
  return isWebUrl(url) ? url : null
}
