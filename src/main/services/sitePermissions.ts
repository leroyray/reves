/** Which websites may use the camera and the microphone. Nothing is allowed until the user says so. */
import { app, type WebContents } from 'electron'
import fs from 'fs/promises'
import path from 'path'
import { z } from 'zod'
import { isWebUrl, type Sense, type SiteChoices, type WebEvent } from '@shared/browser'

const choice = z.enum(['allow', 'block'])
const schema = z.record(z.string().max(300), z.object({ camera: choice.optional(), microphone: choice.optional() }))
const file = (): string => path.join(app.getPath('userData'), 'browser-sites.json')

let sites: SiteChoices = {}

export async function loadSites(): Promise<void> {
  try {
    sites = schema.parse(JSON.parse(await fs.readFile(file(), 'utf-8')))
  } catch {
    sites = {} // Missing or damaged: every website asks again
  }
}

let writing: Promise<void> = Promise.resolve()
function change(next: SiteChoices): Promise<void> {
  sites = next
  const write = async (): Promise<void> => {
    await fs.writeFile(`${file()}.tmp`, JSON.stringify(sites, null, 2), 'utf-8')
    await fs.rename(`${file()}.tmp`, file())
  }
  writing = writing.then(write, write)
  return writing
}

export const listSites = (): SiteChoices => sites

/** Changes what one website may use. `null` makes it ask again. */
export async function setSite(origin: string, senses: Sense[], to: 'allow' | 'block' | null): Promise<void> {
  if (!isWebUrl(origin)) throw new Error('That is not a website.')
  const { [origin]: before, ...others } = sites
  const now = { ...before }
  for (const sense of senses) {
    if (to) now[sense] = to
    else delete now[sense]
  }
  await change(Object.keys(now).length > 0 ? { ...others, [origin]: now } : others)
}

export const forgetSites = (): Promise<void> => change({})

/** Whoever asks is judged by its own address. What a page embeds, such as an ad, cannot ask in the page's name. */
const siteOf = (address: string | undefined): string | null => (address && isWebUrl(address) ? new URL(address).origin : null)

export function mayUse(address: string, details: Electron.PermissionCheckHandlerHandlerDetails): boolean {
  const site = siteOf(address)
  if (!site) return false
  const { camera, microphone } = sites[site] ?? {}
  const { mediaType, securityOrigin } = details
  // Only wants to know whether asking makes sense. "No" would keep video calls from ever asking.
  if (!securityOrigin) return (mediaType !== 'audio' && camera !== 'block') || (mediaType !== 'video' && microphone !== 'block')
  if (mediaType === 'video') return camera === 'allow'
  if (mediaType === 'audio') return microphone === 'allow'
  return camera === 'allow' && microphone === 'allow'
}

interface Question {
  id: number
  site: string
  senses: Sense[]
  answers: Array<(allowed: boolean) => void>
}
/** By page */
const waiting = new Map<number, Question>()
const watched = new WeakSet<WebContents>()
let lastId = 0

/** Answers a website that wants the camera or microphone, asking the user when that is still open */
export function requestSenses(contents: WebContents, details: Electron.MediaAccessPermissionRequest, tell: (event: WebEvent) => void, answer: (allowed: boolean) => void): void {
  const site = siteOf(details.securityOrigin)
  const mediaTypes: string[] = details.mediaTypes ?? []
  const wanted: Sense[] = []
  if (mediaTypes.includes('video')) wanted.push('camera')
  if (mediaTypes.includes('audio')) wanted.push('microphone')
  if (!site || wanted.length === 0) return answer(false)
  const set = sites[site] ?? {}
  if (wanted.some((s) => set[s] === 'block')) return answer(false)
  if (wanted.every((s) => set[s] === 'allow')) return answer(true)

  const from = contents.id
  const before = waiting.get(from)
  const open = before?.site === site ? before : null
  if (before && !open) before.answers.forEach((a) => a(false))
  // A new number for every change, so that an answer always belongs to the question that was shown
  const question: Question = {
    id: ++lastId,
    site,
    senses: [...new Set([...(open?.senses ?? []), ...wanted.filter((s) => !set[s])])],
    answers: [...(open?.answers ?? []), answer]
  }
  waiting.set(from, question)
  tell({ type: 'ask', from, ask: { id: question.id, site, senses: question.senses } })

  if (watched.has(contents)) return
  watched.add(contents)
  const drop = (): void => {
    waiting.get(from)?.answers.forEach((a) => a(false))
    if (waiting.delete(from) && !contents.isDestroyed()) tell({ type: 'ask', from, ask: null })
  }
  contents.on('did-navigate', drop)
  contents.on('render-process-gone', drop)
  contents.once('destroyed', drop)
}

/** `null` leaves it open: refused now, asked again next time */
export async function answerSite(id: number, to: 'allow' | 'block' | null): Promise<void> {
  const found = [...waiting].find(([, q]) => q.id === id)
  if (!found) return
  const [from, question] = found
  waiting.delete(from)
  const saved = to ? setSite(question.site, question.senses, to) : null
  question.answers.forEach((a) => a(to === 'allow'))
  await saved
}
