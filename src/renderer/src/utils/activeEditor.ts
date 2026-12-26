import type { TabItem } from '@shared/types'
import { isSamePath } from '@shared/utils'
import { useAppStore } from '@/store/useAppStore'
import { findLeafPane } from './layoutTree'

export type InsertKind = 'text' | 'template' | 'end'

/** An open note that text can be added to */
export interface NoteEditor {
  filePath: string
  root: () => HTMLElement | null
  /** Adds text at the cursor, or at the end of the note. A template also brings its properties. */
  insert: (text: string, kind: InsertKind) => void
}

const editors = new Set<NoteEditor>()

export function registerEditor(editor: NoteEditor): () => void {
  editors.add(editor)
  return () => editors.delete(editor)
}

/** An open note by its path */
export const editorOf = (path: string): NoteEditor | null => [...editors].find((e) => isSamePath(e.filePath, path)) ?? null

/** The note in the pane you are using, if there is one */
export function activeEditor(): NoteEditor | null {
  const { layout, activePaneId } = useAppStore.getState().metadata
  const pane = findLeafPane(layout, activePaneId)
  const tab: TabItem | undefined = pane?.tabs.find((t) => t.id === pane.activeTabId)
  const path = tab?.filePath
  // A note beside a web page
  if (!path) return [...editors].find((e) => e.root()?.contains(document.activeElement)) ?? null
  const open = [...editors].filter((e) => isSamePath(e.filePath, path))
  // The same note can be open in two panes
  return open.find((e) => e.root()?.contains(document.activeElement)) ?? open[0] ?? null
}
