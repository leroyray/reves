import { create } from 'zustand'
import type { SongNote } from '@shared/music'
import { parseBase, queryBase } from '@/modules/base/baseModel'
import { useAppStore } from '@/store/useAppStore'

/** One view of a .base file that lists songs */
export interface SongSource {
  id: string
  label: string
  /** Paths of the listed notes, in the order of the base */
  notes: string[]
}

interface Library {
  songs: Map<string, SongNote>
  sources: SongSource[]
  status: 'idle' | 'ready' | 'error'
  /** Loads once. Later changes in the vault are picked up on their own. */
  ensure: () => Promise<void>
}

export const songKey = (path: string): string => path.replace(/\//g, '\\').toLowerCase()

let loading: Promise<void> | null = null

async function load(): Promise<void> {
  const root = useAppStore.getState().activeWorkspace?.path
  if (!root) {
    useLibrary.setState({ songs: new Map(), sources: [], status: 'idle' })
    return
  }
  try {
    const [listed, all] = await Promise.all([window.reves.index.listSongs(), window.reves.index.listFiles()])
    if (!listed.data || !all.data) throw new Error(listed.error ?? all.error)
    const files = all.data
    const songs = new Map(listed.data.map((s) => [songKey(s.path), s]))
    const sources: SongSource[] = []
    for (const file of files.filter((f) => f.ext.toLowerCase() === 'base')) {
      const text = (await window.reves.fs.readFileText(file.path)).data
      if (!text) continue
      try {
        const base = parseBase(text)
        base.views.forEach((view, i) => {
          const notes = queryBase(base, view, files).map((f) => f.path)
          const playable = notes.filter((n) => songs.has(songKey(n)))
          // A base of all notes is not a song list just because some notes hold audio
          if (playable.length === 0 || playable.length < notes.length / 2) return
          sources.push({
            id: `${file.path}#${i}`,
            label: base.views.length > 1 ? `${file.stem}: ${view.name}` : file.stem,
            notes: playable
          })
        })
      } catch {
        // A base that cannot be read shows its own error when opened
      }
    }
    sources.sort((a, b) => b.notes.length - a.notes.length)
    // The workspace may have changed while this was loading
    if (useAppStore.getState().activeWorkspace?.path === root) {
      useLibrary.setState({ songs, sources, status: 'ready' })
    }
  } catch {
    useLibrary.setState({ status: 'error' })
  }
}

export const useLibrary = create<Library>((_set, get) => ({
  songs: new Map(),
  sources: [],
  status: 'idle',
  ensure: () => {
    if (get().status === 'ready') return Promise.resolve()
    loading ??= load().finally(() => (loading = null))
    return loading
  }
}))

let timer: ReturnType<typeof setTimeout> | undefined
useAppStore.subscribe((state, previous) => {
  if (state.activeWorkspace?.path !== previous.activeWorkspace?.path) {
    useLibrary.setState({ songs: new Map(), sources: [], status: 'idle' })
  } else if (state.indexRevision !== previous.indexRevision) {
    // The first index may finish after an early request, so this also loads what was missing then
    clearTimeout(timer)
    timer = setTimeout(() => void load(), 400)
  }
})
