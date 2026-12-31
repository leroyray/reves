import type { ExportChoice, FlashcardCall } from '@shared/flashcards'
import { Collection } from '../flashcards/collection'
import { addMedia, exportPackage, importPackage } from '../flashcards/package'

// Runs in its own process: reading a large deck would freeze the window

export interface FlashcardRequest {
  id: number
  dir: string
  call: FlashcardCall | 'import' | 'export' | 'addMedia'
  args: unknown[]
}
export type FlashcardReply = { id: number; data: unknown } | { id: number; error: string }

const { parentPort } = process
let collection: Collection | null = null
let resting: NodeJS.Timeout | undefined

async function run({ dir, call, args }: FlashcardRequest): Promise<unknown> {
  if (collection?.dir !== dir) {
    collection?.close()
    collection = new Collection(dir)
  }
  switch (call) {
    case 'import':
      return importPackage(collection, args[0] as string, args[1] as boolean)
    case 'export':
      return exportPackage(collection, args[0] as string, args[1] as ExportChoice)
    case 'addMedia':
      return addMedia(collection, args[0] as string, args[1] as string | Uint8Array)
    default:
      return (collection[call] as (...a: unknown[]) => unknown)(...args)
  }
}

// One at a time, in the order they came
let last: Promise<void> = Promise.resolve()
parentPort.on('message', ({ data }: { data: FlashcardRequest }) => {
  last = last.then(async () => {
    clearTimeout(resting)
    let reply: FlashcardReply
    try {
      reply = { id: data.id, data: await run(data) }
    } catch (err) {
      reply = { id: data.id, error: err instanceof Error ? err.message : String(err) }
    }
    parentPort.postMessage(reply)
    // Lets go of the file when nobody is studying
    resting = setTimeout(() => collection?.close(), 20_000)
  })
})
