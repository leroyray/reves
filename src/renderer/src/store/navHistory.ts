import { create } from 'zustand'
import type { TabItem } from '@shared/types'
import { isSamePath } from '@shared/utils'
import { useDashboardStore } from '@/modules/home/dashboardStore'
import { findLeafPane, findTabLocation, getFirstLeafPane } from '@/utils/layoutTree'
import { useAppStore } from './useAppStore'

/** Pages seen before and after the current one, like a browser's history. Kept until the app closes. */
interface NavHistory {
  back: TabItem[]
  forward: TabItem[]
  current: TabItem | null
}

const EMPTY: NavHistory = { back: [], forward: [], current: null }
const MAX_ENTRIES = 100

export const useNavHistory = create<NavHistory>(() => EMPTY)

function isSamePage(a: TabItem | null, b: TabItem | null): boolean {
  if (!a || !b) return a === b
  if (a.id === b.id) return true
  if (a.kind !== b.kind) return false
  if (a.kind === 'file') return isSamePath(a.filePath ?? '', b.filePath ?? '')
  if (a.kind === 'web') return false
  return a.kind === 'hub' ? a.hubId === b.hubId : a.moduleId === b.moduleId
}

type AppState = ReturnType<typeof useAppStore.getState>

function visibleTab({ metadata }: AppState): TabItem | null {
  const pane = findLeafPane(metadata.layout, metadata.activePaneId) ?? getFirstLeafPane(metadata.layout)
  return pane.tabs.find((t) => t.id === pane.activeTabId) ?? pane.tabs[0] ?? null
}

let moving = false

/** Records every page change, whatever caused it: links, search, the sidebar or tabs. */
export function trackNavigation(): () => void {
  let workspaceId = useAppStore.getState().activeWorkspace?.id
  useNavHistory.setState({ ...EMPTY, current: visibleTab(useAppStore.getState()) })
  return useAppStore.subscribe((state, previous) => {
    const next = visibleTab(state)
    if (state.activeWorkspace?.id !== workspaceId) {
      workspaceId = state.activeWorkspace?.id
      useNavHistory.setState({ ...EMPTY, current: next })
      return
    }
    if (moving || state.metadata === previous.metadata) return
    const { current, back } = useNavHistory.getState()
    if (next === current) return
    // The same tab with new details: its file was renamed or moved
    if (isSamePage(current, next)) {
      useNavHistory.setState({ current: next })
      return
    }
    useNavHistory.setState({
      back: current ? [...back, current].slice(-MAX_ENTRIES) : back,
      forward: [],
      current: next
    })
  })
}

/** Shows a page again, reopening its tab if needed. False when the page no longer exists. */
async function show(tab: TabItem): Promise<boolean> {
  const app = useAppStore.getState()
  const open = findTabLocation(app.metadata.layout, (t) => t.id === tab.id)
  if (open) {
    app.activateTab(open.paneId, open.tab.id)
    return true
  }
  if (tab.kind === 'file' && tab.filePath) {
    if (!(await window.reves.fs.exists(tab.filePath)).data) return false
    app.openFileTab(tab.filePath, tab.title)
    return true
  }
  if (tab.kind === 'hub' && tab.hubId) {
    const hub = useDashboardStore.getState().data?.hubs.find((h) => h.id === tab.hubId)
    if (!hub) return false
    app.openHub(hub.id, hub.title)
    return true
  }
  if (tab.kind === 'web') {
    app.openWeb(tab.url ?? '')
    return true
  }
  if (!tab.moduleId) return false
  app.openModule(tab.moduleId)
  return true
}

export async function navigate(direction: 'back' | 'forward'): Promise<void> {
  if (moving) return
  moving = true
  try {
    const { back, forward, current } = useNavHistory.getState()
    const from = direction === 'back' ? [...back] : [...forward]
    const to = direction === 'back' ? [...forward] : [...back]
    let moved = false
    while (from.length > 0 && !moved) {
      const entry = from.pop() as TabItem
      // Pages that were deleted since are skipped
      moved = !isSamePage(entry, current) && (await show(entry))
    }
    if (moved && current) to.push(current)
    useNavHistory.setState({
      back: direction === 'back' ? from : to,
      forward: direction === 'back' ? to : from,
      current: visibleTab(useAppStore.getState())
    })
  } finally {
    moving = false
  }
}

/** Alt+Left, Alt+Right and the side buttons of a mouse. */
export function listenForNavigationKeys(): () => void {
  const isBlocked = (): boolean => {
    const { confirmRequest, promptRequest } = useAppStore.getState()
    return Boolean(confirmRequest || promptRequest || document.querySelector('[aria-modal="true"]'))
  }
  const onKey = (e: KeyboardEvent): void => {
    if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
    e.preventDefault()
    e.stopPropagation()
    if (!isBlocked()) void navigate(e.key === 'ArrowLeft' ? 'back' : 'forward')
  }
  const onMouse = (e: MouseEvent): void => {
    if (e.button !== 3 && e.button !== 4) return
    e.preventDefault()
    if (!isBlocked()) void navigate(e.button === 3 ? 'back' : 'forward')
  }
  // Capturing, so this also works while typing in a note
  window.addEventListener('keydown', onKey, true)
  window.addEventListener('mouseup', onMouse, true)
  return () => {
    window.removeEventListener('keydown', onKey, true)
    window.removeEventListener('mouseup', onMouse, true)
  }
}
