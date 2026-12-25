import { FolderPlus, FilePlus, Settings, FolderRoot, Clock } from 'lucide-react'
import { MODULES, type ModuleId } from '@shared/types'
import { displayFileName, formatRelativeDate, normalizePath } from '@shared/utils'
import { useAppStore } from '@/store/useAppStore'
import { FileTypeIcon, ModuleIcon } from '@/components/IconHelper'

function getBaseName(p: string): string {
  return normalizePath(p).split('/').pop() ?? p
}

export function ModulePlaceholder({ moduleId }: { moduleId: ModuleId }): JSX.Element {
  const mod = MODULES.find((m) => m.id === moduleId) ?? MODULES[0]
  const activeWorkspace = useAppStore((s) => s.activeWorkspace)
  const workspaces = useAppStore((s) => s.config.workspaces)
  const recentPaths = useAppStore((s) => s.metadata.recentPaths)
  const pickAndAddWorkspace = useAppStore((s) => s.pickAndAddWorkspace)
  const openWorkspace = useAppStore((s) => s.openWorkspace)
  const createNote = useAppStore((s) => s.createNote)
  const hideMd = useAppStore((s) => s.config.settings.hideMarkdownExtension)
  const noteFolder = useAppStore((s) => s.config.settings.defaultNewNoteFolder)
  const createFolderInFolder = useAppStore((s) => s.createFolderInFolder)
  const openModule = useAppStore((s) => s.openModule)
  const openFileTab = useAppStore((s) => s.openFileTab)

  if (moduleId === 'home') {
    return (
      <div className="h-full overflow-y-auto px-8 py-10">
        <div className="max-w-3xl mx-auto">
          <div className="flex items-center gap-3 mb-2">
            <div className="w-8 h-8 rounded-md bg-accent-soft border border-accent/30 flex items-center justify-center">
              <span className="text-sm font-semibold text-accent">R</span>
            </div>
            <div>
              <h1 className="text-xl font-semibold tracking-tight text-fg-primary">Rêves</h1>
              <p className="text-xs text-fg-muted">
                Personal Knowledge & Media Workspace · Phase 1 Foundation
              </p>
            </div>
          </div>

          <div className="mt-7 grid grid-cols-1 sm:grid-cols-2 gap-3">
            {!activeWorkspace ? (
              <button
                type="button"
                onClick={pickAndAddWorkspace}
                className="flex items-start gap-3 p-4 rounded-lg bg-bg-elevated border border-border-default hover:border-accent text-left transition-colors"
              >
                <FolderRoot className="w-4 h-4 text-accent mt-0.5 shrink-0" />
                <div>
                  <div className="text-xs font-semibold text-fg-primary">
                    Open a Workspace Folder
                  </div>
                  <div className="mt-1 text-2xs text-fg-muted leading-relaxed">
                    Select any folder on your computer. All files remain in their original location.
                  </div>
                </div>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => createNote()}
                  className="flex items-start gap-3 p-4 rounded-lg bg-bg-elevated border border-border-default hover:border-accent text-left transition-colors"
                >
                  <FilePlus className="w-4 h-4 text-accent mt-0.5 shrink-0" />
                  <div>
                    <div className="text-xs font-semibold text-fg-primary">Create a New Note</div>
                    <div className="mt-1 text-2xs text-fg-muted">
                      Creates a Markdown note in {noteFolder || activeWorkspace.name}.
                    </div>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => createFolderInFolder(activeWorkspace.path)}
                  className="flex items-start gap-3 p-4 rounded-lg bg-bg-elevated border border-border-default hover:border-accent text-left transition-colors"
                >
                  <FolderPlus className="w-4 h-4 text-accent mt-0.5 shrink-0" />
                  <div>
                    <div className="text-xs font-semibold text-fg-primary">Create a New Folder</div>
                    <div className="mt-1 text-2xs text-fg-muted">
                      Organize files directly on your native filesystem.
                    </div>
                  </div>
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => openModule('settings')}
              className="flex items-start gap-3 p-4 rounded-lg bg-bg-elevated border border-border-default hover:border-accent text-left transition-colors"
            >
              <Settings className="w-4 h-4 text-fg-secondary mt-0.5 shrink-0" />
              <div>
                <div className="text-xs font-semibold text-fg-primary">Customize Workspace</div>
                <div className="mt-1 text-2xs text-fg-muted">
                  Themes, accent colors, fonts, safety rules, and CSS snippets.
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={pickAndAddWorkspace}
              className="flex items-start gap-3 p-4 rounded-lg bg-bg-elevated border border-border-default hover:border-accent text-left transition-colors"
            >
              <FolderRoot className="w-4 h-4 text-fg-secondary mt-0.5 shrink-0" />
              <div>
                <div className="text-xs font-semibold text-fg-primary">Add Another Workspace</div>
                <div className="mt-1 text-2xs text-fg-muted">
                  Switch smoothly between multiple local vaults or folders.
                </div>
              </div>
            </button>
          </div>

          {workspaces.length > 0 && (
            <section className="mt-8">
              <h2 className="text-2xs font-medium uppercase tracking-wider text-fg-subtle mb-2.5">
                Workspaces
              </h2>
              <div className="rounded-lg border border-border-subtle divide-y divide-border-subtle bg-bg-rail/50 overflow-hidden">
                {workspaces.map((ws) => {
                  const isActive = ws.id === activeWorkspace?.id
                  return (
                    <button
                      key={ws.id}
                      type="button"
                      onClick={() => openWorkspace(ws.id)}
                      className="w-full flex items-center justify-between gap-3 px-4 py-2.5 text-left hover:bg-bg-hover transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-medium text-fg-primary truncate">
                            {ws.name}
                          </span>
                          {isActive && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] bg-accent-soft text-accent">
                              Active
                            </span>
                          )}
                        </div>
                        <div className="text-2xs text-fg-subtle truncate selectable">{ws.path}</div>
                      </div>
                      <span className="text-2xs text-fg-subtle shrink-0">
                        {formatRelativeDate(ws.lastOpenedAt)}
                      </span>
                    </button>
                  )
                })}
              </div>
            </section>
          )}

          {recentPaths.length > 0 && (
            <section className="mt-8">
              <h2 className="flex items-center gap-1.5 text-2xs font-medium uppercase tracking-wider text-fg-subtle mb-2.5">
                <Clock className="w-3 h-3" />
                <span>Recently Opened</span>
              </h2>
              <div className="rounded-lg border border-border-subtle divide-y divide-border-subtle bg-bg-rail/50 overflow-hidden">
                {recentPaths.slice(0, 6).map((p) => {
                  const name = getBaseName(p)
                  const dot = name.lastIndexOf('.')
                  const ext = dot > 0 ? name.slice(dot) : ''
                  return (
                    <button
                      key={p}
                      type="button"
                      onClick={() => openFileTab(p, name)}
                      className="w-full flex items-center gap-2.5 px-4 py-2 text-left hover:bg-bg-hover transition-colors"
                    >
                      <FileTypeIcon extension={ext} className="w-3.5 h-3.5 shrink-0" />
                      <span className="text-xs text-fg-primary truncate flex-1">
                        {displayFileName(name, hideMd)}
                      </span>
                      <span className="text-2xs text-fg-subtle truncate max-w-[300px]">{p}</span>
                    </button>
                  )
                })}
              </div>
            </section>
          )}

          <div className="mt-8 px-4 py-3 rounded-lg border border-border-subtle bg-bg-elevated/50 text-2xs text-fg-muted leading-relaxed">
            The full customizable dashboard (global search bar, calendar, digital clock, and weather
            widget) is scheduled for <span className="text-accent font-medium">Phase 3</span>.
          </div>
        </div>
      </div>
    )
  }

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
