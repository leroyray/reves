import type { WebviewTag } from 'electron'
import type { PickedWord } from '@shared/dictionary'
import type { LoginMenu, LoginOffer } from '@shared/passwords'
import { create } from 'zustand'
import { EMPTY_BROWSER, isWebUrl, MAX_HISTORY, SEARCH_ENGINES, typedAddress, type BrowserData, type SiteQuestion, type WebKey, type WebPage } from '@shared/browser'
import type { TabItem } from '@shared/types'
import { isSamePath, normalizePath } from '@shared/utils'
import { getDefaultNoteDir, useAppStore } from '@/store/useAppStore'
import { editorOf } from '@/utils/activeEditor'
import { registerFlusher } from '@/utils/flushRegistry'
import { findLeafPane, findTabLocation } from '@/utils/layoutTree'

/* ---- Bookmarks, history and choices ---- */

interface Browser extends BrowserData {
  loaded: boolean
  load: () => Promise<void>
  toggleBookmark: (page: WebPage) => void
  visit: (page: WebPage) => void
}

let loading: Promise<void> | null = null

export const useBrowser = create<Browser>((set, get) => ({
  ...EMPTY_BROWSER,
  loaded: false,
  load: () =>
    (loading ??= (async () => {
      const { notify } = useAppStore.getState()
      if (!window.reves.browser) return
      const res = await window.reves.browser.load()
      if (!res.ok || !res.data) {
        notify('Your bookmarks could not be loaded. Changes will not be saved.', 'error')
        return
      }
      set({ ...res.data.data, loaded: true })
      if (res.data.damaged) notify('Your saved bookmarks were damaged. The file was kept, and you start with an empty list.', 'error')
    })()),
  toggleBookmark: ({ title, url }) =>
    set(({ bookmarks }) => ({
      bookmarks: bookmarks.some((b) => b.url === url)
        ? bookmarks.filter((b) => b.url !== url)
        : [...bookmarks, { title: title || hostOf(url), url }]
    })),
  visit: ({ title, url }) => {
    if (!get().keepHistory || !isWebUrl(url) || url.length > 8000) return
    // Once a day, so that the history shows on which days a page was seen
    const day = new Date().toDateString()
    const history = get().history.filter((h) => h.url !== url || new Date(h.at).toDateString() !== day)
    set({ history: [{ title: title.slice(0, 1000), url, at: Date.now() }, ...history].slice(0, MAX_HISTORY) })
  }
}))

const SAVED = Object.keys(EMPTY_BROWSER) as Array<keyof BrowserData>
let saveTimer: ReturnType<typeof setTimeout> | undefined

async function save(): Promise<void> {
  if (saveTimer === undefined) return
  clearTimeout(saveTimer)
  saveTimer = undefined
  const state = useBrowser.getState()
  const data = Object.fromEntries(SAVED.map((key) => [key, state[key]])) as unknown as BrowserData
  const res = await window.reves.browser.save(data)
  if (!res.ok) useAppStore.getState().notify(`Your bookmarks could not be saved: ${res.error}`, 'error')
}
registerFlusher(save)
useBrowser.subscribe((state, previous) => {
  if (!state.loaded || !previous.loaded || SAVED.every((key) => state[key] === previous[key])) return
  clearTimeout(saveTimer)
  saveTimer = setTimeout(() => void save(), 500)
})

/* ---- Open pages ---- */

export interface PageState {
  loading: boolean
  canBack: boolean
  canForward: boolean
  error: string | null
  /** The last page that was not Google's own sign-in */
  site: string | null
  found: { at: number; total: number } | null
  /** The website is asking for the camera or microphone */
  ask: SiteQuestion | null
  /** How many ads and trackers were blocked on it */
  blocked: number
  /** Saved logins for the field the user is in */
  logins: LoginMenu | null
  /** A login that was just used and can be saved */
  offer: LoginOffer | null
  /** Highlighted words whose meaning is shown */
  word: PickedWord | null
  /** The page that was open before going to the homepage */
  left: string | null
}
const NEW_PAGE: PageState = { loading: false, canBack: false, canForward: false, error: null, site: null, found: null, ask: null, blocked: 0, logins: null, offer: null, word: null, left: null }

export interface Place {
  x: number
  y: number
  width: number
  height: number
}

/** By tab */
export const usePages = create<{ pages: Record<string, PageState>; places: Record<string, Place>; started: Record<string, true> }>(() => ({
  pages: {},
  places: {},
  started: {}
}))
export const usePage = (tabId: string): PageState => usePages((s) => s.pages[tabId]) ?? NEW_PAGE

export const setPage = (tabId: string, patch: Partial<PageState>): void =>
  usePages.setState(({ pages }) => ({ pages: { ...pages, [tabId]: { ...NEW_PAGE, ...pages[tabId], ...patch } } }))

export function setPlace(tabId: string, place: Place | null): void {
  usePages.setState(({ places, started }) => {
    const { [tabId]: old, ...others } = places
    if (!place) return { places: others }
    if (old && (['x', 'y', 'width', 'height'] as const).every((k) => old[k] === place[k])) return {}
    return { places: { ...others, [tabId]: place }, started: started[tabId] ? started : { ...started, [tabId]: true } }
  })
}
export const startPage = (tabId: string): void => usePages.setState(({ started }) => ({ started: { ...started, [tabId]: true } }))

export function forgetPage(tabId: string): void {
  usePages.setState((s) => {
    const { [tabId]: _page, ...pages } = s.pages
    const { [tabId]: _started, ...started } = s.started
    return { pages, started }
  })
}

/** The elements that show the pages. `ready` once they can take commands. */
export const views = new Map<string, { view: WebviewTag; ready: boolean }>()
export const viewOf = (tabId: string): WebviewTag | null => {
  const found = views.get(tabId)
  return found?.ready ? found.view : null
}

export function tabOf(webContentsId: number): string | null {
  for (const [tabId, { view, ready }] of views) if (ready && view.getWebContentsId() === webContentsId) return tabId
  return null
}

export function goTo(tabId: string, url: string): void {
  useAppStore.getState().updateWebTab(tabId, { url, title: hostOf(url) })
  setPage(tabId, { error: null, loading: true })
  const open = views.get(tabId)
  if (!open) return
  // Failures arrive as events
  if (open.ready) void open.view.loadURL(url).catch(() => {})
  else open.view.src = url
}

/** Shows the homepage in this tab. Previous page goes back to where it was. */
export function goHome(tabId: string): void {
  const url = tabWith(tabId)?.url
  if (!url) return
  setPage(tabId, { ...NEW_PAGE, left: url })
  useAppStore.getState().updateWebTab(tabId, { url: '', title: 'New page' })
}

export function reload(tabId: string): void {
  setPage(tabId, { error: null })
  const url = tabWith(tabId)?.url
  const view = viewOf(tabId)
  if (view && view.getURL() === url) view.reload()
  else if (url) goTo(tabId, url)
}

export const tabWith = (tabId: string): TabItem | null =>
  findTabLocation(useAppStore.getState().metadata.layout, (t) => t.id === tabId)?.tab ?? null

export const hostOf = (url: string): string => (URL.canParse(url) ? new URL(url).host.replace(/^www\./, '') : url)
export const searchUrl = (words: string): string => SEARCH_ENGINES[useBrowser.getState().engine].url + encodeURIComponent(words.trim())
export const addressFor = (typed: string): string => typedAddress(typed) ?? searchUrl(typed)

export const isGoogleSignIn = (url: string): boolean => URL.canParse(url) && /^accounts\.google\.[a-z.]+$/.test(new URL(url).host)

export const openInNormalBrowser = (url: string): void => void window.reves.app.openUrl(url)

/** A link in a note or on Home: in Rêves if the user wants that, otherwise in the normal browser */
export function openLink(url: string): void {
  if (useBrowser.getState().openLinks && isWebUrl(url)) useAppStore.getState().openWeb(url)
  else openInNormalBrowser(url)
}

/** The web tab in the pane being used */
export function activeWebTab(): string | null {
  const { layout, activePaneId } = useAppStore.getState().metadata
  const pane = findLeafPane(layout, activePaneId)
  const tab = pane?.tabs.find((t) => t.id === pane.activeTabId)
  return tab?.kind === 'web' ? tab.id : null
}

/* ---- Downloads or history beside the page ---- */

type Side = 'downloads' | 'history' | null
const sideStore = create<{ side: Side }>(() => ({ side: null }))
export const useSide = (): Side => sideStore((s) => s.side)
export const showSide = (side: Side): void => sideStore.setState({ side })

/* ---- Notes beside the page ---- */

export function toggleNotes(): void {
  if (!activeWebTab()) useAppStore.getState().openModule('browser')
  useBrowser.setState((s) => ({ notesOpen: !s.notesOpen }))
}

export const showNote = (path: string | null): void => useBrowser.setState({ notesOpen: true, note: path })

/** The note beside the page, if it belongs to this workspace and still exists */
export async function currentNote(): Promise<string | null> {
  const { note } = useBrowser.getState()
  const root = useAppStore.getState().activeWorkspace?.path
  if (!note || !root || !normalizePath(note).toLowerCase().startsWith(`${normalizePath(root).toLowerCase()}/`)) return null
  return (await window.reves.fs.exists(note)).data ? note : null
}

/** Creates a note in the folder for new notes, and shows it beside the page */
export async function newNote(name: string, content = ''): Promise<string | null> {
  const { activeWorkspace, notify, refreshDirectory } = useAppStore.getState()
  if (!activeWorkspace) return null
  let dir = getDefaultNoteDir()
  if (!(await window.reves.fs.exists(dir)).data) {
    notify('The folder for new notes no longer exists, so the note is in the main folder.', 'info')
    dir = activeWorkspace.path
  }
  const stem = name.replace(/[<>:"/\\|?*#^[\]\x00-\x1f]/g, '-').slice(0, 100).replace(/[. ]+$/, '').trim() || 'Untitled'
  const separator = dir.includes('\\') ? '\\' : '/'
  const at = (n: number): string => `${dir}${separator}${stem}${n > 1 ? ` ${n}` : ''}.md`
  let n = 1
  while ((await window.reves.fs.exists(at(n))).data) n++
  const res = await window.reves.fs.writeFileText(at(n), content, false)
  if (!res.ok) {
    notify(res.error ?? `Could not create "${stem}".`, 'error')
    return null
  }
  await refreshDirectory(dir)
  showNote(at(n))
  return at(n)
}

/** Text from a website stays plain text: it must not become links, embeds or HTML in the note */
const plain = (text: string): string => text.replace(/[\\<[\]$`]/g, '\\$&')

function asQuote(text: string, page: WebPage): string {
  const lines = text.replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim().split('\n')
  const link = page.url.replace(/[()<>\s]/g, (c) => `%${c.charCodeAt(0).toString(16).padStart(2, '0')}`)
  return `${lines.map((l) => `> ${plain(l.trim())}`.trimEnd()).join('\n')}\n\n[${plain(page.title || hostOf(page.url))}](${link})\n`
}

export async function addToNote(tabId: string, text: string, asNewNote = false): Promise<void> {
  const { notify } = useAppStore.getState()
  const tab = tabWith(tabId)
  if (!tab?.url) return
  if (!text.trim()) {
    notify('Select some text on the page first.', 'info')
    return
  }
  const page = { title: tab.title, url: tab.url }
  const quote = asQuote(text, page)
  const path = asNewNote ? null : await currentNote()
  if (!path) {
    await newNote(page.title || hostOf(page.url), quote)
    return
  }
  showNote(path)
  // The editor may still be opening
  for (let i = 0; i < 40; i++) {
    const editor = editorOf(path)
    if (editor) {
      editor.insert(quote, 'end')
      return
    }
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  notify('The note could not be opened, so nothing was added.', 'error')
}

export async function addSelection(tabId: string): Promise<void> {
  const view = viewOf(tabId)
  if (!view) return
  const res = await window.reves.browser.selection(view.getWebContentsId())
  await addToNote(tabId, res.data ?? '')
}

/** Renaming or moving a note keeps it beside the page */
export function remapNote(oldPath: string, newPath: string): void {
  const { note } = useBrowser.getState()
  if (!note) return
  const [path, old] = [normalizePath(note), normalizePath(oldPath)]
  if (isSamePath(note, oldPath)) useBrowser.setState({ note: newPath })
  else if (path.toLowerCase().startsWith(`${old.toLowerCase()}/`)) useBrowser.setState({ note: `${newPath}${note.slice(oldPath.length)}` })
}

/* ---- Keys ---- */

/** Keys for the page itself. False when the key means something else. */
export function pageKey(tabId: string, { key, ctrl, alt, shift }: WebKey, fromPage: boolean): boolean {
  const name = key.toLowerCase()
  if (shift) return false
  if (ctrl && !alt) {
    if (name === 't') useAppStore.getState().openWeb('')
    else if (name === 'l') focusAddress(tabId)
    else if (name === 'h') showSide(sideStore.getState().side === 'history' ? null : 'history')
    else if (name === 'r') reload(tabId)
    else if (name === 'f') window.dispatchEvent(new CustomEvent('reves-find-in-page', { detail: tabId }))
    else return false
    return true
  }
  if (key === 'F5') {
    reload(tabId)
    return true
  }
  // In a page, back means the page before it. When there is none, the app goes back.
  if (fromPage && alt && !ctrl) {
    const view = viewOf(tabId)
    if (key === 'ArrowLeft' && view?.canGoBack()) view.goBack()
    else if (key === 'ArrowRight' && view?.canGoForward()) view.goForward()
    else return false
    return true
  }
  return false
}

export function focusAddress(tabId: string): void {
  // Takes the keyboard away from the page first
  window.focus()
  document.getElementById(`address-${tabId}`)?.focus()
}
