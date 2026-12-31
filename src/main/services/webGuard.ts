/** Ad blocking and the proxy. Both cover the browser's web pages and nothing else in the app. */
import { FiltersEngine, Request } from '@ghostery/adblocker'
import { app, net, safeStorage, session, utilityProcess, type WebContents } from 'electron'
import fs from 'fs/promises'
import path from 'path'
import { z } from 'zod'
import { isWebUrl, siteName, WEB_PARTITION, type GuardChange, type ProxyState, type WebEvent, type WebGuard } from '@shared/browser'
import blocklistPath from '../workers/blocklist?modulePath'

type Tell = (event: WebEvent) => void
let tell: Tell = () => {}
const web = (): Electron.Session => session.fromPartition(WEB_PARTITION)

/* ---- Saved choices ---- */

const host = z.string().trim().max(253).regex(/^([a-z0-9]([a-z0-9_-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9_-]*[a-z0-9])?)*|\[[0-9a-f:.]+\])$/i, 'Enter only the server name, such as proxy.example.com.')
const proxySchema = z.object({
  on: z.boolean(),
  kind: z.enum(['https', 'http', 'socks5']),
  host: host.or(z.literal('')),
  port: z.number().int().min(1, 'The port is a number from 1 to 65535.').max(65535, 'The port is a number from 1 to 65535.'),
  user: z.string().max(500)
})
const savedSchema = z.object({
  blockAds: z.boolean(),
  /** Websites where ads are not blocked */
  allowed: z.array(z.string().max(300)).max(5000),
  /** The password is encrypted by Windows, for this user only */
  proxy: proxySchema.extend({ secret: z.string().max(10_000) })
})
type Saved = z.infer<typeof savedSchema>
const changeSchema = z
  .object({
    blockAds: z.boolean(),
    site: z.object({ name: z.string().min(1).max(300), block: z.boolean() }),
    blockEverywhere: z.literal(true),
    proxy: proxySchema.omit({ on: true }).extend({ password: z.string().max(1000).optional() }),
    proxyOn: z.boolean()
  })
  .partial()
  .strict()

let saved: Saved = { blockAds: true, allowed: [], proxy: { on: false, kind: 'https', host: '', port: 443, user: '', secret: '' } }
let damaged = false
const file = (): string => path.join(app.getPath('userData'), 'browser-guard.json')

/**
 * A proxy that is on without a server: its settings were lost. Pages stay closed until the user sets
 * it up again or switches it off, as they could otherwise go around a proxy that was in use.
 */
const isLost = (): boolean => saved.proxy.on && !saved.proxy.host
/** Nothing answers here */
const NOWHERE = 'http://127.0.0.1:1'

let writing: Promise<void> = Promise.resolve()
function save(): Promise<void> {
  const text = JSON.stringify(saved, null, 2)
  const write = async (): Promise<void> => {
    await fs.writeFile(`${file()}.tmp`, text, 'utf-8')
    await fs.rename(`${file()}.tmp`, file())
  }
  writing = writing.then(write, write)
  return writing
}

export function guardState(): WebGuard {
  const { secret, ...proxy } = saved.proxy
  return { blockAds: saved.blockAds, allowed: saved.allowed, lists, proxy: { ...proxy, hasPassword: secret !== '', state: proxyState }, damaged }
}
const report = (): void => tell({ type: 'guard', guard: guardState() })

export async function changeGuard(input: unknown): Promise<WebGuard> {
  const result = changeSchema.safeParse(input)
  if (!result.success) throw new Error(result.error.issues[0].message)
  const change: GuardChange = result.data
  let { blockAds, allowed, proxy } = saved
  if (change.blockAds !== undefined) blockAds = change.blockAds
  if (change.blockEverywhere) allowed = []
  if (change.site) {
    const { name, block } = change.site
    allowed = allowed.filter((s) => s !== name)
    if (!block) allowed = [...allowed, name]
  }
  if (change.proxy) {
    const { password, ...next } = change.proxy
    const isSameServer = next.host === proxy.host && next.port === proxy.port && next.kind === proxy.kind
    // A saved password never goes to a different server than the one it was entered for
    let secret = isSameServer && next.user === proxy.user ? proxy.secret : ''
    if (password) {
      if (!safeStorage.isEncryptionAvailable()) throw new Error('Windows cannot encrypt the password right now, so it was not saved.')
      secret = safeStorage.encryptString(password).toString('base64')
    }
    proxy = { ...next, on: proxy.on && next.host !== '', secret: next.user && next.kind !== 'socks5' ? secret : '' }
  }
  if (change.proxyOn !== undefined) {
    if (change.proxyOn && !proxy.host) throw new Error('Enter the proxy server first.')
    proxy = { ...proxy, on: change.proxyOn }
  }
  const isNewProxy = proxy !== saved.proxy
  const isNewlyOn = blockAds && !saved.blockAds
  saved = { blockAds, allowed, proxy }
  await save()
  if (isNewProxy) await applyProxy()
  if (isNewlyOn) void prepareLists()
  report()
  return guardState()
}

/* ---- Proxy ---- */

let proxyState: ProxyState = 'off'
let checks = 0

/** Every page goes through the proxy. When it fails, pages fail too: nothing falls back to a direct connection. */
async function applyProxy(): Promise<void> {
  const { on, kind, host, port } = saved.proxy
  proxyState = isLost() ? 'lost' : on ? 'checking' : 'off'
  await web().setProxy(on ? { mode: 'fixed_servers', proxyRules: isLost() ? NOWHERE : `${kind}://${host}:${port}` } : { mode: 'system' })
  await web().clearAuthCache()
  tried.clear()
  // Connections made before would keep going around it
  await web().closeAllConnections()
  for (const contents of pages) shieldAddress(contents)
  if (on && !isLost()) void checkProxy()
  else checks++
}

/** Video calls otherwise connect directly, and tell websites the address the proxy hides */
const shieldAddress = (contents: WebContents): void =>
  contents.setWebRTCIPHandlingPolicy(saved.proxy.on ? 'disable_non_proxied_udp' : 'default')

export async function checkProxy(): Promise<WebGuard> {
  if (!saved.proxy.on || isLost()) return guardState()
  const check = ++checks
  proxyState = 'checking'
  report()
  const result = await get('https://example.com/', 15_000).then(
    () => 'working' as const,
    (err: Error) => (/407|AUTH|TUNNEL/.test(err.message) ? ('refused' as const) : ('failed' as const))
  )
  if (check === checks) {
    proxyState = result
    report()
  }
  return guardState()
}

/** When a page was last given the login. A wrong password would otherwise be asked for without end. */
const tried = new Map<string, number>()

function proxyLogin(info: Electron.AuthInfo): [string, string] | null {
  const { on, host, port, user, secret } = saved.proxy
  if (!on || !info.isProxy || !user || info.host.toLowerCase() !== host.toLowerCase() || info.port !== port) return null
  try {
    return [user, secret ? safeStorage.decryptString(Buffer.from(secret, 'base64')) : '']
  } catch {
    return null
  }
}

/** Loads an address the way pages are loaded, so through the proxy when that is on */
function get(url: string, timeout: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const request = net.request({ url, session: web(), credentials: 'omit', cache: 'no-store' })
    const timer = setTimeout(() => {
      request.abort()
      reject(new Error('No answer'))
    }, timeout)
    const fail = (err: Error): void => {
      clearTimeout(timer)
      reject(err)
    }
    let tried = false
    request.on('login', (info, answer) => {
      const login = tried ? null : proxyLogin(info)
      tried = true
      if (login) answer(...login)
      else answer()
    })
    request.on('error', fail)
    request.on('response', (response) => {
      const parts: Buffer[] = []
      response.on('data', (part) => parts.push(part))
      response.on('error', fail)
      response.on('aborted', () => fail(new Error('The connection was lost')))
      response.on('end', () => {
        clearTimeout(timer)
        if (response.statusCode === 200) resolve(Buffer.concat(parts).toString('utf-8'))
        else reject(new Error(`Answer ${response.statusCode}`))
      })
    })
    request.end()
  })
}

/* ---- Blocklists ---- */

const LISTS = ['https://easylist.to/easylist/easylist.txt', 'https://easylist.to/easylist/easyprivacy.txt']
const DAY = 24 * 3600e3
/** The lists ask to be loaded again after this long */
const MAX_AGE = 4 * DAY

let engine: FiltersEngine | null = null
let lists: WebGuard['lists'] = { state: 'none', updated: null }
const engineFile = (): string => path.join(app.getPath('userData'), 'blocklist.bin')

function build(text: string): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const worker = utilityProcess.fork(blocklistPath)
    const timer = setTimeout(() => worker.kill(), 60_000)
    worker.once('message', (data: Uint8Array) => {
      resolve(data)
      worker.kill()
    })
    worker.once('exit', () => {
      clearTimeout(timer)
      reject(new Error('The blocklists could not be read.'))
    })
    worker.postMessage(text)
  })
}

let updating: Promise<void> | null = null
/** On failure the lists from before stay in use */
export function updateLists(): Promise<void> {
  updating ??= (async () => {
    lists = { ...lists, state: 'loading' }
    report()
    try {
      const texts = await Promise.all(LISTS.map((url) => get(url, 60_000)))
      // A sign-in or error page instead of a list would leave nothing blocked
      if (texts.some((t) => !/^\[Adblock/i.test(t) || t.length < 100_000)) throw new Error('The blocklists did not arrive in full.')
      const data = await build(texts.join('\n'))
      engine = FiltersEngine.deserialize(new Uint8Array(data))
      await fs.writeFile(`${engineFile()}.tmp`, data)
      await fs.rename(`${engineFile()}.tmp`, engineFile())
      lists = { state: 'ready', updated: Date.now() }
    } catch (err) {
      lists = { ...lists, state: 'failed' }
      throw err
    } finally {
      updating = null
      report()
    }
  })()
  return updating
}

/** Uses the lists kept from last time at once, and loads new ones when those are old */
async function prepareLists(): Promise<void> {
  if (!engine) {
    try {
      const [data, { mtimeMs }] = await Promise.all([fs.readFile(engineFile()), fs.stat(engineFile())])
      engine = FiltersEngine.deserialize(new Uint8Array(data))
      lists = { state: 'ready', updated: mtimeMs }
      report()
    } catch {
      engine = null // None yet, or from another version of the engine
    }
  }
  if (lists.updated === null || Date.now() - lists.updated > MAX_AGE) await updateLists().catch(() => {})
}

/* ---- Blocking ---- */

/** The pages that are open, with how much was blocked on each */
const pages = new Set<WebContents>()
const counts = new Map<number, number>()
const telling = new Set<number>()

const blocksOn = (pageUrl: string): boolean => saved.blockAds && isWebUrl(pageUrl) && !saved.allowed.includes(siteName(pageUrl))

function count(id: number): void {
  counts.set(id, (counts.get(id) ?? 0) + 1)
  if (telling.has(id)) return
  telling.add(id)
  setTimeout(() => {
    telling.delete(id)
    if (counts.has(id)) tell({ type: 'blocked', from: id, count: counts.get(id)! })
  }, 300)
}

function judge(details: Electron.OnBeforeRequestListenerDetails): Electron.CallbackResponse {
  if (!engine || details.resourceType === 'mainFrame') return {}
  const contents = details.webContents
  // Work a page does in the background names only the page it belongs to
  const page = contents && !contents.isDestroyed() ? contents.getURL() : details.referrer
  if (!blocksOn(page)) return {}
  const { match } = engine.match(
    Request.fromRawDetails({ url: details.url, type: details.resourceType, sourceUrl: details.referrer || page })
  )
  if (!match) return {}
  if (contents) {
    count(contents.id)
    if (details.resourceType === 'subFrame' || details.resourceType === 'image') hideBox(contents, details.url)
  }
  return { cancel: true }
}

const boxes = new Map<number, string[]>()
/** A blocked frame or picture would leave an empty box */
function hideBox(contents: WebContents, url: string): void {
  const { id } = contents
  const waiting = boxes.get(id)
  const names = [url, url.replace(/^https?:/, '')].map((src) => `:is(iframe, img)[src=${JSON.stringify(src)}]`)
  if (waiting) {
    waiting.push(...names)
    return
  }
  boxes.set(id, names)
  setTimeout(() => {
    const all = boxes.get(id) ?? []
    boxes.delete(id)
    if (!contents.isDestroyed()) void contents.insertCSS(`${all.join(',')} { display: none !important; }`, { cssOrigin: 'user' }).catch(() => {})
  }, 200)
}

const HIDE_WORLD = 998
/** Answers with the names used in the page that were not seen before, as soon as there are any */
const NEW_NAMES = `(async () => {
  const seen = (globalThis.seen ??= new Set())
  for (;;) {
    const classes = [], ids = []
    for (const e of document.querySelectorAll('[class],[id]')) {
      // Not e.id: in a form with a field called "id", that is the field
      const id = e.getAttribute('id')
      if (id && !seen.has('#' + id)) { seen.add('#' + id); ids.push(id) }
      for (const c of e.classList) if (!seen.has(c)) { seen.add(c); classes.push(c) }
    }
    if (classes.length || ids.length) return { classes, ids }
    await new Promise((done) => {
      const watch = new MutationObserver(() => { watch.disconnect(); setTimeout(done, 700) })
      watch.observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'id'] })
    })
  }
})()`
const namesSchema = z.object({ classes: z.array(z.string()), ids: z.array(z.string()) })

/** Hides the empty boxes and the ads that come from the website itself */
function hideAds(contents: WebContents): void {
  let visit = 0
  const add = async (names?: z.infer<typeof namesSchema>): Promise<void> => {
    const url = contents.getURL()
    if (!engine || !blocksOn(url)) return
    const { hostname } = new URL(url)
    const { domain } = Request.fromRawDetails({ url, type: 'mainFrame' })
    const first = !names
    const { styles } = engine.getCosmeticsFilters({
      url, hostname, domain, ...names,
      getBaseRules: first, getRulesFromHostname: first, getRulesFromDOM: !first, getInjectionRules: false, getExtendedRules: false
    })
    // Above the website's own styles, so that it cannot bring them back
    if (styles) await contents.insertCSS(styles, { cssOrigin: 'user' })
  }
  contents.on('did-navigate', () => {
    visit++
    counts.set(contents.id, 0)
    tell({ type: 'blocked', from: contents.id, count: 0 })
    void add().catch(() => {})
  })
  // What was blocked before the page could be shown has not reached the toolbar yet
  contents.on('did-stop-loading', () => tell({ type: 'blocked', from: contents.id, count: counts.get(contents.id) ?? 0 }))
  contents.on('dom-ready', () => {
    const now = visit
    void (async () => {
      while (now === visit && !contents.isDestroyed() && engine && blocksOn(contents.getURL())) {
        const names = namesSchema.parse(await contents.executeJavaScriptInIsolatedWorld(HIDE_WORLD, [{ code: NEW_NAMES }]))
        if (now === visit) await add(names)
      }
    })().catch(() => {}) // The page was closed or left
  })
}

/** For each web page, as it opens */
export function guardPage(contents: WebContents): void {
  pages.add(contents)
  shieldAddress(contents)
  hideAds(contents)
  contents.on('did-fail-load', (_e, _code, reason, _url, isMainFrame) => {
    if (isMainFrame && proxyState === 'working' && /PROXY|TUNNEL|SOCKS/.test(reason)) void checkProxy()
  })
  const { id } = contents
  contents.once('destroyed', () => {
    pages.delete(contents)
    counts.delete(id)
  })
}

/** The proxy from a damaged file, when that part of it is still whole */
function readProxy(text: string): Saved['proxy'] | null {
  try {
    return savedSchema.shape.proxy.parse((JSON.parse(text) as Partial<Saved>).proxy)
  } catch {
    return null
  }
}

/** Finished before the window opens, so that no page loads around the proxy */
export async function setUpGuard(send: Tell): Promise<void> {
  tell = send
  const text = await fs.readFile(file(), 'utf-8').catch((err: NodeJS.ErrnoException) => (err.code === 'ENOENT' ? null : ''))
  if (text !== null) {
    try {
      saved = savedSchema.parse(JSON.parse(text))
    } catch {
      damaged = true
      saved = { ...saved, proxy: readProxy(text) ?? { ...saved.proxy, on: true } }
      // Saved at once: after a restart, a missing file would mean that there never was a proxy
      await fs.copyFile(file(), `${file()}.damaged-${Date.now()}`).then(save).catch(() => {})
    }
  }
  web().webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] }, (details, done) => {
    try {
      done(judge(details))
    } catch {
      done({})
    }
  })

  app.on('login', (event, contents, details, info, answer) => {
    const login = proxyLogin(info)
    if (!login) return
    event.preventDefault()
    const now = Date.now()
    const key = `${contents?.id ?? ''} ${details.url}`
    const isRepeat = now - (tried.get(key) ?? 0) < 5000
    if (tried.size > 500) tried.clear()
    tried.set(key, now)
    if (isRepeat) answer()
    else answer(...login)
  })

  if (saved.proxy.on) await applyProxy()
  if (saved.blockAds) void prepareLists()
  setInterval(() => saved.blockAds && void prepareLists(), DAY / 48)
}
