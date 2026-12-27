import { useEffect, useRef, useState } from 'react'
import { ChevronDown, Compass, CornerLeftUp, Folder, FolderPlus, Globe2, Pencil, Trash2 } from 'lucide-react'
import type { Bookmark, BookmarkFolder } from '@shared/browser'
import { ContextMenu, type ContextMenuItem } from '@/components/ContextMenu'
import { useAppStore } from '@/store/useAppStore'
import { goTo, hostOf, useBrowser } from './browserStore'

const DRAG_TYPE = 'application/x-reves-bookmark'
const icon = 'w-3.5 h-3.5'

const patch = (url: string, change: Partial<Bookmark>): void =>
  useBrowser.setState((s) => ({ bookmarks: s.bookmarks.map((b) => (b.url === url ? { ...b, ...change } : b)) }))

/** Asks for a name, and puts the bookmark in the new folder if there is one */
async function addFolder(url?: string): Promise<void> {
  const name = (await useAppStore.getState().prompt({ title: 'New bookmark folder', initialValue: '', confirmLabel: 'Create' }))?.trim()
  if (!name) return
  const id = crypto.randomUUID()
  useBrowser.setState((s) => ({ folders: [...s.folders, { id, name: name.slice(0, 200) }] }))
  if (url) patch(url, { folder: id })
}

async function renameFolder(folder: BookmarkFolder): Promise<void> {
  const name = (await useAppStore.getState().prompt({ title: 'Rename folder', initialValue: folder.name, confirmLabel: 'Rename' }))?.trim()
  if (name) useBrowser.setState((s) => ({ folders: s.folders.map((f) => (f.id === folder.id ? { ...f, name: name.slice(0, 200) } : f)) }))
}

/** Its bookmarks go back to the bar, so nothing is lost */
const removeFolder = (id: string): void =>
  useBrowser.setState((s) => ({
    folders: s.folders.filter((f) => f.id !== id),
    bookmarks: s.bookmarks.map((b) => (b.folder === id ? { ...b, folder: undefined } : b))
  }))

async function renameBookmark(page: Bookmark): Promise<void> {
  const title = (await useAppStore.getState().prompt({ title: 'Rename bookmark', initialValue: page.title, confirmLabel: 'Rename' }))?.trim()
  if (title) patch(page.url, { title })
}

function bookmarkMenu(page: Bookmark, folders: BookmarkFolder[]): ContextMenuItem[] {
  const others = folders.filter((f) => f.id !== page.folder)
  return [
    { label: 'Open in new tab', icon: <Compass className={icon} />, onClick: () => useAppStore.getState().openWeb(page.url) },
    { label: 'Rename', icon: <Pencil className={icon} />, onClick: () => void renameBookmark(page) },
    { separator: true },
    ...others.map((f) => ({ label: `Move to ${f.name}`, icon: <Folder className={icon} />, onClick: () => patch(page.url, { folder: f.id }) })),
    ...(page.folder ? [{ label: 'Move out of folder', icon: <CornerLeftUp className={icon} />, onClick: () => patch(page.url, { folder: undefined }) }] : []),
    { label: 'Move to new folder', icon: <FolderPlus className={icon} />, onClick: () => void addFolder(page.url) },
    { separator: true },
    { label: 'Remove', danger: true, icon: <Trash2 className={icon} />, onClick: () => useBrowser.getState().toggleBookmark(page) }
  ]
}

const drag = (page: Bookmark) => (e: React.DragEvent): void => {
  e.stopPropagation()
  e.dataTransfer.setData(DRAG_TYPE, page.url)
  e.dataTransfer.effectAllowed = 'move'
}
/** Takes a dragged bookmark into a folder, or onto the bar */
const take = (folder: string | undefined): Pick<React.HTMLAttributes<HTMLElement>, 'onDragOver' | 'onDragLeave' | 'onDrop'> => ({
  onDragOver: (e) => {
    if (!e.dataTransfer.types.includes(DRAG_TYPE)) return
    e.preventDefault()
    e.stopPropagation()
    e.currentTarget.dataset.over = 'true'
  },
  onDragLeave: (e) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) delete e.currentTarget.dataset.over
  },
  onDrop: (e) => {
    delete e.currentTarget.dataset.over
    const url = e.dataTransfer.getData(DRAG_TYPE)
    if (!url) return
    e.preventDefault()
    e.stopPropagation()
    patch(url, { folder })
  }
})

export function Bookmarks({ tabId }: { tabId: string }): JSX.Element {
  const { bookmarks, folders } = useBrowser()
  const [menu, setMenu] = useState<{ x: number; y: number; items: ContextMenuItem[] } | null>(null)
  const [open, setOpen] = useState<{ id: string; x: number; y: number } | null>(null)
  const showMenu = (e: React.MouseEvent, items: ContextMenuItem[]): void => {
    e.preventDefault()
    e.stopPropagation()
    setOpen(null)
    setMenu({ x: e.clientX, y: e.clientY, items })
  }
  return (
    <nav
      className="web-bookmarks"
      aria-label="Bookmarks"
      {...take(undefined)}
      onContextMenu={(e) => showMenu(e, [{ label: 'New folder', icon: <FolderPlus className={icon} />, onClick: () => void addFolder() }])}
    >
      <button type="button" className="web-new-folder" aria-label="New bookmark folder" title="New bookmark folder" onClick={() => void addFolder()}>
        <FolderPlus />
      </button>
      {folders.map((f) => (
        <button
          key={f.id}
          type="button"
          data-folder={f.id}
          aria-haspopup="true"
          aria-expanded={open?.id === f.id}
          title={f.name}
          {...take(f.id)}
          // Before the open list hears it and closes itself
          onMouseDown={(e) => open?.id === f.id && e.stopPropagation()}
          onClick={(e) => {
            const { left, bottom } = e.currentTarget.getBoundingClientRect()
            setOpen(open?.id === f.id ? null : { id: f.id, x: left, y: bottom + 4 })
          }}
          onContextMenu={(e) =>
            showMenu(e, [
              { label: 'Rename', icon: <Pencil className={icon} />, onClick: () => void renameFolder(f) },
              { label: 'Remove folder, keep bookmarks', danger: true, icon: <Trash2 className={icon} />, onClick: () => removeFolder(f.id) }
            ])
          }
        >
          <Folder />
          <span>{f.name}</span>
          <ChevronDown />
        </button>
      ))}
      {bookmarks
        .filter((b) => !b.folder)
        .map((page) => (
          <button
            key={page.url}
            type="button"
            draggable
            title={`${page.title}\n${page.url}`}
            onDragStart={drag(page)}
            onClick={() => goTo(tabId, page.url)}
            onAuxClick={(e) => e.button === 1 && useAppStore.getState().openWeb(page.url)}
            onContextMenu={(e) => showMenu(e, bookmarkMenu(page, folders))}
          >
            <Globe2 />
            <span>{page.title}</span>
          </button>
        ))}
      {bookmarks.length + folders.length === 0 && <small>The star keeps a page here.</small>}
      {open && <FolderList folderId={open.id} tabId={tabId} x={open.x} y={open.y} onClose={() => setOpen(null)} />}
      {menu && <ContextMenu {...menu} onClose={() => setMenu(null)} />}
    </nav>
  )
}

/** The bookmarks in a folder, under its button */
export function FolderList({ folderId, tabId, x, y, onClose }: { folderId: string; tabId: string; x: number; y: number; onClose: () => void }): JSX.Element {
  const { bookmarks, folders } = useBrowser()
  const ref = useRef<HTMLDivElement>(null)
  const [menu, setMenu] = useState<{ x: number; y: number; page: Bookmark } | null>(null)
  const pages = bookmarks.filter((b) => b.folder === folderId)
  const close = useRef(onClose)
  close.current = onClose

  useEffect(() => {
    const onDown = (e: MouseEvent): void => {
      if (!ref.current?.contains(e.target as Node)) close.current()
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') close.current()
    }
    document.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [])

  return (
    <div ref={ref} onContextMenu={(e) => e.stopPropagation()}>
      <div
        className="web-folder"
        aria-label={folders.find((f) => f.id === folderId)?.name}
        role="group"
        style={{ left: Math.max(8, Math.min(x, window.innerWidth - 288)), top: y, maxHeight: Math.max(120, window.innerHeight - y - 16) }}
      >
        {pages.map((page) => (
          <button
            key={page.url}
            type="button"
            draggable
            title={`${page.title}\n${page.url}`}
            onDragStart={drag(page)}
            onClick={() => {
              onClose()
              goTo(tabId, page.url)
            }}
            onAuxClick={(e) => e.button === 1 && useAppStore.getState().openWeb(page.url)}
            onContextMenu={(e) => {
              e.preventDefault()
              setMenu({ x: e.clientX, y: e.clientY, page })
            }}
          >
            <Globe2 />
            <span>{page.title}</span>
            <small>{hostOf(page.url)}</small>
          </button>
        ))}
        {pages.length === 0 && <p>Empty. Drag a bookmark onto the folder, or right-click one to move it.</p>}
      </div>
      {menu && <ContextMenu x={menu.x} y={menu.y} items={bookmarkMenu(menu.page, folders)} onClose={() => setMenu(null)} />}
    </div>
  )
}
