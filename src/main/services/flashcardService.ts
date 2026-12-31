import { utilityProcess, type UtilityProcess } from 'electron'
import { existsSync } from 'fs'
import path from 'path'
import { z } from 'zod'
import type { ExportChoice, FlashcardCall, ImportResult } from '@shared/flashcards'
import workerPath from '../workers/flashcards?modulePath'
import type { FlashcardReply, FlashcardRequest } from '../workers/flashcards'
import { decodedName } from '../flashcards/template'
import { serveLocalFile } from './mediaProtocol'
import { REVES_DIR_NAME } from './workspaceService'

const id = z.number().int()
const deck = id.nullable()
const name = z.string().max(500)
const limit = z.number().int().min(0).max(9999).nullable()
const days = z.number().int().min(1).max(36500)
const steps = z.array(z.number().positive().max(525600)).max(20)
const draft = z.object({ id: deck, typeId: id, deckId: id, fields: z.array(z.string().max(5_000_000)).max(200), tags: z.array(name).max(500) })
const preset = z.object({
  id, name: z.string().trim().min(1).max(200), newPerDay: z.number().int().min(0).max(9999), reviewsPerDay: z.number().int().min(0).max(9999), learningSteps: steps, relearningSteps: steps,
  graduatingInterval: days, easyInterval: days, maximumInterval: days, minimumInterval: days,
  startingEase: z.number().min(1.3).max(10), easyBonus: z.number().min(1).max(10), hardInterval: z.number().min(0.1).max(5), intervalModifier: z.number().min(0.01).max(100), lapseInterval: z.number().min(0).max(1),
  leechThreshold: z.number().int().min(0).max(9999), leechSuspend: z.boolean(), randomNewOrder: z.boolean(), newCards: z.enum(['mixed', 'after', 'before']), burySiblings: z.boolean(), autoplay: z.boolean(), replayQuestion: z.boolean()
})

const ARGS: Record<FlashcardCall, z.ZodTuple | z.ZodType<unknown[]>> = {
  overview: z.tuple([]),
  createDeck: z.tuple([name]),
  renameDeck: z.tuple([id, name]),
  deleteDeck: z.tuple([id]),
  collapseDeck: z.tuple([id, z.boolean()]),
  options: z.tuple([id]),
  saveOptions: z.tuple([id, id, z.array(preset).min(1).max(500), z.object({ newPerDay: limit, reviewsPerDay: limit, newToday: limit, reviewsToday: limit })]),
  study: z.tuple([deck]),
  answer: z.tuple([deck, id, z.number().int().min(1).max(4), z.number().int().min(0)]),
  undo: z.tuple([deck]),
  bury: z.tuple([deck, id]),
  suspend: z.tuple([z.array(id).max(10000), z.boolean(), z.boolean()]),
  noteTypes: z.tuple([]),
  note: z.tuple([id]),
  saveNote: z.tuple([draft]),
  isDuplicate: z.tuple([draft]),
  preview: z.tuple([draft]),
  deleteNotes: z.tuple([z.array(id).max(10000)]),
  moveCards: z.tuple([z.array(id).max(10000), id]),
  browse: z.tuple([deck, z.string().max(500), z.number().int().min(0)])
}

const folderOf = (root: string): string => path.join(root, REVES_DIR_NAME, 'flashcards')

let worker: UtilityProcess | null = null
let nextId = 0
const waiting = new Map<number, { resolve: (data: unknown) => void; reject: (err: Error) => void }>()

function ask(root: string, call: FlashcardRequest['call'], args: unknown[]): Promise<unknown> {
  if (!worker) {
    const started = utilityProcess.fork(workerPath, [], { serviceName: 'Rêves flashcards' })
    started.on('message', (reply: FlashcardReply) => {
      const asker = waiting.get(reply.id)
      waiting.delete(reply.id)
      if ('error' in reply) asker?.reject(new Error(reply.error))
      else asker?.resolve(reply.data)
    })
    started.on('exit', () => {
      if (worker !== started) return
      worker = null
      waiting.forEach((w) => w.reject(new Error('The flashcards stopped unexpectedly. Try again.')))
      waiting.clear()
    })
    worker = started
  }
  const request: FlashcardRequest = { id: ++nextId, dir: folderOf(root), call, args }
  return new Promise((resolve, reject) => {
    waiting.set(request.id, { resolve, reject })
    worker!.postMessage(request)
  })
}

/** "startingEase" as "starting ease". Presets are the third argument of saveOptions, and the limits the fourth. */
const optionName = ([argument, , option]: PropertyKey[]): string =>
  argument === 2 && option !== undefined ? String(option).replace(/[A-Z]/g, (c) => ` ${c.toLowerCase()}`) : 'limits'

export async function callFlashcards(root: string, call: unknown, args: unknown): Promise<unknown> {
  const known = z.enum(Object.keys(ARGS) as [FlashcardCall, ...FlashcardCall[]]).parse(call)
  const checked = ARGS[known].safeParse(args)
  if (!checked.success) throw new Error(known === 'saveOptions' ? `One of the options has a value that is not allowed (${optionName(checked.error.issues[0].path)}).` : 'This request is not valid.')
  return ask(root, known, checked.data as unknown[])
}

export const importDeck = (root: string, file: string, progress: boolean): Promise<ImportResult> => ask(root, 'import', [file, progress]) as Promise<ImportResult>

export const exportDeck = (root: string, file: string, choice: ExportChoice): Promise<{ notes: number; cards: number; missing: string[] }> =>
  ask(root, 'export', [file, choice]) as Promise<{ notes: number; cards: number; missing: string[] }>

export const addCardMedia = (root: string, fileName: string, source: string | Uint8Array): Promise<string> => ask(root, 'addMedia', [fileName, source]) as Promise<string>

/** The file behind a picture or sound of a card, or null for anything outside the media folder */
export function cardMediaPath(root: string, rawName: string): string | null {
  const wanted = rawName.normalize('NFC')
  if (!wanted || path.basename(wanted) !== wanted || wanted === '.' || wanted === '..' || /[/\\:\0]/.test(wanted)) return null
  return path.join(folderOf(root), 'media', wanted)
}

/** reves-file://flashcards/<workspace id>/<file name> */
export async function serveCardMedia(url: URL, request: Request, rootOf: (workspaceId: string) => string | undefined): Promise<Response> {
  const [workspaceId, ...rest] = url.pathname.slice(1).split('/')
  const root = rootOf(decodeURIComponent(workspaceId))
  const name = decodedName(rest.join('/'))
  // Some decks hold names that were encoded already
  for (const wanted of root ? [name, decodedName(name)] : []) {
    const file = cardMediaPath(root!, wanted)
    if (file && existsSync(file)) return serveLocalFile(file, request)
  }
  return new Response('Not found', { status: 404 })
}
