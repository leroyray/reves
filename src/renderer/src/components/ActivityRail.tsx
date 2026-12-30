import { useState } from 'react'
import { MODULES, type ModuleDefinition, type ModuleId } from '@shared/types'
import { getActiveModuleId, useAppStore } from '@/store/useAppStore'
import { ModuleIcon } from './IconHelper'

/** The modules in the saved order. Unknown or missing ids keep their built-in place at the end. */
function orderModules(mods: ModuleDefinition[], saved: string[]): ModuleDefinition[] {
  const remaining = new Map(mods.map((m) => [m.id as string, m]))
  const ordered: ModuleDefinition[] = []
  for (const id of saved) {
    const mod = remaining.get(id)
    if (mod) {
      ordered.push(mod)
      remaining.delete(id)
    }
  }
  return [...ordered, ...mods.filter((m) => remaining.has(m.id))]
}

export function ActivityRail(): JSX.Element {
  const layout = useAppStore((s) => s.metadata.layout)
  const activePaneId = useAppStore((s) => s.metadata.activePaneId)
  const openModule = useAppStore((s) => s.openModule)
  const railOrder = useAppStore((s) => s.config.settings.railOrder)
  const updateSettings = useAppStore((s) => s.updateSettings)
  const activeModule = getActiveModuleId(layout, activePaneId)

  const [dragId, setDragId] = useState<ModuleId | null>(null)
  const [overId, setOverId] = useState<ModuleId | null>(null)

  const primaryModules = orderModules(
    MODULES.filter((m) => m.id !== 'settings'),
    railOrder
  )
  const settingsModule = MODULES.find((m) => m.id === 'settings')!

  const endDrag = (): void => {
    setDragId(null)
    setOverId(null)
  }

  /** Puts the dragged icon where the icon under the pointer is */
  const dropOn = (targetId: ModuleId): void => {
    if (dragId && dragId !== targetId) {
      const ids = primaryModules.map((m) => m.id as ModuleId)
      const from = ids.indexOf(dragId)
      const to = ids.indexOf(targetId)
      if (from >= 0 && to >= 0) {
        ids.splice(from, 1)
        ids.splice(to, 0, dragId)
        void updateSettings({ railOrder: ids })
      }
    }
    endDrag()
  }

  const renderButton = (id: ModuleId, label: string, shortcut?: string): JSX.Element => {
    const isActive = activeModule === id
    const isOver = overId === id && dragId !== null && dragId !== id
    // Settings stays at the bottom, so it is not part of the order
    const isReorderable = id !== 'settings'
    return (
      <button
        key={id}
        type="button"
        draggable={isReorderable}
        onDragStart={(e) => {
          e.dataTransfer.effectAllowed = 'move'
          e.dataTransfer.setData('text/plain', id)
          setDragId(id)
        }}
        onDragEnter={(e) => {
          if (!dragId) return
          e.preventDefault()
          setOverId(id)
        }}
        onDragOver={(e) => {
          if (!dragId) return
          e.preventDefault()
          e.dataTransfer.dropEffect = 'move'
        }}
        onDragLeave={() => setOverId((o) => (o === id ? null : o))}
        onDrop={(e) => {
          e.preventDefault()
          dropOn(id)
        }}
        onDragEnd={endDrag}
        onClick={() => openModule(id)}
        title={shortcut ? `${label} (${shortcut})` : label}
        className={`relative group w-9 h-9 rounded-md flex items-center justify-center transition-colors ${
          isReorderable ? 'cursor-grab active:cursor-grabbing' : ''
        } ${
          isActive
            ? 'text-accent bg-accent-soft'
            : 'text-fg-muted hover:text-fg-primary hover:bg-bg-hover'
        } ${dragId === id ? 'opacity-40' : ''}`}
      >
        {isActive && (
          <span className="absolute -left-[6px] top-2 bottom-2 w-[2px] rounded-full bg-accent" />
        )}
        {isOver && (
          <span className="absolute -top-[5px] left-1 right-1 h-[2px] rounded-full bg-accent" />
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
