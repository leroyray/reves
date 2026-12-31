import { create } from 'zustand'
import { FLASHCARDS_HOST, type FlashcardCall, type FlashcardCalls } from '@shared/flashcards'
import { useAppStore } from '@/store/useAppStore'

export type FlashcardPage = { page: 'decks' } | { page: 'study'; deckId: number | null } | { page: 'browse'; deckId: number | null }

/** Kept while other tabs are open */
export const useFlashcards = create<{ workspaceId: string | null; view: FlashcardPage }>(() => ({ workspaceId: null, view: { page: 'decks' } }))

export function show(view: FlashcardPage): void {
  useFlashcards.setState({ workspaceId: useAppStore.getState().activeWorkspace?.id ?? null, view })
}

export async function call<K extends FlashcardCall>(name: K, ...args: Parameters<FlashcardCalls[K]>): Promise<ReturnType<FlashcardCalls[K]>> {
  const res = await window.reves.flashcards.call(name, ...args)
  if (!res.ok) throw new Error(res.error ?? 'Something went wrong.')
  return res.data as ReturnType<FlashcardCalls[K]>
}

export const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err))

export function complain(err: unknown): void {
  useAppStore.getState().notify(messageOf(err), 'error')
}

export const mediaBase = (workspaceId: string): string => `reves-file://${FLASHCARDS_HOST}/${encodeURIComponent(workspaceId)}/`

export const plural = (n: number, one: string, many = `${one}s`): string => `${n.toLocaleString()} ${n === 1 ? one : many}`

/** "French::Verbs" the way it is shown */
export const deckLabel = (name: string): string => name.split('::').join(' › ')
