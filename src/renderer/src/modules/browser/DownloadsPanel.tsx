import { useEffect } from 'react'
import { create } from 'zustand'
import { CircleAlert, Download as DownloadIcon, File as FileIcon, FolderOpen, X } from 'lucide-react'
import type { Download } from '@shared/browser'
import { formatFileSize } from '@shared/utils'
import { useAppStore } from '@/store/useAppStore'
import { hostOf, showSide, useSide } from './browserStore'

/** Downloads since Rêves was opened, the newest first. They are not kept after that. */
export const useDownloads = create<{ items: Download[] }>(() => ({ items: [] }))

export function receiveDownload(item: Download): void {
  useDownloads.setState(({ items }) => ({
    items: items.some((d) => d.id === item.id) ? items.map((d) => (d.id === item.id ? item : d)) : [item, ...items]
  }))
}

export async function loadDownloads(): Promise<void> {
  const res = await window.reves.browser?.downloads?.()
  if (res?.data) useDownloads.setState({ items: res.data })
}

async function act(id: number, action: 'show' | 'cancel' | 'remove' | 'drag'): Promise<void> {
  const res = await window.reves.browser.download(id, action)
  if (!res.ok) useAppStore.getState().notify(res.error ?? 'That did not work.', 'error')
  else if (action === 'remove') useDownloads.setState(({ items }) => ({ items: items.filter((d) => d.id !== id) }))
}

export function DownloadsButton(): JSX.Element {
  const items = useDownloads((s) => s.items)
  const open = useSide() === 'downloads'
  const running = items.filter((d) => d.state === 'progressing').length
  const label = running > 0 ? `Downloads, ${running} in progress` : 'Downloads'
  return (
    <button
      type="button"
      className="web-side-button web-downloads-button"
      aria-label={label}
      title={label}
      aria-pressed={open}
      onClick={() => showSide(open ? null : 'downloads')}
    >
      <DownloadIcon />
      {items.length > 0 && <small data-running={running > 0}>{items.length}</small>}
    </button>
  )
}

export function DownloadsPanel(): JSX.Element {
  const items = useDownloads((s) => s.items)
  // Files may have been moved or deleted since
  useEffect(() => void loadDownloads(), [])
  const finished = items.filter((d) => d.state !== 'progressing')

  return (
    <section className="web-downloads" aria-label="Downloads">
      <header>
        <h2>Downloads</h2>
        {finished.length > 0 && (
          <button type="button" className="web-clear" title="The files stay on your computer" onClick={() => finished.forEach((d) => void act(d.id, 'remove'))}>
            Clear list
          </button>
        )}
        <button type="button" aria-label="Close downloads" title="Close downloads" onClick={() => showSide(null)}>
          <X />
        </button>
      </header>
      {items.length === 0 ? (
        <p className="web-downloads-empty">Files you download show up here until you close Rêves.</p>
      ) : (
        <>
          <ul>
            {items.map((d) => (
              <Row key={d.id} item={d} />
            ))}
          </ul>
          {items.some((d) => d.state === 'completed') && <footer>Drag a file into a note, a property, a folder or another program.</footer>}
        </>
      )}
    </section>
  )
}

function Row({ item }: { item: Download }): JSX.Element {
  const { id, name, state, received, total } = item
  const isReady = state === 'completed'
  const status = {
    progressing: total > 0 ? `${formatFileSize(received)} of ${formatFileSize(total)}` : formatFileSize(received),
    completed: [formatFileSize(received), hostOf(item.url)].filter(Boolean).join(' from '),
    failed: 'Could not be downloaded',
    missing: 'Moved or deleted'
  }[state]
  return (
    <li
      data-state={state}
      draggable={isReady}
      title={isReady ? `${item.path}\nDrag it to where you need it` : name}
      onDragStart={(e) => {
        // Windows takes over the drag, so that every program accepts the file
        e.preventDefault()
        void act(id, 'drag').then(loadDownloads)
        // No dragend comes for it, and pages must take the mouse again: a file can be dropped on a website
        window.dispatchEvent(new Event('dragend'))
      }}
    >
      {item.icon ? <img src={item.icon} alt="" draggable={false} /> : state === 'failed' ? <CircleAlert /> : <FileIcon />}
      <div>
        <strong>{name}</strong>
        <small>{status}</small>
        {state === 'progressing' && <progress aria-label={`Progress of ${name}`} max={total || undefined} value={total > 0 ? received : undefined} />}
      </div>
      {isReady && (
        <button type="button" aria-label={`Show ${name} in its folder`} title="Show in folder" onClick={() => void act(id, 'show')}>
          <FolderOpen />
        </button>
      )}
      {state === 'progressing' ? (
        <button type="button" aria-label={`Cancel ${name}`} title="Cancel" onClick={() => void act(id, 'cancel')}>
          <X />
        </button>
      ) : (
        <button type="button" aria-label={`Remove ${name} from the list`} title="Remove from the list. The file stays." onClick={() => void act(id, 'remove')}>
          <X />
        </button>
      )}
    </li>
  )
}
