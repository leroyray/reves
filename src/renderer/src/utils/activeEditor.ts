import type { TabItem } from '@shared/types'
import { isSamePath } from '@shared/utils'
import { useAppStore } from '@/store/useAppStore'
import { findLeafPane } from './layoutTree'

/** An open note that text can be added to */
export interface NoteEditor {
  filePath: string
  root: () => HTMLElement | null
  /** Adds text at the cursor. A template also brings its properties. */
  insert: (text: string, kind: 'text' | 'template') => void
}

const editors = new Set<NoteEditor>()

export function registerEditor(editor: NoteEditor): () => void {
  editors.add(editor)
  return () => editors.delete(editor)
}

/** The note in the pane you are using, if there is one */
export function activeEditor(): NoteEditor | null {
  const { layout, activePaneId } = useAppStore.getState().metadata
  const pane = findLeafPane(layout, activePaneId)
  const tab: TabItem | undefined = pane?.tabs.find((t) => t.id === pane.activeTabId)
  const path = tab?.filePath
  if (!path) return null
  const open = [...editors].filter((e) => isSamePath(e.filePath, path))
  // The same note can be open in two panes
  return open.find((e) => e.root()?.contains(document.activeElement)) ?? open[0] ?? null
}
