import { MODULES, type ModuleId } from '@shared/types'
import { getActiveModuleId, useAppStore } from '@/store/useAppStore'
import { ModuleIcon } from './IconHelper'

export function ActivityRail(): JSX.Element {
  const layout = useAppStore((s) => s.metadata.layout)
  const activePaneId = useAppStore((s) => s.metadata.activePaneId)
  const openModule = useAppStore((s) => s.openModule)
  const activeModule = getActiveModuleId(layout, activePaneId)

  const primaryModules = MODULES.filter((m) => m.id !== 'settings')
  const settingsModule = MODULES.find((m) => m.id === 'settings')!

  const renderButton = (id: ModuleId, label: string, shortcut?: string): JSX.Element => {
    const isActive = activeModule === id
    return (
      <button
        key={id}
        type="button"
        onClick={() => openModule(id)}
        title={shortcut ? `${label} (${shortcut})` : label}
        className={`relative group w-9 h-9 rounded-md flex items-center justify-center transition-colors ${
          isActive
            ? 'text-accent bg-accent-soft'
            : 'text-fg-muted hover:text-fg-primary hover:bg-bg-hover'
        }`}
      >
        {isActive && (
          <span className="absolute -left-[6px] top-2 bottom-2 w-[2px] rounded-full bg-accent" />
        )}
        <ModuleIcon id={id} className="w-[18px] h-[18px]" />
      </button>
    )
  }

  return (
    <nav
      aria-label="Main Navigation"
      className="w-12 shrink-0 bg-bg-rail border-r border-border-subtle flex flex-col items-center justify-between py-2.5"
    >
      <div className="flex flex-col items-center gap-1">
        {primaryModules.map((mod) => renderButton(mod.id, mod.label, mod.shortcut))}
      </div>

      <div className="flex flex-col items-center gap-1 pt-2 border-t border-border-subtle w-7">
        {renderButton(settingsModule.id, settingsModule.label, settingsModule.shortcut)}
      </div>
    </nav>
  )
}
