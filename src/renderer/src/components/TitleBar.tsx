import { useEffect, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Columns2,
  Minus,
  PanelLeft,
  PanelLeftClose,
  Rows2,
  Square,
  Copy,
  X
} from 'lucide-react'
import { navigate, useNavHistory } from '@/store/navHistory'
import { useAppStore } from '@/store/useAppStore'

export function TitleBar(): JSX.Element {
  const [isMaximized, setIsMaximized] = useState(false)
  const sidebarOpen = useAppStore((s) => s.config.settings.sidebarOpen)
  const activeWorkspace = useAppStore((s) => s.activeWorkspace)
  const updateSettings = useAppStore((s) => s.updateSettings)
  const canBack = useNavHistory((s) => s.back.length > 0)
  const canForward = useNavHistory((s) => s.forward.length > 0)
  const splitActivePane = useAppStore((s) => s.splitActivePane)

  useEffect(() => {
    window.reves.window.isMaximized().then(setIsMaximized).catch(() => {})
    return window.reves.window.onMaximizedChange(setIsMaximized)
  }, [])

  return (
    <header className="titlebar-drag h-9 shrink-0 bg-bg-titlebar border-b border-border-subtle flex items-center justify-between px-2 select-none">
      {/* Left: sidebar toggle + brand + workspace */}
      <div className="flex items-center gap-1.5 min-w-0">
        <button
          type="button"
          onClick={() => updateSettings({ sidebarOpen: !sidebarOpen })}
          title={sidebarOpen ? 'Hide Sidebar (Ctrl+B)' : 'Show Sidebar (Ctrl+B)'}
          className="titlebar-no-drag w-7 h-7 rounded flex items-center justify-center text-fg-muted hover:text-fg-primary hover:bg-bg-hover transition-colors"
        >
          {sidebarOpen ? (
            <PanelLeftClose className="w-4 h-4" />
          ) : (
            <PanelLeft className="w-4 h-4" />
          )}
        </button>

        <button
          type="button"
          onClick={() => void navigate('back')}
          disabled={!canBack}
          aria-label="Back"
          title="Back (Alt+Left)"
          className="titlebar-no-drag w-7 h-7 rounded flex items-center justify-center text-fg-muted enabled:hover:text-fg-primary enabled:hover:bg-bg-hover disabled:opacity-35 transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => void navigate('forward')}
          disabled={!canForward}
          aria-label="Forward"
          title="Forward (Alt+Right)"
          className="titlebar-no-drag w-7 h-7 rounded flex items-center justify-center text-fg-muted enabled:hover:text-fg-primary enabled:hover:bg-bg-hover disabled:opacity-35 transition-colors"
        >
          <ArrowRight className="w-4 h-4" />
        </button>

        <div className="flex items-center gap-2 pl-1 pr-2 min-w-0">
          <div className="w-4 h-4 rounded-[4px] bg-accent/20 border border-accent/40 flex items-center justify-center shrink-0">
            <span className="text-[10px] font-semibold text-accent leading-none">R</span>
          </div>
          <span className="text-xs font-semibold tracking-wide text-fg-primary">Rêves</span>
          {activeWorkspace && (
            <>
              <span className="text-fg-subtle text-xs">/</span>
              <span className="text-xs text-fg-muted truncate max-w-[260px]">
                {activeWorkspace.name}
              </span>
            </>
          )}
        </div>
      </div>

      {/* Right: pane actions + window controls */}
      <div className="flex items-center h-full">
        <div className="titlebar-no-drag flex items-center gap-0.5 mr-2">
          <button
            type="button"
            onClick={() => splitActivePane('horizontal')}
            title="Split Right"
            className="w-7 h-7 rounded flex items-center justify-center text-fg-muted hover:text-fg-primary hover:bg-bg-hover transition-colors"
          >
            <Columns2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => splitActivePane('vertical')}
            title="Split Down"
            className="w-7 h-7 rounded flex items-center justify-center text-fg-muted hover:text-fg-primary hover:bg-bg-hover transition-colors"
          >
            <Rows2 className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="titlebar-no-drag flex items-center h-full -mr-2">
          <button
            type="button"
            onClick={() => window.reves.window.minimize()}
            title="Minimize"
            className="w-11 h-full flex items-center justify-center text-fg-muted hover:text-fg-primary hover:bg-bg-hover transition-colors"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => window.reves.window.maximize()}
            title={isMaximized ? 'Restore' : 'Maximize'}
            className="w-11 h-full flex items-center justify-center text-fg-muted hover:text-fg-primary hover:bg-bg-hover transition-colors"
          >
            {isMaximized ? (
              <Copy className="w-3 h-3 rotate-90" />
            ) : (
              <Square className="w-3 h-3" />
            )}
          </button>
          <button
            type="button"
            onClick={() => window.reves.window.close()}
            title="Close"
            className="w-11 h-full flex items-center justify-center text-fg-muted hover:text-white hover:bg-[#c94652] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>
    </header>
  )
}
