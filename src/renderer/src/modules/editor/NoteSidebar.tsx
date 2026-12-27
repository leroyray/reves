import { ListTree, Network } from 'lucide-react'
import { useAppStore } from '@/store/useAppStore'
import type { BacklinkEntry, NoteSidebar as Tab } from '@shared/types'
import './properties.css'

/** The panel to the right of a note: its properties, and the notes that link to it */
export function NoteSidebar({
  tab,
  onTab,
  backlinks,
  propertyCount,
  children
}: {
  tab: Exclude<Tab, 'closed'>
  onTab: (tab: Tab) => void
  backlinks: BacklinkEntry[]
  propertyCount: number
  /** The properties */
  children: JSX.Element
}): JSX.Element {
  const openFileTab = useAppStore((s) => s.openFileTab)
  const tabs = [
    { id: 'properties', label: 'Properties', count: propertyCount, icon: <ListTree /> },
    { id: 'backlinks', label: 'Backlinks', count: backlinks.length, icon: <Network /> }
  ] as const
  return (
    <aside className="ns shrink-0 border-l border-border-subtle bg-bg-rail/30 flex flex-col overflow-hidden">
      <div className="ns-tabs" role="tablist" aria-label="Note panel">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => onTab(t.id)}
            // A picture on its way to a property
            onDragEnter={() => tab !== t.id && t.id === 'properties' && onTab(t.id)}
          >
            {t.icon}
            {t.label}
            <span>{t.count}</span>
          </button>
        ))}
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto" role="tabpanel">
        {tab === 'properties' ? (
          children
        ) : (
          <div className="p-2 space-y-1.5">
            {backlinks.length === 0 ? (
              <div className="px-2 py-6 text-center text-2xs text-fg-subtle">No other notes link to this note yet.</div>
            ) : (
              backlinks.map((bl, idx) => (
                <button
                  key={`${bl.sourcePath}-${bl.line}-${idx}`}
                  type="button"
                  onClick={() => openFileTab(bl.sourcePath)}
                  className="w-full text-left p-2 rounded-md bg-bg-elevated/60 hover:bg-bg-hover border border-border-subtle transition-colors"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-accent truncate">{bl.sourceName}</span>
                    <span className="text-[10px] text-fg-subtle shrink-0">L{bl.line}</span>
                  </div>
                  <p className="mt-1 text-2xs text-fg-muted line-clamp-2 break-words">{bl.snippet}</p>
                </button>
              ))
            )}
          </div>
        )}
      </div>
    </aside>
  )
}
