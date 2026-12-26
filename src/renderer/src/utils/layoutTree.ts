import type { LayoutNode, LeafPane, TabItem } from '@shared/types'
import { isSamePath, normalizePath } from '@shared/utils'

let idCounter = 1
export function genId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${idCounter++}`
}

export function findLeafPane(node: LayoutNode, paneId: string): LeafPane | null {
  if (node.type === 'leaf') {
    return node.id === paneId ? node : null
  }
  for (const child of node.children) {
    const found = findLeafPane(child, paneId)
    if (found) return found
  }
  return null
}

export function getFirstLeafPane(node: LayoutNode): LeafPane {
  if (node.type === 'leaf') return node
  return getFirstLeafPane(node.children[0])
}

export function getAllLeafPanes(node: LayoutNode): LeafPane[] {
  if (node.type === 'leaf') return [node]
  return node.children.flatMap(getAllLeafPanes)
}

export function findTabLocation(
  node: LayoutNode,
  predicate: (tab: TabItem) => boolean
): { paneId: string; tab: TabItem } | null {
  if (node.type === 'leaf') {
    const match = node.tabs.find(predicate)
    return match ? { paneId: node.id, tab: match } : null
  }
  for (const child of node.children) {
    const found = findTabLocation(child, predicate)
    if (found) return found
  }
  return null
}

export function mapLeafPanes(
  node: LayoutNode,
  updater: (pane: LeafPane) => LeafPane
): LayoutNode {
  if (node.type === 'leaf') {
    return updater(node)
  }
  return {
    ...node,
    children: node.children.map((child) => mapLeafPanes(child, updater))
  }
}

export function addOrFocusTab(
  root: LayoutNode,
  targetPaneId: string,
  tab: TabItem
): { layout: LayoutNode; activePaneId: string } {
  // Check if same module or file tab is already open in any pane
  const existing = findTabLocation(root, (t) => {
    if (tab.kind === 'module' && t.kind === 'module') {
      return t.moduleId === tab.moduleId
    }
    if (tab.kind === 'hub' && t.kind === 'hub') return t.hubId === tab.hubId
    if (tab.kind === 'file' && t.kind === 'file' && tab.filePath && t.filePath) {
      return isSamePath(t.filePath, tab.filePath)
    }
    return false
  })

  if (existing) {
    const layout = mapLeafPanes(root, (pane) =>
      pane.id === existing.paneId ? { ...pane, activeTabId: existing.tab.id } : pane
    )
    return { layout, activePaneId: existing.paneId }
  }

  const resolvedTarget = findLeafPane(root, targetPaneId) ?? getFirstLeafPane(root)
  const layout = mapLeafPanes(root, (pane) =>
    pane.id === resolvedTarget.id
      ? {
          ...pane,
          tabs: [...pane.tabs, tab],
          activeTabId: tab.id
        }
      : pane
  )
  return { layout, activePaneId: resolvedTarget.id }
}

function pruneEmptySplits(node: LayoutNode): LayoutNode | null {
  if (node.type === 'leaf') {
    return node.tabs.length > 0 ? node : null
  }
  const surviving = node.children
    .map(pruneEmptySplits)
    .filter((child): child is LayoutNode => child !== null)

  if (surviving.length === 0) return null
  if (surviving.length === 1) return surviving[0]
  return {
    ...node,
    children: surviving
  }
}

export function closeTabInPane(
  root: LayoutNode,
  paneId: string,
  tabId: string
): { layout: LayoutNode; activePaneId: string } {
  const leafCount = getAllLeafPanes(root).length
  const updated = mapLeafPanes(root, (pane) => {
    if (pane.id !== paneId) return pane
    const idx = pane.tabs.findIndex((t) => t.id === tabId)
    if (idx === -1) return pane
    const nextTabs = pane.tabs.filter((t) => t.id !== tabId)
    let nextActive = pane.activeTabId
    if (pane.activeTabId === tabId) {
      const neighbor = nextTabs[idx] ?? nextTabs[idx - 1] ?? null
      nextActive = neighbor?.id ?? null
    }
    return {
      ...pane,
      tabs: nextTabs,
      activeTabId: nextActive
    }
  })

  // Collapse empty split panes if more than one leaf existed
  if (leafCount > 1) {
    const pruned = pruneEmptySplits(updated)
    if (pruned) {
      const activeStillExists = findLeafPane(pruned, paneId)
      return {
        layout: pruned,
        activePaneId: activeStillExists ? paneId : getFirstLeafPane(pruned).id
      }
    }
  }

  return {
    layout: updated,
    activePaneId: findLeafPane(updated, paneId) ? paneId : getFirstLeafPane(updated).id
  }
}

export function closeOtherTabsInPane(
  root: LayoutNode,
  paneId: string,
  keepTabId: string
): LayoutNode {
  return mapLeafPanes(root, (pane) => {
    if (pane.id !== paneId) return pane
    const nextTabs = pane.tabs.filter((t) => t.id === keepTabId || t.pinned)
    return {
      ...pane,
      tabs: nextTabs,
      activeTabId: keepTabId
    }
  })
}

export function setActiveTabInPane(root: LayoutNode, paneId: string, tabId: string): LayoutNode {
  return mapLeafPanes(root, (pane) =>
    pane.id === paneId ? { ...pane, activeTabId: tabId } : pane
  )
}

export function togglePinTabInPane(root: LayoutNode, paneId: string, tabId: string): LayoutNode {
  return mapLeafPanes(root, (pane) => {
    if (pane.id !== paneId) return pane
    const nextTabs = pane.tabs.map((t) => (t.id === tabId ? { ...t, pinned: !t.pinned } : t))
    // Keep pinned tabs grouped to the left
    const pinned = nextTabs.filter((t) => t.pinned)
    const unpinned = nextTabs.filter((t) => !t.pinned)
    return { ...pane, tabs: [...pinned, ...unpinned] }
  })
}

export function reorderTabsInPane(
  root: LayoutNode,
  paneId: string,
  fromIndex: number,
  toIndex: number
): LayoutNode {
  if (fromIndex === toIndex) return root
  return mapLeafPanes(root, (pane) => {
    if (pane.id !== paneId) return pane
    if (
      fromIndex < 0 ||
      toIndex < 0 ||
      fromIndex >= pane.tabs.length ||
      toIndex >= pane.tabs.length
    ) {
      return pane
    }
    const nextTabs = [...pane.tabs]
    const [moved] = nextTabs.splice(fromIndex, 1)
    nextTabs.splice(toIndex, 0, moved)
    return { ...pane, tabs: nextTabs }
  })
}

export function moveTabBetweenPanes(
  root: LayoutNode,
  fromPaneId: string,
  tabId: string,
  toPaneId: string,
  insertIndex?: number
): { layout: LayoutNode; activePaneId: string } {
  if (fromPaneId === toPaneId) return { layout: root, activePaneId: toPaneId }
  const sourcePane = findLeafPane(root, fromPaneId)
  const tab = sourcePane?.tabs.find((t) => t.id === tabId)
  if (!tab) return { layout: root, activePaneId: toPaneId }

  // Add to destination
  let updated = mapLeafPanes(root, (pane) => {
    if (pane.id !== toPaneId) return pane
    const nextTabs = [...pane.tabs]
    const idx =
      insertIndex !== undefined ? Math.max(0, Math.min(insertIndex, nextTabs.length)) : nextTabs.length
    nextTabs.splice(idx, 0, tab)
    return { ...pane, tabs: nextTabs, activeTabId: tab.id }
  })

  // Remove from source (and prune if empty)
  const closed = closeTabInPane(updated, fromPaneId, tabId)
  return {
    layout: closed.layout,
    activePaneId: findLeafPane(closed.layout, toPaneId) ? toPaneId : closed.activePaneId
  }
}

export function splitPane(
  root: LayoutNode,
  targetPaneId: string,
  direction: 'horizontal' | 'vertical',
  tabToOpen?: TabItem
): { layout: LayoutNode; activePaneId: string } {
  const newPaneId = genId('pane')
  const sourcePane = findLeafPane(root, targetPaneId)
  const fallbackTab =
    tabToOpen ??
    (sourcePane?.activeTabId
      ? sourcePane.tabs.find((t) => t.id === sourcePane.activeTabId)
      : sourcePane?.tabs[0])

  const clonedTab: TabItem = fallbackTab
    ? { ...fallbackTab, id: genId('tab'), pinned: false }
    : { id: genId('tab'), kind: 'module', title: 'Home', moduleId: 'home' }

  const newLeaf: LeafPane = {
    type: 'leaf',
    id: newPaneId,
    tabs: [clonedTab],
    activeTabId: clonedTab.id
  }

  const replace = (node: LayoutNode): LayoutNode => {
    if (node.type === 'leaf') {
      if (node.id !== targetPaneId) return node
      return {
        type: 'split',
        id: genId('split'),
        direction,
        children: [node, newLeaf]
      }
    }
    if (node.children.some((c) => c.type === 'leaf' && c.id === targetPaneId) && node.direction === direction) {
      const nextChildren: LayoutNode[] = []
      for (const child of node.children) {
        nextChildren.push(child)
        if (child.type === 'leaf' && child.id === targetPaneId) {
          nextChildren.push(newLeaf)
        }
      }
      return { ...node, children: nextChildren }
    }
    return { ...node, children: node.children.map(replace) }
  }

  return {
    layout: replace(root),
    activePaneId: newPaneId
  }
}

export function closePane(
  root: LayoutNode,
  paneId: string
): { layout: LayoutNode; activePaneId: string } {
  const leafCount = getAllLeafPanes(root).length
  if (leafCount <= 1) return { layout: root, activePaneId: paneId }
  const cleared = mapLeafPanes(root, (pane) =>
    pane.id === paneId ? { ...pane, tabs: [], activeTabId: null } : pane
  )
  const pruned = pruneEmptySplits(cleared) ?? root
  return {
    layout: pruned,
    activePaneId: getFirstLeafPane(pruned).id
  }
}

export function updateTabPathsAfterRename(
  root: LayoutNode,
  oldPath: string,
  newPath: string
): LayoutNode {
  const oldNorm = normalizePath(oldPath)
  const oldLower = oldNorm.toLowerCase()
  const newNorm = normalizePath(newPath)

  return mapLeafPanes(root, (pane) => ({
    ...pane,
    tabs: pane.tabs.map((tab) => {
      if (tab.kind !== 'file' || !tab.filePath) return tab
      const tabNorm = normalizePath(tab.filePath)
      const tabLower = tabNorm.toLowerCase()
      if (tabLower === oldLower) {
        const name = newNorm.split('/').pop() ?? tab.title
        return { ...tab, filePath: newPath, title: name }
      }
      if (tabLower.startsWith(`${oldLower}/`)) {
        const suffix = tabNorm.slice(oldNorm.length)
        return { ...tab, filePath: `${newPath}${suffix.replace(/\//g, '\\')}` }
      }
      return tab
    })
  }))
}

export function closeTabsForDeletedPath(
  root: LayoutNode,
  deletedPath: string
): { layout: LayoutNode; activePaneId: string } {
  const norm = normalizePath(deletedPath).toLowerCase()
  const panes = getAllLeafPanes(root)
  let current = root
  let activePaneId = panes[0]?.id ?? 'pane-root'

  for (const pane of panes) {
    for (const tab of pane.tabs) {
      if (tab.kind !== 'file' || !tab.filePath) continue
      const tabNorm = normalizePath(tab.filePath).toLowerCase()
      if (tabNorm === norm || tabNorm.startsWith(`${norm}/`)) {
        const res = closeTabInPane(current, pane.id, tab.id)
        current = res.layout
        activePaneId = res.activePaneId
      }
    }
  }

  return { layout: current, activePaneId }
}
