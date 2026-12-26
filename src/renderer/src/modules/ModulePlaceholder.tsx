import { MODULES, type ModuleId } from '@shared/types'
import { ModuleIcon } from '@/components/IconHelper'

export function ModulePlaceholder({ moduleId }: { moduleId: ModuleId }): JSX.Element {
  const mod = MODULES.find((m) => m.id === moduleId) ?? MODULES[0]

  return (
    <div className="h-full flex flex-col items-center justify-center p-8 text-center">
      <div className="w-12 h-12 rounded-xl bg-bg-elevated border border-border-default flex items-center justify-center mb-4">
        <ModuleIcon id={mod.id} className="w-6 h-6 text-accent" />
      </div>
      <div className="flex items-center gap-2">
        <h2 className="text-base font-semibold text-fg-primary">{mod.label}</h2>
        <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-accent-soft text-accent border border-accent/20">
          Phase {mod.phase}
        </span>
      </div>
      <p className="mt-2 max-w-md text-xs text-fg-muted leading-relaxed">{mod.description}</p>
      <p className="mt-4 text-2xs text-fg-subtle">
        This module is queued in the staged development plan and has not been implemented yet.
      </p>
    </div>
  )
}
