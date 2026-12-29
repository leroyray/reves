/** Saved logins for websites. Encrypted by Windows for this user, and only sent to the website they belong to. */
import { app, clipboard, safeStorage, type BrowserWindow, type WebContents, type WebFrameMain } from 'electron'
import { randomUUID } from 'crypto'
import fs from 'fs/promises'
import path from 'path'
import { z } from 'zod'
import { isWebUrl, type WebEvent } from '@shared/browser'
import { MAIN_TO_PAGE, PAGE_TO_MAIN, type LoginOffer, type PageOrder, type Passwords } from '@shared/passwords'

/* ---- The saved file ---- */

const site = z.string().max(300).refine((s) => isWebUrl(s) && new URL(s).origin === s)
const user = z.string().max(500)
const password = z.string().min(1).max(2000)
const schema = z.object({
  on: z.boolean(),
  never: z.array(site),
  logins: z.array(z.object({ id: z.string().min(1).max(100), site, user, password, used: z.number() }))
})
type Saved = z.infer<typeof schema>

const EMPTY: Saved = { on: true, never: [], logins: [] }
const file = (): string => path.join(app.getPath('userData'), 'passwords.bin')

let saved: Saved = EMPTY
let damaged = false
let loading: Promise<void> | null = null

/** A file that cannot be read is set aside, never overwritten */
async function read(): Promise<void> {
  let raw: Buffer
  try {
    raw = await fs.readFile(file())
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return
    throw err
  }
  // Not the file's fault, so it stays where it is
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Windows cannot decrypt your passwords right now.')
  try {
    saved = schema.parse(JSON.parse(safeStorage.decryptString(raw)))
  } catch {
    await fs.rename(file(), `${file()}.damaged-${Date.now()}`)
    damaged = true
  }
}
function load(): Promise<void> {
  loading ??= read().catch((err) => {
    loading = null
    throw err
  })
  return loading
}

let writing: Promise<unknown> = Promise.resolve()
/** One change at a time. Nothing counts as changed until it is on disk. */
function change(edit: (now: Saved) => Saved): Promise<void> {
  const write = async (): Promise<void> => {
    await load()
    const next = schema.parse(edit(saved))
    if (!safeStorage.isEncryptionAvailable()) throw new Error('Windows cannot encrypt passwords right now, so nothing was saved.')
    await fs.writeFile(`${file()}.tmp`, safeStorage.encryptString(JSON.stringify(next)))
    await fs.rename(`${file()}.tmp`, file())
    saved = next
    tell({ type: 'passwords', passwords: overview() })
  }
  const done = writing.then(write, write)
  writing = done.catch(() => {})
  return done
}

const overview = (): Passwords => ({
  on: saved.on,
  never: saved.never,
  damaged,
  logins: saved.logins
    .map(({ id, site, user }) => ({ id, site, user }))
    .sort((a, b) => new URL(a.site).host.localeCompare(new URL(b.site).host) || a.user.localeCompare(b.user))
})

const find = (id: string): Saved['logins'][number] => {
  const found = saved.logins.find((l) => l.id === id)
  if (!found) throw new Error('That login no longer exists.')
  return found
}

/* ---- For Settings ---- */

export async function listPasswords(): Promise<Passwords> {
  await load()
  return overview()
}

export const switchPasswords = (on: boolean): Promise<void> => change((now) => ({ ...now, on }))
export const removeLogin = (id: string): Promise<void> => change((now) => ({ ...now, logins: now.logins.filter((l) => l.id !== id) }))
export const allowSaving = (origin: string): Promise<void> => change((now) => ({ ...now, never: now.never.filter((s) => s !== origin) }))

export function editLogin(id: string, to: { user: string; password?: string }): Promise<void> {
  return change((now) => {
    const { site } = find(id)
    if (now.logins.some((l) => l.id !== id && l.site === site && l.user === to.user)) throw new Error('This website already has a login with that user name.')
    return { ...now, logins: now.logins.map((l) => (l.id === id ? { ...l, user: to.user, password: to.password || l.password } : l)) }
  })
}

export async function revealPassword(id: string): Promise<string> {
  await load()
  return find(id).password
}

/** Taken off the clipboard after a minute, unless something else was copied */
export async function copyPassword(id: string): Promise<void> {
  await load()
  const { password } = find(id)
  await clipboard.writeText(password)
  const clear = async (): Promise<void> => {
    if ((await clipboard.readText()) === password) await clipboard.clear()
  }
  setTimeout(() => void clear().catch(() => {}), 60_000)
}

/* ---- Web pages ---- */

let tell: (event: WebEvent) => void = () => {}
export function setUpPasswords(send: (event: WebEvent) => void): void {
  tell = send
  load().catch((err) => tell({ type: 'notice', tone: 'error', text: err instanceof Error ? err.message : 'Your passwords could not be read.' }))
}

interface Used {
  site: string
  user: string
  password: string
  changed: boolean
  at: number
}
interface Page {
  contents: WebContents
  /** The part of the page that asked for a login */
  frame: WebFrameMain | null
  /** The name given on the page before the one for the password */
  name: Used | null
  /** Sent to the website, but maybe refused by it */
  used: Used | null
  offer: (LoginOffer & Used) | null
}
const pages = new Map<number, Page>()
const FRESH = 5 * 60_000
let lastOffer = 0

const pageField = z.object({ x: z.number(), y: z.number(), width: z.number(), height: z.number() })
const messageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('field'), field: pageField }),
  z.object({ type: z.literal('close') }),
  z.object({ type: z.literal('key'), key: z.enum(['next', 'previous', 'pick']) }),
  z.object({ type: z.literal('used'), user, password: z.string().max(2000), changed: z.boolean() }),
  z.object({ type: z.literal('settled'), asking: z.boolean() })
])

function propose(page: Page): void {
  const { used } = page
  page.used = null
  if (!used || Date.now() - used.at > FRESH || saved.never.includes(used.site)) return
  const here = saved.logins.filter((l) => l.site === used.site)
  const same = here.find((l) => l.user === used.user)
  if (same?.password === used.password) return
  // Without a name it cannot be told apart from a login that has the same password
  if (!used.user && here.some((l) => l.password === used.password)) return
  page.offer = { ...used, id: ++lastOffer, kind: same ? 'update' : 'new' }
  const { id, site, user, kind } = page.offer
  tell({ type: 'offer', from: page.contents.id, offer: { id, site, user, kind } })
}

function withdraw(page: Page): void {
  if (!page.offer) return
  page.offer = null
  if (!page.contents.isDestroyed()) tell({ type: 'offer', from: page.contents.id, offer: null })
}

/** Follows the logins on a web page */
export function watchLogins(contents: WebContents, win: BrowserWindow): void {
  const from = contents.id
  const page: Page = { contents, frame: null, name: null, used: null, offer: null }
  pages.set(from, page)
  contents.once('destroyed', () => pages.delete(from))
  const closeMenu = (): void => {
    page.frame = null
    tell({ type: 'logins', from, menu: null })
  }
  contents.on('did-start-navigation', (e) => e.isMainFrame && !e.isSameDocument && closeMenu())
  contents.on('zoom-changed', closeMenu)

  contents.ipc.on(PAGE_TO_MAIN, (event, raw: unknown) => {
    const frame = event.senderFrame
    const parsed = messageSchema.safeParse(raw)
    if (!saved.on || !parsed.success || !frame || frame !== contents.mainFrame || !isWebUrl(frame.url)) return
    const message = parsed.data
    // The browser's word for where this comes from, not the page's
    const here = frame.origin

    if (message.type === 'field') {
      const logins = saved.logins.filter((l) => l.site === here).sort((a, b) => b.used - a.used)
      frame.send(MAIN_TO_PAGE, { type: 'open', open: logins.length > 0 } satisfies PageOrder)
      if (logins.length === 0) return
      page.frame = frame
      const zoom = contents.getZoomFactor() / win.webContents.getZoomFactor()
      const { x, y, width, height } = message.field
      tell({
        type: 'logins',
        from,
        menu: { field: { x: x * zoom, y: y * zoom, width: width * zoom, height: height * zoom }, logins: logins.map(({ id, site, user }) => ({ id, site, user })) }
      })
    } else if (message.type === 'close') closeMenu()
    else if (message.type === 'key') tell({ type: 'login-key', from, key: message.key })
    else if (message.type === 'used') {
      const now = { site: here, user: message.user, password: message.password, changed: message.changed, at: Date.now() }
      if (!now.password) {
        page.name = now
        return
      }
      const before = page.name
      if (!now.user && before?.site === here && now.at - before.at < FRESH) now.user = before.user
      page.name = null
      withdraw(page)
      page.used = now
    } else if (page.used) {
      // Asking again means that the login was refused. A page for changing the password may just stay.
      if (message.asking && !page.used.changed) page.used = null
      else propose(page)
    } else if (message.asking && page.offer?.site === here && !page.offer.changed && Date.now() - page.offer.at < 15_000) withdraw(page)
  })
}

/** Fills in the login that the user picked, if the page is still on the website it belongs to */
export async function fillLogin(from: number, id: string): Promise<void> {
  const page = pages.get(from)
  const { site, user, password } = find(id)
  const frame = page?.frame
  if (!page || page.contents.isDestroyed() || !frame || frame.isDestroyed() || frame !== page.contents.mainFrame || frame.origin !== site) {
    throw new Error('The page changed, so nothing was filled in. Click the field again.')
  }
  page.contents.focus()
  frame.send(MAIN_TO_PAGE, { type: 'fill', site, user, password } satisfies PageOrder)
  await change((now) => ({ ...now, logins: now.logins.map((l) => (l.id === id ? { ...l, used: Date.now() } : l)) }))
}

export async function answerOffer(id: number, answer: 'save' | 'never' | 'no'): Promise<void> {
  const page = [...pages.values()].find((p) => p.offer?.id === id)
  const offer = page?.offer
  if (!page || !offer) throw new Error('That login is no longer there. Sign in again to save it.')
  if (answer === 'save') {
    await change((now) => {
      const login = { id: randomUUID() as string, site: offer.site, user: offer.user, password: offer.password, used: Date.now() }
      const same = now.logins.find((l) => l.site === offer.site && l.user === offer.user)
      return { ...now, logins: same ? now.logins.map((l) => (l === same ? { ...login, id: l.id } : l)) : [...now.logins, login] }
    })
  } else if (answer === 'never') await change((now) => ({ ...now, never: [...new Set([...now.never, offer.site])] }))
  if (page.offer === offer) page.offer = null
}
