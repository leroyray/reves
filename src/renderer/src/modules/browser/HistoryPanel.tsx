import { useMemo, useState } from 'react'
import { History, Trash2, X } from 'lucide-react'
import { ContextMenu } from '@/components/ContextMenu'
import { useAppStore } from '@/store/useAppStore'
import { goTo, hostOf, showSide, useBrowser, useSide } from './browserStore'

const STEP = 150
const HOUR = 3_600_000

const dayOf = (at: number): string => new Date(at).toDateString()
function dayName(at: number): string {
  const yesterday = new Date()
  yesterday.setDate(yesterday.getDate() - 1)
  if (dayOf(at) === dayOf(Date.now())) return 'Today'
  if (dayOf(at) === yesterday.toDateString()) return 'Yesterday'
  return new Date(at).toLocaleDateString('en', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
}

export function HistoryButton(): JSX.Element {
  const open = useSide() === 'history'
  return (
    <button type="button" className="web-side-button" aria-label="History" title="History (Ctrl+H)" aria-pressed={open} onClick={() => showSide(open ? null : 'history')}>
      <History />
    </button>
  )
}

/** Every page seen before, by day, the newest first */
export function HistoryPanel({ tabId }: { tabId: string }): JSX.Element {
  const history = useBrowser((s) => s.history)
  const keep = useBrowser((s) => s.keepHistory)
  const hour12 = !useAppStore((s) => s.config.settings.clock24h)
  const [words, setWords] = useState('')
  const [count, setCount] = useState(STEP)
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)

  const found = useMemo(() => {
    const parts = words.toLowerCase().split(/\s+/).filter(Boolean)
    return parts.length === 0 ? history : history.filter((h) => parts.every((p) => `${h.title} ${h.url}`.toLowerCase().includes(p)))
  }, [history, words])
  const days = useMemo(() => {
    const groups: Array<{ name: string; pages: typeof found }> = []
    for (const page of found.slice(0, count)) {
      const name = dayName(page.at)
      if (groups.at(-1)?.name === name) groups.at(-1)!.pages.push(page)
      else groups.push({ name, pages: [page] })
    }
    return groups
  }, [found, count])

  const clearSince = (since: number): void => useBrowser.setState((s) => ({ history: s.history.filter((h) => h.at < since) }))
  const clearAll = async (): Promise<void> => {
    const sure = await useAppStore.getState().confirm({
      title: 'Clear all history?',
      message: 'Every page is removed from the list. This cannot be undone. Your bookmarks and sign-ins stay.',
      confirmLabel: 'Clear All',
      variant: 'warning'
    })
    if (sure) useBrowser.setState({ history: [] })
  }

  return (
    <section className="web-downloads web-history" aria-label="History">
      <header>
        <h2>History</h2>
        {history.length > 0 && (
          <button type="button" className="web-clear" aria-haspopup="menu" onClick={(e) => {
            const { left, bottom } = e.currentTarget.getBoundingClientRect()
            setMenu({ x: left, y: bottom + 4 })
          }}>
            Clear
          </button>
        )}
        <button type="button" aria-label="Close history" title="Close history" onClick={() => showSide(null)}>
          <X />
        </button>
      </header>
      <input
        aria-label="Search history"
        placeholder="Search history"
        value={words}
        onChange={(e) => {
          setWords(e.target.value)
          setCount(STEP)
        }}
      />
      {!keep && <p className="web-downloads-empty">History is off, so new pages are not added. You can turn it on in Settings, under Browser.</p>}
      {found.length === 0 && (keep || words) && <p className="web-downloads-empty">{words ? 'No page matches that.' : 'Pages you visit show up here.'}</p>}
      <div className="web-history-list">
        {days.map((day) => (
          <section key={day.name}>
            <h3>{day.name}</h3>
            <ul>
              {day.pages.map((page) => (
                <li key={`${page.at} ${page.url}`}>
                  <button
                    type="button"
                    className="web-history-page"
                    title={`${page.title}\n${page.url}`}
                    onClick={() => goTo(tabId, page.url)}
                    onAuxClick={(e) => e.button === 1 && useAppStore.getState().openWeb(page.url)}
                  >
                    <time>{new Date(page.at).toLocaleTimeString('en', { hour: 'numeric', minute: '2-digit', hour12 })}</time>
                    <span>
                      <strong>{page.title || page.url}</strong>
                      <small>{hostOf(page.url)}</small>
                    </span>
                  </button>
                  <button
                    type="button"
                    aria-label={`Remove ${page.title || page.url} from history`}
                    title="Remove from history"
                    onClick={() => useBrowser.setState((s) => ({ history: s.history.filter((h) => h !== page) }))}
                  >
                    <X />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
        {found.length > count && (
          <button type="button" className="web-clear" onClick={() => setCount(count + STEP)}>Show more</button>
        )}
      </div>
      {menu && (
        <ContextMenu
          {...menu}
          onClose={() => setMenu(null)}
          items={[
            { label: 'Last hour', onClick: () => clearSince(Date.now() - HOUR) },
            { label: 'Today', onClick: () => clearSince(new Date().setHours(0, 0, 0, 0)) },
            { label: 'All history', danger: true, icon: <Trash2 className="w-3.5 h-3.5" />, onClick: () => void clearAll() }
          ]}
        />
      )}
    </section>
  )
}
