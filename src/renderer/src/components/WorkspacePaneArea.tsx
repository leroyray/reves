import { getFirstLeafPane } from '@/utils/layoutTree'
import { NavButtons } from './NavButtons'
import { lazy, Suspense, useState } from 'react'
import { Panel, PanelGroup, PanelResizeHandle } from 'react-resizable-panels'
import { Columns2, LayoutGrid, Pin, Plus, Rows2, X } from 'lucide-react'
import { displayFileName } from '@shared/utils'
import { MODULES, type LayoutNode, type LeafPane, type TabItem } from '@shared/types'
import { getOpenPaneCount, useAppStore } from '@/store/useAppStore'
import { ContextMenu, type ContextMenuItem } from './ContextMenu'
import { FileTypeIcon, ModuleIcon } from './IconHelper'
import { ErrorBoundary } from './ErrorBoundary'
import { FilePreview } from './FilePreview'
import { ModulePlaceholder } from '@/modules/ModulePlaceholder'
import { SettingsView } from '@/modules/SettingsView'
import { NotesHubView } from '@/modules/NotesHubView'
import { GraphView } from '@/modules/GraphView'
import { BrowserView } from '@/modules/browser/BrowserView'
import { RadioView } from '@/modules/radio/RadioView'
import { FlashcardsView } from '@/modules/flashcards/FlashcardsView'
import { MusicView } from '@/modules/music/MusicView'
import { DashboardView } from '@/modules/home/DashboardView'
import { useDashboardStore } from '@/modules/home/dashboardStore'
import { HOME_ID } from '@shared/dashboard'

function getTabExtension(tab: TabItem): string {
  if (!tab.filePath) return ''
  const dot = tab.filePath.lastIndexOf('.')
  return dot > 0 ? tab.filePath.slice(dot) : ''
}

// Its maps are large, so they load only when the page is opened
const AtlasView = lazy(() => import('@/modules/atlas/AtlasView').then((m) => ({ default: m.AtlasView })))

const BrainView = lazy(() => import('@/modules/brain/BrainView').then((m) => ({ default: m.BrainView })))

interface LeafPaneViewProps {
  pane: LeafPane
  totalPanes: number
  isActivePane: boolean
}

function LeafPaneView({ pane, totalPanes, isActivePane }: LeafPaneViewProps): JSX.Element {
  const isFirstPane = useAppStore((s) => getFirstLeafPane(s.metadata.layout).id === pane.id)
  const activateTab = useAppStore((s) => s.activateTab)
  const setActivePane = useAppStore((s) => s.setActivePane)
  const closeTab = useAppStore((s) => s.closeTab)
  const closeOtherTabs = useAppStore((s) => s.closeOtherTabs)
  const togglePinTab = useAppStore((s) => s.togglePinTab)
  const reorderTabs = useAppStore((s) => s.reorderTabs)
  const moveTabToPane = useAppStore((s) => s.moveTabToPane)
  const splitActivePane = useAppStore((s) => s.splitActivePane)
  const closeSplitPane = useAppStore((s) => s.closeSplitPane)
  const openModule = useAppStore((s) => s.openModule)
  const hubs = useDashboardStore((s) => s.data?.hubs)
  const hideMd = useAppStore((s) => s.config.settings.hideMarkdownExtension)

  const [tabMenu, setTabMenu] = useState<{ x: number; y: number; items: ContextMenuItem[] } | null>(
    null
  )
  const [newMenu, setNewMenu] = useState<{ x: number; y: number } | null>(null)
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null)
  const [isPaneDropTarget, setIsPaneDropTarget] = useState(false)

  const activeTab = pane.tabs.find((t) => t.id === pane.activeTabId) ?? pane.tabs[0] ?? null

  const openTabContextMenu = (e: React.MouseEvent, tab: TabItem): void => {
    e.preventDefault()
    e.stopPropagation()
    const items: ContextMenuItem[] = [
      {
        label: tab.pinned ? 'Unpin Tab' : 'Pin Tab',
        icon: <Pin className="w-3.5 h-3.5" />,
        onClick: () => togglePinTab(pane.id, tab.id)
      },
      { separator: true },
      {
        label: 'Split Right',
        icon: <Columns2 className="w-3.5 h-3.5" />,
        onClick: () => splitActivePane('horizontal', pane.id, tab)
      },
      {
        label: 'Split Down',
        icon: <Rows2 className="w-3.5 h-3.5" />,
        onClick: () => splitActivePane('vertical', pane.id, tab)
      },
      { separator: true },
      {
        label: 'Close Tab',
        icon: <X className="w-3.5 h-3.5" />,
        disabled: Boolean(tab.pinned),
        onClick: () => closeTab(pane.id, tab.id)
      },
      {
        label: 'Close Other Tabs',
        disabled: pane.tabs.length <= 1,
        onClick: () => closeOtherTabs(pane.id, tab.id)
      }
    ]
    if (totalPanes > 1) {
      items.push(
        { separator: true },
        {
          label: 'Close Split Pane',
          danger: true,
          onClick: () => closeSplitPane(pane.id)
        }
      )
    }
    setTabMenu({ x: e.clientX, y: e.clientY, items })
  }

  const handleTabDrop = (e: React.DragEvent, targetIdx: number): void => {
    e.preventDefault()
    e.stopPropagation()
    setDragOverIdx(null)
    setIsPaneDropTarget(false)
    const raw = e.dataTransfer.getData('application/x-reves-tab')
    if (!raw) return
    try {
      const payload = JSON.parse(raw) as { paneId: string; tabId: string; index: number }
      if (payload.paneId === pane.id) {
        reorderTabs(pane.id, payload.index, targetIdx)
      } else {
        moveTabToPane(payload.paneId, payload.tabId, pane.id, targetIdx)
      }
    } catch {
      // Ignore malformed drop payload
    }
  }

  const handleBarDrop = (e: React.DragEvent): void => {
    e.preventDefault()
    setDragOverIdx(null)
    setIsPaneDropTarget(false)
    const raw = e.dataTransfer.getData('application/x-reves-tab')
    if (!raw) return
    try {
      const payload = JSON.parse(raw) as { paneId: string; tabId: string; index: number }
      if (payload.paneId !== pane.id) {
        moveTabToPane(payload.paneId, payload.tabId, pane.id)
      }
    } catch {
      // Ignore
    }
  }

  return (
    <div
      onMouseDown={(e) => {
        // The arrows are for the whole app, so using them does not choose this pane
        if (!(e.target as Element).closest('[data-nav]')) setActivePane(pane.id)
      }}
      className={`h-full w-full flex flex-col overflow-hidden bg-bg-surface ${
        totalPanes > 1 && isActivePane ? 'ring-1 ring-inset ring-accent/25' : ''
      }`}
    >
      {/* Tab Bar */}
      <div
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes('application/x-reves-tab')) {
            e.preventDefault()
            e.dataTransfer.dropEffect = 'move'
            setIsPaneDropTarget(true)
          }
        }}
        onDragLeave={() => setIsPaneDropTarget(false)}
        onDrop={handleBarDrop}
        className={`h-9 shrink-0 flex items-center justify-between bg-bg-rail border-b border-border-subtle px-1.5 gap-1 ${
          isPaneDropTarget ? 'bg-accent-soft/40' : ''
        }`}
      >
        {isFirstPane && <NavButtons />}
        <div className="flex items-center gap-0.5 overflow-x-auto min-w-0 flex-1 h-full py-1">
          {pane.tabs.map((tab, idx) => {
            const isActive = activeTab?.id === tab.id
            return (
              <div
                key={tab.id}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData(
                    'application/x-reves-tab',
                    JSON.stringify({ paneId: pane.id, tabId: tab.id, index: idx })
                  )
                  e.dataTransfer.effectAllowed = 'move'
                }}
                onDragOver={(e) => {
                  if (e.dataTransfer.types.includes('application/x-reves-tab')) {
                    e.preventDefault()
                    e.stopPropagation()
                    setDragOverIdx(idx)
                  }
                }}
                onDragLeave={() => {
                  if (dragOverIdx === idx) setDragOverIdx(null)
                }}
                onDrop={(e) => handleTabDrop(e, idx)}
                onClick={() => activateTab(pane.id, tab.id)}
                onMouseDown={(e) => {
                  if (e.button === 1 && !tab.pinned) {
                    e.preventDefault()
                    closeTab(pane.id, tab.id)
                  }
                }}
                onContextMenu={(e) => openTabContextMenu(e, tab)}
                className={`group relative h-full flex items-center gap-1.5 px-2.5 rounded-[5px] text-xs cursor-pointer max-w-[190px] shrink-0 transition-colors ${
                  dragOverIdx === idx
                    ? 'ring-1 ring-accent bg-accent-soft'
                    : isActive
                      ? 'bg-bg-surface text-fg-primary border border-border-subtle'
                      : 'text-fg-muted hover:text-fg-secondary hover:bg-bg-hover border border-transparent'
                }`}
              >
                {tab.pinned && <Pin className="w-2.5 h-2.5 text-accent shrink-0" />}
                {tab.kind === 'module' && tab.moduleId ? (
                  <ModuleIcon
                    id={tab.moduleId}
                    className={`w-3.5 h-3.5 shrink-0 ${isActive ? 'text-accent' : 'opacity-70'}`}
                  />
                ) : tab.kind === 'web' ? (
                  <ModuleIcon id="browser" className={`w-3.5 h-3.5 shrink-0 ${isActive ? 'text-accent' : 'opacity-70'}`} />
                ) : tab.kind === 'hub' ? (
                  <LayoutGrid className={`w-3.5 h-3.5 shrink-0 ${isActive ? 'text-accent' : 'opacity-70'}`} />
                ) : (
                  <FileTypeIcon extension={getTabExtension(tab)} className="w-3.5 h-3.5 shrink-0" />
                )}
                <span className="truncate">
                  {tab.kind === 'file'
                    ? displayFileName(tab.title, hideMd)
                    : (hubs?.find((h) => h.id === tab.hubId)?.title ?? tab.title)}
                </span>
                {!tab.pinned && (
                  <button
                    type="button"
                    title="Close Tab"
                    onClick={(e) => {
                      e.stopPropagation()
                      closeTab(pane.id, tab.id)
                    }}
                    className={`ml-0.5 w-4 h-4 rounded flex items-center justify-center shrink-0 hover:bg-bg-active text-fg-subtle hover:text-fg-primary transition-opacity ${
                      isActive ? 'opacity-70 hover:opacity-100' : 'opacity-0 group-hover:opacity-100'
                    }`}
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            )
          })}

          <button
            type="button"
            title="New Tab"
            onClick={(e) => {
              const rect = e.currentTarget.getBoundingClientRect()
              setNewMenu({ x: rect.left, y: rect.bottom + 4 })
            }}
            className="w-6 h-6 rounded flex items-center justify-center text-fg-muted hover:text-fg-primary hover:bg-bg-hover shrink-0 ml-0.5 transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Pane split/close buttons */}
        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            title="Split Right"
            onClick={() => splitActivePane('horizontal', pane.id)}
            className="w-6 h-6 rounded flex items-center justify-center text-fg-subtle hover:text-fg-primary hover:bg-bg-hover transition-colors"
          >
            <Columns2 className="w-3 h-3" />
          </button>
          {totalPanes > 1 && (
            <button
              type="button"
              title="Close Pane"
              onClick={() => closeSplitPane(pane.id)}
              className="w-6 h-6 rounded flex items-center justify-center text-fg-subtle hover:text-status-danger hover:bg-status-dangerSoft transition-colors"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      {/* Tab content */}
      <div className="flex-1 overflow-hidden">
        {!activeTab ? (
          <div className="h-full flex flex-col items-center justify-center text-center p-6">
            <p className="text-xs text-fg-muted">No open tabs in this pane.</p>
            <button
              type="button"
              onClick={() => openModule('home', pane.id)}
              className="mt-3 px-3 py-1.5 rounded bg-bg-elevated border border-border-default hover:border-accent text-xs text-fg-primary transition-colors"
            >
              Open Home
            </button>
          </div>
        ) : activeTab.kind === 'file' && activeTab.filePath ? (
          // One broken file must not take the whole app down
          <ErrorBoundary key={activeTab.id} fallbackTitle="This file could not be displayed">
            <FilePreview filePath={activeTab.filePath} />
          </ErrorBoundary>
        ) : activeTab.kind === 'web' ? (
          <BrowserView key={activeTab.id} tab={activeTab} />
        ) : activeTab.kind === 'hub' && activeTab.hubId ? (
          <DashboardView key={activeTab.hubId} pageId={activeTab.hubId} />
        ) : activeTab.moduleId === 'home' ? (
          <DashboardView key={HOME_ID} pageId={HOME_ID} />
        ) : activeTab.moduleId === 'settings' ? (
          <SettingsView />
        ) : activeTab.moduleId === 'notes' ? (
          <NotesHubView />
        ) : activeTab.moduleId === 'graph' ? (
          <GraphView />
        ) : activeTab.moduleId === 'media' ? (
          <MusicView />
        ) : activeTab.moduleId === 'radio' ? (
          <RadioView />
        ) : activeTab.moduleId === 'flashcards' ? (
          <ErrorBoundary fallbackTitle="Your flashcards could not be displayed">
            <FlashcardsView />
          </ErrorBoundary>
        ) : activeTab.moduleId === 'atlas' ? (
          <ErrorBoundary fallbackTitle="The Atlas could not be displayed">
            <Suspense fallback={null}>
              <AtlasView />
            </Suspense>
          </ErrorBoundary>
        ) : activeTab.moduleId === 'brain' ? (
          <ErrorBoundary fallbackTitle="The Brain Atlas could not be displayed">
            <Suspense fallback={null}>
              <BrainView />
            </Suspense>
          </ErrorBoundary>
        ) : activeTab.moduleId ? (
          <ModulePlaceholder moduleId={activeTab.moduleId} />
        ) : null}
      </div>

      {tabMenu && (
        <ContextMenu
          x={tabMenu.x}
          y={tabMenu.y}
          items={tabMenu.items}
          onClose={() => setTabMenu(null)}
        />
      )}

      {newMenu && (
        <ContextMenu
          x={newMenu.x}
          y={newMenu.y}
          items={MODULES.map((m) => ({
            label: m.label,
            icon: <ModuleIcon id={m.id} className="w-3.5 h-3.5" />,
            shortcut: m.shortcut,
            onClick: () => openModule(m.id, pane.id)
          }))}
          onClose={() => setNewMenu(null)}
        />
      )}
    </div>
  )
}

function LayoutNodeRenderer({
  node,
  totalPanes,
  activePaneId
}: {
  node: LayoutNode
  totalPanes: number
  activePaneId: string
}): JSX.Element {
  if (node.type === 'leaf') {
    return (
      <LeafPaneView
        pane={node}
        totalPanes={totalPanes}
        isActivePane={node.id === activePaneId}
      />
    )
  }

  return (
    <PanelGroup direction={node.direction} autoSaveId={`reves-split-${node.id}`}>
      {node.children.flatMap((child, idx) => {
        const elems = [
          <Panel key={child.id} minSize={15} order={idx}>
            <LayoutNodeRenderer
              node={child}
              totalPanes={totalPanes}
              activePaneId={activePaneId}
            />
          </Panel>
        ]
        if (idx < node.children.length - 1) {
          elems.push(
            <PanelResizeHandle
              key={`handle-${child.id}`}
              className={
                node.direction === 'horizontal'
                  ? 'w-[3px] bg-border-subtle hover:bg-accent cursor-col-resize'
                  : 'h-[3px] bg-border-subtle hover:bg-accent cursor-row-resize'
              }
            />
          )
        }
        return elems
      })}
    </PanelGroup>
  )
}

export function WorkspacePaneArea(): JSX.Element {
  const layout = useAppStore((s) => s.metadata.layout)
  const activePaneId = useAppStore((s) => s.metadata.activePaneId)
  const totalPanes = getOpenPaneCount(layout)

  return (
    <main className="h-full w-full overflow-hidden">
      <LayoutNodeRenderer node={layout} totalPanes={totalPanes} activePaneId={activePaneId} />
    </main>
  )
}
