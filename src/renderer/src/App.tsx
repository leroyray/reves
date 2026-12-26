import { useEffect } from 'react'
import { Panel, PanelGroup, PanelResizeHandle } from 'react-resizable-panels'
import { MODULES } from '@shared/types'
import { darkenHex, hexToRgba } from '@shared/utils'
import { useAppStore } from '@/store/useAppStore'
import { CYBER_ACCENT } from '@/theme/cyber'
import { listenForNavigationKeys, trackNavigation } from '@/store/navHistory'
import { findLeafPane } from '@/utils/layoutTree'
import { TitleBar } from '@/components/TitleBar'
import { ActivityRail } from '@/components/ActivityRail'
import { Sidebar } from '@/components/Sidebar'
import { WorkspacePaneArea } from '@/components/WorkspacePaneArea'
import { usePlayer } from '@/modules/music/playerStore'
import { DropdownMenus } from '@/components/DropdownMenus'
import { runCommand, TemplatePicker } from '@/modules/editor/templates'
import { listenForHotkeys } from '@/utils/hotkeys'
import { DailyFolderDialog } from '@/modules/home/dailyNotes'
import { useDashboardStore } from '@/modules/home/dashboardStore'
import { ConfirmDialog, PromptDialog, ToastHost } from '@/components/Dialogs'

export function App(): JSX.Element {
  const initialized = useAppStore((s) => s.initialized)
  const initialize = useAppStore((s) => s.initialize)
  const settings = useAppStore((s) => s.config.settings)
  const snippets = useAppStore((s) => s.snippets)
  const updateSettings = useAppStore((s) => s.updateSettings)
  const openModule = useAppStore((s) => s.openModule)
  const closeTab = useAppStore((s) => s.closeTab)
  const workspacePath = useAppStore((s) => s.activeWorkspace?.path)
  const workspaceName = useAppStore((s) => s.activeWorkspace?.name)

  useEffect(() => {
    void usePlayer.getState().openWorkspace(workspacePath ?? null)
    if (!workspacePath) return
    void useDashboardStore
      .getState()
      .load(workspacePath, workspaceName ?? '')
      .then((damaged) => {
        if (!damaged) return
        useAppStore
          .getState()
          .notify('The Home page file was damaged. It was kept as .reves/dashboard.damaged.json.', 'error')
      })
    // The name is only the first title, so renaming a workspace must not reload the page
  }, [workspacePath])

  useEffect(() => {
    initialize()
  }, [initialize])

  useEffect(() => {
    if (!initialized) return
    const stopTracking = trackNavigation()
    const stopListening = listenForNavigationKeys()
    return () => {
      stopTracking()
      stopListening()
    }
  }, [initialized])

  const cyber = settings.uiTheme === 'cyberpunk'
  const accent = cyber ? CYBER_ACCENT : settings.accentColor

  // Apply theme, accent, fonts, and size tokens dynamically
  useEffect(() => {
    const root = document.documentElement
    const applyTheme = (mode: 'dark' | 'light'): void => {
      root.setAttribute('data-theme', mode)
    }
    root.toggleAttribute('data-cyberpunk', cyber)
    if (cyber) {
      applyTheme('dark')
      return undefined
    }

    if (settings.theme === 'system') {
      const mq = window.matchMedia('(prefers-color-scheme: dark)')
      applyTheme(mq.matches ? 'dark' : 'light')
      const handler = (e: MediaQueryListEvent): void => applyTheme(e.matches ? 'dark' : 'light')
      mq.addEventListener('change', handler)
      return () => mq.removeEventListener('change', handler)
    }

    applyTheme(settings.theme)
    return undefined
  }, [settings.theme, cyber])

  useEffect(() => {
    const root = document.documentElement
    root.style.setProperty('--accent', accent)
    root.style.setProperty('--accent-hover', darkenHex(accent, 0.14))
    root.style.setProperty('--accent-soft', hexToRgba(accent, 0.14))
    // Cyberpunk sets menus in the code font, and keeps the chosen font for the text of notes
    root.style.setProperty('--font-ui', cyber ? settings.fontMono : settings.fontUi)
    root.style.setProperty('--font-reading', settings.fontUi)
    root.style.setProperty('--font-mono', settings.fontMono)
    root.style.setProperty('--app-font-size', `${settings.fontSize}px`)
  }, [accent, cyber, settings.fontUi, settings.fontMono, settings.fontSize])

  // Inject enabled custom CSS snippets dynamically
  useEffect(() => {
    const styleId = 'reves-custom-snippets'
    let el = document.getElementById(styleId) as HTMLStyleElement | null
    if (!el) {
      el = document.createElement('style')
      el.id = styleId
      document.head.appendChild(el)
    }
    if (!settings.customCssEnabled) {
      el.textContent = ''
      return
    }
    const activeCss = snippets
      .filter((s) => settings.enabledSnippets.includes(s.fileName))
      .map((s) => `/* ${s.fileName} */\n${s.content}`)
      .join('\n\n')
    el.textContent = activeCss
  }, [snippets, settings.customCssEnabled, settings.enabledSnippets])

  // Hotkeys set by the user
  useEffect(
    () =>
      listenForHotkeys(
        () => useAppStore.getState().config.settings.hotkeys ?? {},
        () => {
          const { confirmRequest, promptRequest } = useAppStore.getState()
          return Boolean(confirmRequest || promptRequest || document.querySelector('[aria-modal="true"]'))
        },
        runCommand
      ),
    []
  )

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      const mod = e.ctrlKey || e.metaKey
      // The editor already used this key (Ctrl+B is bold there)
      if (!mod || e.defaultPrevented) return

      const key = e.key.toLowerCase()
      if (key === 'b') {
        e.preventDefault()
        updateSettings({ sidebarOpen: !useAppStore.getState().config.settings.sidebarOpen })
        return
      }
      if (key === ',') {
        e.preventDefault()
        openModule('settings')
        return
      }
      if (key === 'w') {
        const state = useAppStore.getState()
        const pane = findLeafPane(state.metadata.layout, state.metadata.activePaneId)
        if (pane?.activeTabId) {
          const tab = pane.tabs.find((t) => t.id === pane.activeTabId)
          if (tab && !tab.pinned) {
            e.preventDefault()
            closeTab(pane.id, tab.id)
          }
        }
        return
      }
      const num = parseInt(key, 10)
      if (num >= 1 && num <= 7) {
        const target = MODULES[num - 1]
        if (target) {
          e.preventDefault()
          openModule(target.id)
        }
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [updateSettings, openModule, closeTab])

  if (!initialized) {
    return (
      <div className="h-screen w-screen flex items-center justify-center bg-bg-surface text-fg-muted text-xs">
        Starting Rêves...
      </div>
    )
  }

  return (
    <div className="h-screen w-screen flex flex-col overflow-hidden bg-bg-surface text-fg-primary">
      <DropdownMenus />
      {cyber && (
        <svg width="0" height="0" className="absolute" aria-hidden="true">
          {/* Dark to light becomes ink, purple, pink, cream */}
          <filter id="cy-grade" colorInterpolationFilters="sRGB">
            <feColorMatrix values=".3 .59 .11 0 0 .3 .59 .11 0 0 .3 .59 .11 0 0 0 0 0 1 0" />
            <feComponentTransfer>
              <feFuncR type="table" tableValues=".035 .27 .5 .94 1" />
              <feFuncG type="table" tableValues=".02 .13 .34 .5 .93" />
              <feFuncB type="table" tableValues=".08 .5 .88 .76 .92" />
            </feComponentTransfer>
          </filter>
        </svg>
      )}
      <TitleBar />

      <div className="flex-1 flex min-h-0 overflow-hidden">
        <ActivityRail />

        <div className="flex-1 min-w-0 h-full overflow-hidden">
          {settings.sidebarOpen ? (
            <PanelGroup direction="horizontal" autoSaveId="reves-shell-sidebar">
              <Panel
                id="sidebar-panel"
                order={1}
                defaultSize={20}
                minSize={14}
                maxSize={42}
                className="min-w-[200px]"
              >
                <Sidebar />
              </Panel>
              <PanelResizeHandle className="w-[3px] bg-transparent hover:bg-accent cursor-col-resize" />
              <Panel id="main-panel" order={2} minSize={40}>
                <WorkspacePaneArea />
              </Panel>
            </PanelGroup>
          ) : (
            <WorkspacePaneArea />
          )}
        </div>
      </div>

      <ConfirmDialog />
      <PromptDialog />
      <ToastHost />
      <DailyFolderDialog />
      <TemplatePicker />
    </div>
  )
}
