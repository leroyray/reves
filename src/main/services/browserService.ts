import { app, BrowserWindow, clipboard, dialog, Menu, nativeImage, session, shell, webContents } from 'electron'
import fs from 'fs/promises'
import path from 'path'
import { z } from 'zod'
import { IPC_CHANNELS } from '@shared/channels'
import { isLookable, WORD_CHANNEL } from '@shared/dictionary'
import { EMPTY_BROWSER, isWebUrl, MAX_HISTORY, SEARCH_ENGINES, WEB_PARTITION, type BrowserData, type Download, type SearchEngine, type WebEvent } from '@shared/browser'
import type { AppSettings } from '@shared/types'
import { guardPage } from './webGuard'
import { setUpPasswords, watchLogins } from './passwordService'
import { loadSites, mayUse, requestSenses } from './sitePermissions'

/* ---- Saved bookmarks, history and choices ---- */

const page = { title: z.string().max(1000), url: z.string().max(8000).refine(isWebUrl) }
const dataSchema = z.object({
  bookmarks: z.array(z.object({ ...page, folder: z.string().max(100).optional() })).max(5000),
  folders: z.array(z.object({ id: z.string().min(1).max(100), name: z.string().min(1).max(200) })).max(500),
  history: z.array(z.object({ ...page, at: z.number() })).max(MAX_HISTORY),
  engine: z.enum(Object.keys(SEARCH_ENGINES) as [SearchEngine, ...SearchEngine[]]),
  keepHistory: z.boolean(),
  openLinks: z.boolean(),
  notesOpen: z.boolean(),
  dictionary: z.boolean().default(false), // Files saved before there was one
  note: z.string().nullable()
})

const file = (): string => path.join(app.getPath('userData'), 'browser.json')

/** A damaged file is set aside, never overwritten. */
export async function loadBrowser(): Promise<{ data: BrowserData; damaged: boolean }> {
  let raw: string
  try {
    raw = await fs.readFile(file(), 'utf-8')
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return { data: EMPTY_BROWSER, damaged: false }
    throw err
  }
  try {
    const saved = JSON.parse(raw)
    // From before Google became the default: DuckDuckGo was, so it moves along. Any other choice stays.
    if (!saved.folders && saved.engine === 'duckduckgo') saved.engine = EMPTY_BROWSER.engine
    return { data: dataSchema.parse({ ...EMPTY_BROWSER, ...saved }), damaged: false }
  } catch {
    await fs.rename(file(), `${file()}.damaged-${Date.now()}`)
    return { data: EMPTY_BROWSER, damaged: true }
  }
}

// One write at a time, so that two quick saves cannot mix
let writing: Promise<void> = Promise.resolve()
export function saveBrowser(input: unknown): Promise<void> {
  const data = dataSchema.parse(input)
  const write = async (): Promise<void> => {
    await fs.writeFile(`${file()}.tmp`, JSON.stringify(data, null, 2), 'utf-8')
    await fs.rename(`${file()}.tmp`, file())
  }
  writing = writing.then(write, write)
  return writing
}

/** Removes cookies, sign-ins and everything else websites have stored */
export async function signOutEverywhere(): Promise<void> {
  const web = session.fromPartition(WEB_PARTITION)
  await web.clearStorageData()
  await web.clearCache()
  await web.clearAuthCache()
}

/* ---- Downloads since the app was opened ---- */

interface Kept {
  info: Download
  item: Electron.DownloadItem | null
  /** For the pointer while the file is dragged */
  icon: Electron.NativeImage | null
}
const kept = new Map<number, Kept>()
let lastId = 0

// Dragging needs a picture, even when Windows has none for the file
const PLAIN_ICON = nativeImage.createFromBitmap(Buffer.alloc(16 * 16 * 4, 0xc0), { width: 16, height: 16 })

const isThere = (target: string): Promise<boolean> => fs.access(target).then(() => true, () => false)

function followDownload(item: Electron.DownloadItem, tell: (event: WebEvent) => void): void {
  const id = ++lastId
  const update = (state: Download['state']): Kept => {
    const before = kept.get(id)
    const target = item.getSavePath()
    const now: Kept = {
      item: state === 'progressing' ? item : null,
      icon: before?.icon ?? null,
      info: {
        id,
        name: path.basename(target) || item.getFilename(),
        path: target,
        url: item.getURL(),
        state,
        received: item.getReceivedBytes(),
        total: item.getTotalBytes(),
        icon: before?.info.icon ?? null
      }
    }
    kept.set(id, now)
    tell({ type: 'download', item: now.info })
    return now
  }
  // Windows asks where to save each file. Until that is answered there is nothing to show.
  item.on('updated', () => item.getSavePath() && update('progressing'))
  item.once('done', (_e, state) => {
    if (state === 'cancelled') {
      if (kept.delete(id)) tell({ type: 'download-gone', id })
      return
    }
    if (state === 'interrupted') {
      update('failed')
      tell({ type: 'notice', tone: 'error', text: `"${item.getFilename()}" could not be downloaded.` })
      return
    }
    const done = update('completed')
    tell({ type: 'notice', tone: 'success', text: `Downloaded "${done.info.name}"` })
    void app.getFileIcon(done.info.path, { size: 'normal' }).then(
      (icon) => {
        if (icon.isEmpty() || !kept.has(id)) return
        done.icon = icon
        done.info = { ...done.info, icon: icon.toDataURL() }
        tell({ type: 'download', item: done.info })
      },
      () => {}
    )
  })
}

/** Newest first, after checking that the files are still there */
export async function listDownloads(): Promise<Download[]> {
  await Promise.all(
    [...kept.values()].map(async (k) => {
      if (k.info.state !== 'completed' && k.info.state !== 'missing') return
      k.info = { ...k.info, state: (await isThere(k.info.path)) ? 'completed' : 'missing' }
    })
  )
  return [...kept.values()].map((k) => k.info).reverse()
}

export async function actOnDownload(id: number, action: 'show' | 'cancel' | 'remove' | 'drag', from: Electron.WebContents): Promise<void> {
  const found = kept.get(id)
  if (!found) throw new Error('That download is no longer in the list.')
  if (action === 'cancel') found.item?.cancel()
  else if (action === 'remove') {
    if (!found.item) kept.delete(id)
  } else {
    if (!(await isThere(found.info.path))) throw new Error(`"${found.info.name}" was moved or deleted.`)
    if (action === 'show') shell.showItemInFolder(found.info.path)
    else if (found.info.state === 'completed') from.startDrag({ file: found.info.path, icon: found.icon ?? PLAIN_ICON })
  }
}

/* ---- Web pages ---- */

/** A web page shown by the browser, or null for anything else, such as the app's own window */
function webPage(id: number): Electron.WebContents | null {
  const found = webContents.fromId(id)
  return found?.getType() === 'webview' && found.session === session.fromPartition(WEB_PARTITION) ? found : null
}

const pickedWord = z
  .object({ text: z.string().refine(isLookable), lang: z.string().max(20), x: z.number(), y: z.number(), width: z.number(), height: z.number() })
  .nullable()

const SELECTION_WORLD = 999
export async function selectedText(id: number): Promise<string> {
  // In a world of its own, so the page cannot interfere
  const text = await webPage(id)?.executeJavaScriptInIsolatedWorld(SELECTION_WORLD, [{ code: 'String(getSelection())' }])
  return typeof text === 'string' ? text.slice(0, 50_000) : ''
}

const ALLOWED = new Set(['fullscreen', 'clipboard-sanitized-write', 'pointerLock'])
const ASKED: Record<string, string> = { geolocation: 'your location', notifications: 'to send notifications' }
const APP_KEYS = /^(Ctrl\+([1-9]|,|[LTWRFH])|Alt\+Arrow(Left|Right)|F5)$/

/** What websites may do. Set once, before the window opens. */
export function setUpWebSession(settings: AppSettings, tell: (event: WebEvent) => void): void {
  const web = session.fromPartition(WEB_PARTITION)
  const told = new Set<string>()
  void loadSites()
  setUpPasswords(tell)
  web.setPermissionCheckHandler((_contents, permission, origin, details) =>
    permission === 'media' ? mayUse(origin, details) : ALLOWED.has(permission)
  )
  web.setPermissionRequestHandler((contents, permission, done, details) => {
    if (permission === 'media') {
      requestSenses(contents, details as Electron.MediaAccessPermissionRequest, tell, done)
      return
    }
    done(ALLOWED.has(permission))
    const what = ASKED[permission]
    const host = URL.canParse(details.requestingUrl) ? new URL(details.requestingUrl).host : ''
    if (!what || !host || told.has(host + permission)) return
    told.add(host + permission)
    tell({ type: 'notice', tone: 'info', text: `${host} asked for ${what}. Rêves does not allow that. Your normal browser can.` })
  })
  web.on('will-download', (_event, item) => followDownload(item, tell))
  web.setSpellCheckerEnabled(settings.spellcheckEnabled)
  const languages = settings.spellcheckLanguages.filter((l) => web.availableSpellCheckerLanguages.includes(l))
  if (languages.length > 0) web.setSpellCheckerLanguages(languages)
}

/** Lets the app's window show websites, each kept apart from the app and your files */
export function allowWebPages(win: BrowserWindow, getSettings: () => AppSettings, tell: (event: WebEvent) => void): void {
  win.webContents.on('will-attach-webview', (event, preferences, params) => {
    if (params.partition !== WEB_PARTITION || !isWebUrl(params.src)) {
      event.preventDefault()
      return
    }
    preferences.preload = path.join(__dirname, '../preload/webPage.js') // Only notices and fills logins
    preferences.nodeIntegration = false
    preferences.nodeIntegrationInSubFrames = false
    preferences.nodeIntegrationInWorker = false
    preferences.contextIsolation = true
    preferences.sandbox = true
    preferences.webSecurity = true
    preferences.allowRunningInsecureContent = false
    preferences.webviewTag = false
    preferences.plugins = true // Built-in PDF viewer
  })

  win.webContents.on('did-attach-webview', (_event, contents) => {
    const from = contents.id
    guardPage(contents)
    watchLogins(contents, win)
    contents.ipc.on(WORD_CHANNEL, (event, raw: unknown) => {
      const word = pickedWord.safeParse(raw)
      if (word.success && event.senderFrame === contents.mainFrame) tell({ type: 'word', from, word: word.data })
    })

    let opened: number[] = []
    contents.setWindowOpenHandler(({ url, disposition }) => {
      const now = Date.now()
      opened = opened.filter((at) => now - at < 3000)
      // A page that opens one after another is a nuisance
      if (isWebUrl(url) && opened.length < 4) {
        opened.push(now)
        tell({ type: 'open', from, url, background: disposition === 'background-tab' })
      } else if (/^mailto:/i.test(url)) void shell.openExternal(url).catch(() => {})
      return { action: 'deny' }
    })

    const guard = (event: Electron.Event<{ url: string; isMainFrame: boolean }>): void => {
      if (isWebUrl(event.url) || (!event.isMainFrame && /^(about|blob|data):/.test(event.url))) return
      event.preventDefault()
      if (/^mailto:/i.test(event.url)) void shell.openExternal(event.url).catch(() => {})
    }
    contents.on('will-frame-navigate', guard)
    contents.on('will-redirect', guard)

    contents.on('will-prevent-unload', (event) => {
      const leave = dialog.showMessageBoxSync(win, {
        type: 'question',
        message: 'Leave this page?',
        detail: 'Changes you made on it may not be saved.',
        buttons: ['Leave', 'Stay'],
        defaultId: 1,
        cancelId: 1
      })
      if (leave === 0) event.preventDefault()
    })

    // Keys that belong to the app also work while a page has the keyboard
    contents.on('before-input-event', (event, input) => {
      if (input.type !== 'keyDown' || input.meta) return
      const letter = /^[a-z]$/i.test(input.key) ? input.key.toUpperCase() : /^Digit\d$/.test(input.code) ? input.code[5] : input.key
      const keys = [input.control && 'Ctrl', input.alt && 'Alt', input.shift && 'Shift', letter].filter(Boolean).join('+')
      // AltGr types characters on many keyboards, and reports itself as Ctrl+Alt
      const typing = input.control && input.alt
      if (typing || (!APP_KEYS.test(keys) && !Object.values(getSettings().hotkeys ?? {}).includes(keys))) return
      event.preventDefault()
      tell({ type: 'key', from, key: { key: input.key, code: input.code, ctrl: input.control, alt: input.alt, shift: input.shift } })
    })

    contents.on('context-menu', (_e, params) => {
      const items: Electron.MenuItemConstructorOptions[] = []
      const group = (more: Array<Electron.MenuItemConstructorOptions | false>): void => {
        const shown = more.filter((m): m is Electron.MenuItemConstructorOptions => !!m)
        if (shown.length > 0) items.push(...(items.length > 0 ? [{ type: 'separator' as const }] : []), ...shown)
      }
      const text = params.selectionText.trim()
      group(params.dictionarySuggestions.slice(0, 5).map((word) => ({ label: word, click: () => contents.replaceMisspelling(word) })))
      group([
        isWebUrl(params.linkURL) && { label: 'Open link in new tab', click: () => tell({ type: 'open', from, url: params.linkURL, background: true }) },
        isWebUrl(params.linkURL) && { label: 'Open link in normal browser', click: () => void shell.openExternal(params.linkURL).catch(() => {}) },
        !!params.linkURL && { label: 'Copy link', click: () => clipboard.writeText(params.linkURL) }
      ])
      group([
        params.mediaType === 'image' && isWebUrl(params.srcURL) && { label: 'Save image as...', click: () => contents.downloadURL(params.srcURL) },
        params.mediaType === 'image' && { label: 'Copy image', click: () => contents.copyImageAt(params.x, params.y) }
      ])
      group([isLookable(text) && !params.isEditable && { label: 'Define', click: () => tell({ type: 'define', from, text }) }])
      group([
        !!text && !params.isEditable && { label: 'Add to note', click: () => tell({ type: 'quote', from, text: params.selectionText, newNote: false }) },
        !!text && !params.isEditable && { label: 'Add to new note', click: () => tell({ type: 'quote', from, text: params.selectionText, newNote: true }) }
      ])
      group([
        params.isEditable && { label: 'Cut', enabled: params.editFlags.canCut, click: () => contents.cut() },
        (params.isEditable || !!text) && { label: 'Copy', enabled: params.editFlags.canCopy, click: () => contents.copy() },
        params.isEditable && { label: 'Paste', enabled: params.editFlags.canPaste, click: () => contents.paste() }
      ])
      if (items.length === 0) {
        group([
          { label: 'Back', enabled: contents.navigationHistory.canGoBack(), click: () => contents.navigationHistory.goBack() },
          { label: 'Forward', enabled: contents.navigationHistory.canGoForward(), click: () => contents.navigationHistory.goForward() },
          { label: 'Reload', click: () => contents.reload() }
        ])
      }
      Menu.buildFromTemplate(items).popup({ window: win })
    })
  })
}

export const sendWebEvent =
  (getWindow: () => BrowserWindow | null) =>
  (event: WebEvent): void => {
    const win = getWindow()
    if (win && !win.isDestroyed()) win.webContents.send(IPC_CHANNELS.BROWSER_EVENT, event)
  }
