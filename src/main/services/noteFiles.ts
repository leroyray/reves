import { createHash } from 'crypto'
import fs from 'fs/promises'
import path from 'path'

/** Windows treats "Note.md" and "note.md" as the same file */
const keyOf = (target: string): string => path.resolve(target).toLowerCase()
const hash = (text: string): string => createHash('sha1').update(text).digest('hex')

const queues = new Map<string, Promise<unknown>>()
/** What Rêves itself wrote last, for files that nothing else has changed since */
const written = new Map<string, string>()

/** Work on one file runs in turn, so a read never sees a file that is only half written */
function inTurn<T>(target: string, work: () => Promise<T>): Promise<T> {
  const key = keyOf(target)
  const turn = (queues.get(key) ?? Promise.resolve()).then(work, work)
  queues.set(key, turn)
  const done = (): void => {
    if (queues.get(key) === turn) queues.delete(key)
  }
  turn.then(done, done)
  return turn
}

async function read(target: string): Promise<string> {
  const text = await fs.readFile(target, 'utf-8')
  const last = written.get(keyOf(target))
  if (last && last !== hash(text)) written.delete(keyOf(target))
  return text
}

async function write(target: string, text: string): Promise<void> {
  await fs.writeFile(target, text, 'utf-8')
  written.set(keyOf(target), hash(text))
}

export const readText = (target: string): Promise<string> => inTurn(target, () => read(target))

export const writeText = (target: string, text: string): Promise<void> => inTurn(target, () => write(target, text))

/** Rewrites a file with nothing in between. True when that changed it. */
export const updateText = (target: string, change: (text: string) => string): Promise<boolean> =>
  inTurn(target, async () => {
    const before = await read(target)
    const after = change(before)
    if (after === before) return false
    await write(target, after)
    return true
  })

/** Whether this text was put in the file by Rêves, and not by another program */
export const isOwnText = (target: string, text: string): boolean => written.get(keyOf(target)) === hash(text)
