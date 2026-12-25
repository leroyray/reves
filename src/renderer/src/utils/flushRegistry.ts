/** Pending writes that must finish before the window closes. */
const flushers = new Set<() => Promise<void>>()

export function registerFlusher(fn: () => Promise<void>): () => void {
  flushers.add(fn)
  return () => flushers.delete(fn)
}

export async function flushAll(): Promise<void> {
  await Promise.allSettled(Array.from(flushers, (fn) => fn()))
}
