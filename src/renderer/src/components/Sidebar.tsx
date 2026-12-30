import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowUpDown,
  BookA,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  ChevronsDownUp,
  ExternalLink,
  FilePlus,
  Folder,
  FolderOpen,
  FolderPlus,
  FolderRoot,
  Pencil,
  Pin,
  PinOff,
  Plus,
  RefreshCw,
  Search,
  Star,
  Table2,
  Trash2,
  X
} from 'lucide-react'
import type { FileNode, SortField } from '@shared/types'
import {
  displayFileName,
  isMarkdownPath,
  isSamePath,
  normalizePath,
  sortFileNodes
} from '@shared/utils'
import { FILE_DRAG } from '@/modules/editor/imageDrag'
import { useAppStore } from '@/store/useAppStore'
import { DictionaryPanel } from '@/modules/dictionary/DictionaryPanel'
import { openDictionary, useDictionary } from '@/modules/dictionary/dictionaryStore'
import { SoundPlayer } from '@/modules/radio/SidebarRadio'
import { ContextMenu, type ContextMenuItem } from './ContextMenu'
import { FileTypeIcon } from './IconHelper'
import { SearchHitRow } from '@/modules/home/VaultSearch'
import '@/modules/home/home.css'

function getBaseName(p: string): string {
  return normalizePath(p).split('/').pop() ?? p
}

function getDisplayName(
  name: string,
  isDir: boolean,
  showExt: boolean,
  hideMd: boolean
): string {
  if (isDir) return name
  if (hideMd && isMarkdownPath(name)) return displayFileName(name)
  if (showExt) return name
  const dot = name.lastIndexOf('.')
  return dot > 0 ? name.slice(0, dot) : name
}

function getParentDir(p: string): string {
  const norm = normalizePath(p)
  const idx = norm.lastIndexOf('/')
  return idx <= 0 ? p : p.slice(0, idx)
}


/** Whether a path is a folder itself or anything in it */
function isInside(path: string, folder: string): boolean {
  return `${normalizePath(path)}/`.toLowerCase().startsWith(`${normalizePath(folder)}/`.toLowerCase())
}

interface MenuState {
  x: number
  y: number
  items: ContextMenuItem[]
}

export function Sidebar(): JSX.Element {
  const workspaces = useAppStore((s) => s.config.workspaces)
  const activeWorkspace = useAppStore((s) => s.activeWorkspace)
  const settings = useAppStore((s) => s.config.settings)
  const metadata = useAppStore((s) => s.metadata)
  const dirCache = useAppStore((s) => s.dirCache)
  const selectedPath = useAppStore((s) => s.selectedPath)
  const searchQuery = useAppStore((s) => s.searchQuery)
  const searchHits = useAppStore((s) => s.searchHits)
  const searchResults = useAppStore((s) => s.searchResults)
  const isSearching = useAppStore((s) => s.isSearching)

  const pickAndAddWorkspace = useAppStore((s) => s.pickAndAddWorkspace)
  const openWorkspace = useAppStore((s) => s.openWorkspace)
  const removeWorkspace = useAppStore((s) => s.removeWorkspace)
  const updateSettings = useAppStore((s) => s.updateSettings)
  const refreshDirectory = useAppStore((s) => s.refreshDirectory)
  const toggleFolder = useAppStore((s) => s.toggleFolder)
  const collapseAllFolders = useAppStore((s) => s.collapseAllFolders)
  const setSelectedPath = useAppStore((s) => s.setSelectedPath)
  const setSearchQuery = useAppStore((s) => s.setSearchQuery)
  const createFileInFolder = useAppStore((s) => s.createFileInFolder)
  const createNote = useAppStore((s) => s.createNote)
  const createFolderInFolder = useAppStore((s) => s.createFolderInFolder)
  const renameEntry = useAppStore((s) => s.renameEntry)
  const deleteEntry = useAppStore((s) => s.deleteEntry)
  const moveEntry = useAppStore((s) => s.moveEntry)
  const copyEntry = useAppStore((s) => s.copyEntry)
  const openExternal = useAppStore((s) => s.openExternal)
  const revealInExplorer = useAppStore((s) => s.revealInExplorer)
  const togglePinPath = useAppStore((s) => s.togglePinPath)
  const toggleFavoritePath = useAppStore((s) => s.toggleFavoritePath)
  const openFileTab = useAppStore((s) => s.openFileTab)

  const dictionaryOpen = useDictionary((s) => s.open)
  const [wsMenuOpen, setWsMenuOpen] = useState(false)
  const [sortMenuOpen, setSortMenuOpen] = useState(false)
  const [pinnedOpen, setPinnedOpen] = useState(true)
  const [recentsOpen, setRecentsOpen] = useState(false)
  const [contextMenu, setContextMenu] = useState<MenuState | null>(null)
  const [draggedPath, setDraggedPath] = useState<string | null>(null)
  /** The folder a drop would go to */
  const [dragOverPath, setDragOverPath] = useState<string | null>(null)

  const wsRef = useRef<HTMLDivElement>(null)
  const sortRef = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const onDown = (e: MouseEvent): void => {
      if (wsRef.current && !wsRef.current.contains(e.target as Node)) setWsMenuOpen(false)
      if (sortRef.current && !sortRef.current.contains(e.target as Node)) setSortMenuOpen(false)
    }
    window.addEventListener('mousedown', onDown)
    return () => window.removeEventListener('mousedown', onDown)
  }, [])

  useEffect(() => {
    // Shortly after, in case the sidebar was only just opened
    const focus = (): void => {
      useDictionary.setState({ open: false })
      setTimeout(() => searchRef.current?.focus(), 60)
    }
    window.addEventListener('reves:focus-sidebar-search', focus)
    return () => window.removeEventListener('reves:focus-sidebar-search', focus)
  }, [])

  const sortWithPins = (nodes: FileNode[]): FileNode[] => {
    const sorted = sortFileNodes(nodes, settings.sortBy, settings.sortOrder)
    const pinnedSet = new Set(metadata.pinnedPaths.map((p) => normalizePath(p).toLowerCase()))
    const pinned = sorted.filter((n) => pinnedSet.has(normalizePath(n.path).toLowerCase()))
    const unpinned = sorted.filter((n) => !pinnedSet.has(normalizePath(n.path).toLowerCase()))
    return [...pinned, ...unpinned]
  }

  const rootEntries = useMemo(() => {
    if (!activeWorkspace) return []
    const raw = dirCache[activeWorkspace.path] ?? []
    return sortWithPins(raw)
  }, [activeWorkspace, dirCache, settings.sortBy, settings.sortOrder, metadata.pinnedPaths])

  const getCreationParent = (): string => {
    if (!activeWorkspace) return ''
    if (!selectedPath) return activeWorkspace.path
    // If selectedPath is a directory in dirCache or expanded, use it; otherwise use its parent
    const isCachedDir =
      Object.keys(dirCache).some((k) => isSamePath(k, selectedPath)) ||
      rootEntries.some((n) => isSamePath(n.path, selectedPath) && n.isDirectory)
    if (isCachedDir) return selectedPath
    // Check inside any cached folder
    for (const nodes of Object.values(dirCache)) {
      const match = nodes.find((n) => isSamePath(n.path, selectedPath))
      if (match) return match.isDirectory ? match.path : getParentDir(match.path)
    }
    return activeWorkspace.path
  }

  const openEntryMenu = (e: React.MouseEvent, node: FileNode): void => {
    e.preventDefault()
    e.stopPropagation()
    setSelectedPath(node.path)
    const isPinned = metadata.pinnedPaths.some((p) => isSamePath(p, node.path))
    const isFav = metadata.favoritePaths.some((p) => isSamePath(p, node.path))

    const items: ContextMenuItem[] = []
    if (node.isDirectory) {
      items.push(
        {
          label: 'New Note',
          icon: <FilePlus className="w-3.5 h-3.5" />,
          onClick: () => createFileInFolder(node.path)
        },
        {
          label: 'New Folder',
          icon: <FolderPlus className="w-3.5 h-3.5" />,
          onClick: () => createFolderInFolder(node.path)
        },
        {
          label: 'New Base',
          icon: <Table2 className="w-3.5 h-3.5" />,
          onClick: () => createFileInFolder(node.path, 'Untitled.base')
        },
        {
          label: isPinned ? 'Unpin from Top of Folder' : 'Pin to Top of Folder',
          icon: isPinned ? <PinOff className="w-3.5 h-3.5" /> : <Pin className="w-3.5 h-3.5" />,
          onClick: () => togglePinPath(node.path)
        },
        { separator: true }
      )
    } else {
      items.push(
        {
          label: 'Open in Tab',
          icon: <FileTypeIcon extension={node.extension} />,
          onClick: () => openFileTab(node.path, node.name)
        },
        {
          label: isPinned ? 'Unpin from Top of Folder' : 'Pin to Top of Folder',
          icon: isPinned ? <PinOff className="w-3.5 h-3.5" /> : <Pin className="w-3.5 h-3.5" />,
          onClick: () => togglePinPath(node.path)
        },
        {
          label: isFav ? 'Remove from Favorites' : 'Add to Favorites',
          icon: <Star className={`w-3.5 h-3.5 ${isFav ? 'text-[#d49a47] fill-[#d49a47]' : ''}`} />,
          onClick: () => toggleFavoritePath(node.path)
        },
        { separator: true }
      )
    }

    items.push(
      {
        label: 'Open Externally',
        icon: <ExternalLink className="w-3.5 h-3.5" />,
        onClick: () => openExternal(node.path)
      },
      {
        label: 'Reveal in Explorer',
        icon: <FolderOpen className="w-3.5 h-3.5" />,
        onClick: () => revealInExplorer(node.path)
      },
      { separator: true },
      {
        label: 'Duplicate',
        icon: <Copy className="w-3.5 h-3.5" />,
        onClick: () => copyEntry(node.path, getParentDir(node.path))
      },
      {
        label: 'Rename',
        icon: <Pencil className="w-3.5 h-3.5" />,
        shortcut: 'F2',
        onClick: () => renameEntry(node.path, node.name, node.isDirectory)
      },
      {
        label: settings.deleteMode === 'trash' ? 'Move to Recycle Bin' : 'Delete Permanently',
        icon: <Trash2 className="w-3.5 h-3.5" />,
        danger: true,
        onClick: () => deleteEntry(node.path, node.name, node.isDirectory)
      }
    )

    setContextMenu({ x: e.clientX, y: e.clientY, items })
  }

  const openRootMenu = (e: React.MouseEvent): void => {
    if (!activeWorkspace) return
    e.preventDefault()
    setContextMenu({
      x: e.clientX,
      y: e.clientY,
      items: [
        {
          label: 'New Note',
          icon: <FilePlus className="w-3.5 h-3.5" />,
          onClick: () => createFileInFolder(activeWorkspace.path)
        },
        {
          label: 'New Folder',
          icon: <FolderPlus className="w-3.5 h-3.5" />,
          onClick: () => createFolderInFolder(activeWorkspace.path)
        },
        {
          label: 'New Base',
          icon: <Table2 className="w-3.5 h-3.5" />,
          onClick: () => createFileInFolder(activeWorkspace.path, 'Untitled.base')
        },
        { separator: true },
        {
          label: 'Reveal Workspace in Explorer',
          icon: <FolderOpen className="w-3.5 h-3.5" />,
          onClick: () => revealInExplorer(activeWorkspace.path)
        },
        {
          label: 'Refresh',
          icon: <RefreshCw className="w-3.5 h-3.5" />,
          onClick: () => refreshDirectory(activeWorkspace.path)
        }
      ]
    })
  }

  const handleSortSelect = (field: SortField): void => {
    if (settings.sortBy === field) {
      updateSettings({ sortOrder: settings.sortOrder === 'asc' ? 'desc' : 'asc' })
    } else {
      updateSettings({ sortBy: field, sortOrder: 'asc' })
    }
    setSortMenuOpen(false)
  }

  const endDrag = (): void => {
    setDraggedPath(null)
    setDragOverPath(null)
  }

  const startDrag = (e: React.DragEvent, node: FileNode, label: string): void => {
    e.dataTransfer.setData(FILE_DRAG, node.path)
    e.dataTransfer.setData('text/plain', node.path)
    // A property of a note takes a link to it
    e.dataTransfer.effectAllowed = 'copyMove'
    // A small label follows the pointer, so the folders below stay readable
    const chip = document.createElement('div')
    chip.className = 'reves-drag-chip'
    chip.textContent = label
    document.body.append(chip)
    e.dataTransfer.setDragImage(chip, -12, -4)
    setTimeout(() => {
      chip.remove()
      // Changing the row while the drag starts can cancel it
      setDraggedPath(node.path)
    })
  }

  /** The folder under the pointer. A file stands for the folder it is in. */
  const folderAt = (e: React.DragEvent): string | null =>
    (e.target as Element).closest<HTMLElement>('[data-dir]')?.dataset.dir ?? activeWorkspace?.path ?? null

  const canMoveTo = (source: string, dir: string): boolean =>
    !isSamePath(getParentDir(source), dir) && !isInside(dir, source)

  // One handler for the whole list. With one on each row as well, they fought over the highlight.
  const handleDragOver = (e: React.DragEvent): void => {
    const isFromOutside = !draggedPath && e.dataTransfer.types.includes('Files')
    if (!isFromOutside && !e.dataTransfer.types.includes(FILE_DRAG)) return
    e.preventDefault()
    const dir = folderAt(e)
    if (isFromOutside) {
      e.dataTransfer.dropEffect = dir ? 'copy' : 'none'
      setDragOverPath(dir)
      return
    }
    const isAllowed = dir !== null && draggedPath !== null && canMoveTo(draggedPath, dir)
    e.dataTransfer.dropEffect = isAllowed ? 'move' : 'none'
    setDragOverPath(isAllowed ? dir : null)
  }

  const handleDragLeave = (e: React.DragEvent): void => {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return
    setDragOverPath(null)
  }

  /** Files from Windows, or from the browser's downloads */
  const importInto = async (dir: string, files: File[]): Promise<void> => {
    const { notify, refreshDirectory } = useAppStore.getState()
    const res = await window.reves.fs.importFiles(dir, files)
    await refreshDirectory(dir)
    if (!res.ok || !res.data) {
      notify(res.error ?? 'The files could not be copied.', 'error')
      return
    }
    const { copied, inside } = res.data
    if (copied.length > 0) notify(copied.length === 1 ? `Copied "${copied[0].split(/[\\/]/).pop()}"` : `Copied ${copied.length} items`, 'success')
    for (const path of inside) if (canMoveTo(path, dir)) await moveEntry(path, dir)
  }

  const handleDrop = (e: React.DragEvent): void => {
    const source = e.dataTransfer.getData(FILE_DRAG)
    const dir = folderAt(e)
    // Read now, as the browser empties it afterwards
    const files = [...e.dataTransfer.files]
    endDrag()
    if (!source && dir && files.length > 0) {
      e.preventDefault()
      void importInto(dir, files)
    }
    if (!source) return
    e.preventDefault()
    if (dir && canMoveTo(source, dir)) void moveEntry(source, dir)
  }

  const renderTreeNodes = (nodes: FileNode[], depth = 0): JSX.Element[] => {
    return nodes.map((node) => {
      const isExpanded =
        node.isDirectory && metadata.expandedFolders.some((p) => isSamePath(p, node.path))
      const isSelected = selectedPath !== null && isSamePath(selectedPath, node.path)
      const isDragOver = dragOverPath !== null && isSamePath(dragOverPath, node.path)
      const isDragged = draggedPath !== null && isSamePath(draggedPath, node.path)
      const displayName = getDisplayName(
        node.name,
        node.isDirectory,
        settings.showFileExtensions,
        settings.hideMarkdownExtension
      )
      const isPinned = metadata.pinnedPaths.some((p) => isSamePath(p, node.path))
      const isFav = !node.isDirectory && metadata.favoritePaths.some((p) => isSamePath(p, node.path))
      const children = isExpanded ? sortWithPins(dirCache[node.path] ?? []) : []

      return (
        <div
          key={node.path}
          data-dir={node.isDirectory ? node.path : undefined}
          className={isDragOver ? 'rounded-[4px] bg-accent-soft' : undefined}
        >
          <div
            draggable
            onDragStart={(e) => startDrag(e, node, displayName)}
            onDragEnd={endDrag}
            onClick={() => {
              setSelectedPath(node.path)
              if (node.isDirectory) {
                toggleFolder(node.path)
              } else {
                openFileTab(node.path, node.name)
              }
            }}
            onContextMenu={(e) => openEntryMenu(e, node)}
            style={{ paddingLeft: `${8 + depth * 14}px` }}
            className={`group flex items-center gap-1.5 pr-2 py-[4px] mx-1 rounded-[4px] cursor-pointer text-[12.5px] transition-colors ${
              isSelected
                ? 'bg-bg-active text-fg-primary'
                : isDragOver
                  ? 'text-fg-primary'
                  : draggedPath
                    ? 'text-fg-secondary'
                    : 'text-fg-secondary hover:bg-bg-hover hover:text-fg-primary'
            } ${isDragged ? 'opacity-40' : ''}`}
          >
            {node.isDirectory ? (
              <span className="w-3.5 h-3.5 flex items-center justify-center shrink-0 text-fg-subtle">
                {isExpanded ? (
                  <ChevronDown className="w-3 h-3" />
                ) : (
                  <ChevronRight className="w-3 h-3" />
                )}
              </span>
            ) : (
              <span className="w-3.5 shrink-0" />
            )}

            {node.isDirectory ? (
              isExpanded ? (
                <FolderOpen className="w-3.5 h-3.5 shrink-0 text-accent/80" />
              ) : (
                <Folder className="w-3.5 h-3.5 shrink-0 text-fg-muted" />
              )
            ) : (
              <FileTypeIcon extension={node.extension} className="w-3.5 h-3.5 shrink-0" />
            )}

            <span className="truncate flex-1">
              {displayName}
            </span>

            {isFav && <Star className="w-2.5 h-2.5 shrink-0 text-[#d49a47] fill-[#d49a47] opacity-80" />}
            {isPinned && <Pin className="w-2.5 h-2.5 shrink-0 text-accent opacity-75" />}
          </div>

          {isExpanded && (
            <div>
              {children.length > 0 ? (
                renderTreeNodes(children, depth + 1)
              ) : (
                <div
                  style={{ paddingLeft: `${26 + depth * 14}px` }}
                  className="py-1 text-2xs text-fg-subtle italic"
                >
                  Empty folder
                </div>
              )}
            </div>
          )}
        </div>
      )
    })
  }

  return (
    <aside className="h-full w-full bg-bg-sidebar flex flex-col border-r border-border-subtle overflow-hidden">
      {/* Workspace switcher */}
      <div className="relative shrink-0 px-2 pt-2 pb-1.5" ref={wsRef}>
        <button
          type="button"
          onClick={() => setWsMenuOpen((o) => !o)}
          className="w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-md hover:bg-bg-hover transition-colors text-left"
        >
          <div className="flex items-center gap-2 min-w-0">
            <FolderRoot className="w-3.5 h-3.5 text-accent shrink-0" />
            <span className="text-xs font-semibold text-fg-primary truncate">
              {activeWorkspace ? activeWorkspace.name : 'Select Workspace'}
            </span>
          </div>
          <ChevronDown className="w-3.5 h-3.5 text-fg-muted shrink-0" />
        </button>

        {wsMenuOpen && (
          <div className="absolute left-2 right-2 top-full mt-1 z-40 max-h-[calc(100vh-88px)] overflow-y-auto overscroll-contain rounded-md bg-bg-elevated border border-border-default shadow-xl shadow-black/40 py-1 animate-fade-in">
            <div className="px-2.5 py-1 text-2xs font-medium uppercase tracking-wider text-fg-subtle">
              Workspaces
            </div>
            {workspaces.length === 0 ? (
              <div className="px-2.5 py-1.5 text-xs text-fg-muted">No workspaces yet.</div>
            ) : (
              workspaces.map((ws) => {
                const isCurrent = ws.id === activeWorkspace?.id
                return (
                  <div
                    key={ws.id}
                    className={`group flex items-center justify-between gap-1 px-2.5 py-1.5 text-xs transition-colors ${
                      isCurrent
                        ? 'bg-accent-soft text-accent'
                        : 'text-fg-secondary hover:bg-bg-hover hover:text-fg-primary'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setWsMenuOpen(false)
                        openWorkspace(ws.id)
                      }}
                      className="flex-1 min-w-0 text-left"
                    >
                      <div className="truncate font-medium">{ws.name}</div>
                      <div className="truncate text-2xs text-fg-subtle">{ws.path}</div>
                    </button>
                    <button
                      type="button"
                      title="Remove from list"
                      onClick={(e) => {
                        e.stopPropagation()
                        setWsMenuOpen(false)
                        removeWorkspace(ws.id)
                      }}
                      className="opacity-0 group-hover:opacity-100 p-1 rounded hover:bg-bg-active text-fg-muted hover:text-status-danger transition-all"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                )
              })
            )}
            <div className="my-1 border-t border-border-subtle" />
            <button
              type="button"
              onClick={() => {
                setWsMenuOpen(false)
                pickAndAddWorkspace()
              }}
              className="w-full flex items-center gap-2 px-2.5 py-1.5 text-xs text-fg-primary hover:bg-bg-hover transition-colors"
            >
              <Plus className="w-3.5 h-3.5 text-accent" />
              <span>Open Folder as Workspace...</span>
            </button>
          </div>
        )}
      </div>

      {/* Empty state if no workspace is selected */}
      {dictionaryOpen ? (
        <DictionaryPanel />
      ) : !activeWorkspace ? (
        <div className="flex-1 flex flex-col items-center justify-center px-5 text-center">
          <div className="w-10 h-10 rounded-lg bg-bg-elevated border border-border-default flex items-center justify-center mb-3">
            <FolderRoot className="w-5 h-5 text-accent" />
          </div>
          <p className="text-xs font-medium text-fg-primary">No workspace open</p>
          <p className="mt-1 text-2xs text-fg-muted leading-relaxed">
            Choose any existing folder on your computer. Your files stay in their original location.
          </p>
          <button
            type="button"
            onClick={pickAndAddWorkspace}
            className="mt-4 px-3 py-1.5 rounded-md bg-accent text-accent-fg hover:bg-accent-hover text-xs font-medium transition-colors"
          >
            Open Folder...
          </button>
        </div>
      ) : (
        <>
          {/* Explorer toolbar */}
          <div className="shrink-0 flex items-center justify-between px-2 pb-1.5">
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                title={
                  settings.defaultNewNoteFolder
                    ? `New Note in ${settings.defaultNewNoteFolder}`
                    : 'New Note'
                }
                onClick={() =>
                  settings.defaultNewNoteFolder
                    ? createNote()
                    : createFileInFolder(getCreationParent())
                }
                className="w-6 h-6 rounded flex items-center justify-center text-fg-muted hover:text-fg-primary hover:bg-bg-hover transition-colors"
              >
                <FilePlus className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                title="New Folder"
                onClick={() => createFolderInFolder(getCreationParent())}
                className="w-6 h-6 rounded flex items-center justify-center text-fg-muted hover:text-fg-primary hover:bg-bg-hover transition-colors"
              >
                <FolderPlus className="w-3.5 h-3.5" />
              </button>
              <div className="relative" ref={sortRef}>
                <button
                  type="button"
                  title="Sort Order"
                  onClick={() => setSortMenuOpen((o) => !o)}
                  className="w-6 h-6 rounded flex items-center justify-center text-fg-muted hover:text-fg-primary hover:bg-bg-hover transition-colors"
                >
                  <ArrowUpDown className="w-3.5 h-3.5" />
                </button>
                {sortMenuOpen && (
                  <div className="absolute left-0 top-full mt-1 z-40 w-40 rounded-md bg-bg-elevated border border-border-default shadow-xl shadow-black/40 py-1 animate-fade-in">
                    {(['name', 'modified', 'size', 'type'] as SortField[]).map((field) => (
                      <button
                        key={field}
                        type="button"
                        onClick={() => handleSortSelect(field)}
                        className="w-full flex items-center justify-between px-2.5 py-1.5 text-xs text-fg-secondary hover:text-fg-primary hover:bg-bg-hover"
                      >
                        <span className="capitalize">{field}</span>
                        {settings.sortBy === field && (
                          <span className="text-2xs text-accent">
                            {settings.sortOrder === 'asc' ? '↑' : '↓'}
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <button
                type="button"
                title="Collapse All Folders"
                onClick={collapseAllFolders}
                className="w-6 h-6 rounded flex items-center justify-center text-fg-muted hover:text-fg-primary hover:bg-bg-hover transition-colors"
              >
                <ChevronsDownUp className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                title="Refresh Files"
                onClick={() => refreshDirectory(activeWorkspace.path)}
                className="w-6 h-6 rounded flex items-center justify-center text-fg-muted hover:text-fg-primary hover:bg-bg-hover transition-colors"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            </div>
            <button
              type="button"
              title="Dictionary"
              aria-label="Dictionary"
              onClick={() => openDictionary()}
              className="w-6 h-6 rounded flex items-center justify-center text-fg-muted hover:text-fg-primary hover:bg-bg-hover transition-colors"
            >
              <BookA className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Search input */}
          <div className="shrink-0 px-2 pb-2">
            <div className="relative flex items-center">
              <Search className="w-3.5 h-3.5 text-fg-subtle absolute left-2 pointer-events-none" />
              <input
                ref={searchRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                aria-label="Search files and their text"
                placeholder="Search files and text..."
                className="w-full pl-7 pr-6 py-1 rounded bg-bg-input border border-border-subtle focus:border-accent focus:outline-none text-xs text-fg-primary placeholder:text-fg-subtle"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-1.5 text-fg-muted hover:text-fg-primary"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>

          {/* Scrollable explorer area */}
          <div
            className="flex-1 overflow-y-auto pb-2"
            onContextMenu={openRootMenu}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
          >
            {searchQuery.trim() ? (
              <div className="px-1">
                <div className="px-2 py-1 text-2xs font-medium uppercase tracking-wider text-fg-subtle">
                  {isSearching
                    ? 'Searching...'
                    : `${searchHits.length + searchResults.length} match${searchHits.length + searchResults.length === 1 ? '' : 'es'}, most mentions first`}
                </div>
                {searchHits.map((hit) => (
                  <SearchHitRow
                    key={hit.path}
                    hit={hit}
                    query={searchQuery}
                    onOpen={() => openFileTab(hit.path, hit.name)}
                  />
                ))}
                {searchHits.length > 0 && searchResults.length > 0 && (
                  <div className="px-2 pt-2 pb-1 text-2xs font-medium uppercase tracking-wider text-fg-subtle">
                    By name
                  </div>
                )}
                {searchResults.map((item) => (
                  <button
                    key={item.path}
                    type="button"
                    onClick={() => {
                      if (item.isDirectory) {
                        toggleFolder(item.path)
                        setSearchQuery('')
                      } else {
                        openFileTab(item.path, item.name)
                      }
                    }}
                    className="w-full flex items-center gap-2 px-2 py-1.5 rounded-[4px] hover:bg-bg-hover text-left transition-colors"
                  >
                    {item.isDirectory ? (
                      <Folder className="w-3.5 h-3.5 text-fg-muted shrink-0" />
                    ) : (
                      <FileTypeIcon extension={item.extension} className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="text-xs text-fg-primary truncate">
                        {getDisplayName(
                          item.name,
                          item.isDirectory,
                          settings.showFileExtensions,
                          settings.hideMarkdownExtension
                        )}
                      </div>
                      <div className="text-2xs text-fg-subtle truncate">{item.relativePath}</div>
                    </div>
                  </button>
                ))}
                {!isSearching && searchHits.length + searchResults.length === 0 && (
                  <div className="px-2 py-4 text-xs text-fg-subtle text-center">
                    No matching files found.
                  </div>
                )}
              </div>
            ) : (
              <>
                {/* Favorites */}
                {metadata.favoritePaths.length > 0 && (
                  <div className="mb-1.5 border-b border-border-subtle pb-1.5">
                    <button
                      type="button"
                      onClick={() => setPinnedOpen((o) => !o)}
                      className="w-full flex items-center gap-1 px-2.5 py-1 text-2xs font-medium uppercase tracking-wider text-fg-subtle hover:text-fg-muted"
                    >
                      {pinnedOpen ? (
                        <ChevronDown className="w-3 h-3" />
                      ) : (
                        <ChevronRight className="w-3 h-3" />
                      )}
                      <Star className="w-2.5 h-2.5 text-[#d49a47]" />
                      <span>Favorites</span>
                    </button>
                    {pinnedOpen &&
                      metadata.favoritePaths.map((p) => {
                        const name = getBaseName(p)
                        const dot = name.lastIndexOf('.')
                        const ext = dot > 0 ? name.slice(dot) : ''
                        return (
                          <div
                            key={p}
                            onClick={() => openFileTab(p, name)}
                            className="group flex items-center gap-1.5 px-3 py-1 mx-1 rounded-[4px] cursor-pointer text-[12px] text-fg-secondary hover:text-fg-primary hover:bg-bg-hover"
                          >
                            <FileTypeIcon extension={ext} className="w-3.5 h-3.5 shrink-0" />
                            <span className="truncate flex-1">
                              {getDisplayName(
                                name,
                                false,
                                settings.showFileExtensions,
                                settings.hideMarkdownExtension
                              )}
                            </span>
                            <button
                              type="button"
                              title="Remove from Favorites"
                              onClick={(e) => {
                                e.stopPropagation()
                                toggleFavoritePath(p)
                              }}
                              className="opacity-0 group-hover:opacity-100 text-fg-subtle hover:text-fg-primary"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        )
                      })}
                  </div>
                )}

                {/* Main File Tree */}
                <div
                  className={`min-h-[120px] rounded-[4px] transition-colors ${
                    dragOverPath && isSamePath(dragOverPath, activeWorkspace.path)
                      ? 'bg-accent-soft'
                      : ''
                  }`}
                >
                  {rootEntries.length > 0 ? (
                    renderTreeNodes(rootEntries, 0)
                  ) : (
                    <div className="px-4 py-6 text-center text-xs text-fg-subtle">
                      This folder is empty.
                      <div className="mt-2 flex items-center justify-center gap-2">
                        <button
                          type="button"
                          onClick={() => createFileInFolder(activeWorkspace.path)}
                          className="text-accent hover:underline"
                        >
                          New file
                        </button>
                        <span>·</span>
                        <button
                          type="button"
                          onClick={() => createFolderInFolder(activeWorkspace.path)}
                          className="text-accent hover:underline"
                        >
                          New folder
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>

          {/* Recent files collapsible footer */}
          {metadata.recentPaths.length > 0 && !searchQuery.trim() && (
            <div className="shrink-0 border-t border-border-subtle bg-bg-sidebar">
              <button
                type="button"
                onClick={() => setRecentsOpen((o) => !o)}
                className="w-full flex items-center gap-1.5 px-2.5 py-1.5 text-2xs font-medium uppercase tracking-wider text-fg-subtle hover:text-fg-muted"
              >
                {recentsOpen ? (
                  <ChevronDown className="w-3 h-3" />
                ) : (
                  <ChevronRight className="w-3 h-3" />
                )}
                <Clock className="w-2.5 h-2.5" />
                <span>Recent ({metadata.recentPaths.length})</span>
              </button>
              {recentsOpen && (
                <div className="max-h-36 overflow-y-auto pb-1.5">
                  {metadata.recentPaths.slice(0, 8).map((p) => {
                    const name = getBaseName(p)
                    const dot = name.lastIndexOf('.')
                    const ext = dot > 0 ? name.slice(dot) : ''
                    return (
                      <button
                        key={p}
                        type="button"
                        onClick={() => openFileTab(p, name)}
                        className="w-full flex items-center gap-1.5 px-3 py-1 text-left text-[12px] text-fg-secondary hover:text-fg-primary hover:bg-bg-hover"
                      >
                        <FileTypeIcon extension={ext} className="w-3 h-3 shrink-0" />
                        <span className="truncate">
                          {displayFileName(name, settings.hideMarkdownExtension)}
                        </span>
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
          )}
        </>
      )}

      <SoundPlayer />

      {contextMenu && (
        <ContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          items={contextMenu.items}
          onClose={() => setContextMenu(null)}
        />
      )}
    </aside>
  )
}
