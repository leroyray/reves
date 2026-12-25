import { create } from 'zustand'
import {
  createDefaultLayout,
  createDefaultMetadata,
  DEFAULT_SETTINGS,
  MODULES,
  type AppConfig,
  type AppSettings,
  type CssSnippet,
  type FileNode,
  type LayoutNode,
  type ModuleId,
  type SearchResult,
  type TabItem,
  type Workspace,
  type WorkspaceMetadata
} from '@shared/types'
import { isSamePath, normalizePath, sortFileNodes } from '@shared/utils'
import {
  addOrFocusTab,
  closeOtherTabsInPane,
  closePane,
  closeTabInPane,
  closeTabsForDeletedPath,
  findLeafPane,
  genId,
  getAllLeafPanes,
  getFirstLeafPane,
  moveTabBetweenPanes,
  reorderTabsInPane,
  setActiveTabInPane,
  splitPane,
  togglePinTabInPane,
  updateTabPathsAfterRename
} from '@/utils/layoutTree'

export interface ConfirmOptions {
  title: string
  message: string
  detail?: string
  confirmLabel?: string
  cancelLabel?: string
  variant?: 'danger' | 'warning' | 'default'
}

export interface PromptOptions {
  title: string
  message?: string
  initialValue?: string
  placeholder?: string
  confirmLabel?: string
}

export interface ToastItem {
  id: string
  message: string
  type: 'info' | 'success' | 'error'
}

interface ConfirmRequest extends ConfirmOptions {
  resolve: (value: boolean) => void
}

interface PromptRequest extends PromptOptions {
  resolve: (value: string | null) => void
}

interface AppState {
  initialized: boolean
  config: AppConfig
  activeWorkspace: Workspace | null
  metadata: WorkspaceMetadata
  snippets: CssSnippet[]
  userDataPath: string
  appVersion: string
  platform: string

  // File explorer state
  dirCache: Record<string, FileNode[]>
  selectedPath: string | null
  searchQuery: string
  searchResults: SearchResult[]
  isSearching: boolean
  isLoadingTree: boolean

  // UI feedback
  toasts: ToastItem[]
  confirmRequest: ConfirmRequest | null
  promptRequest: PromptRequest | null
  indexRevision: number

  // Lifecycle
  initialize: () => Promise<void>

  // Toast & Dialog helpers
  notify: (message: string, type?: ToastItem['type']) => void
  dismissToast: (id: string) => void
  confirm: (options: ConfirmOptions) => Promise<boolean>
  resolveConfirm: (accepted: boolean) => void
  prompt: (options: PromptOptions) => Promise<string | null>
  resolvePrompt: (value: string | null) => void

  // Settings
  updateSettings: (patch: Partial<AppSettings>) => Promise<void>
  resetSettings: () => Promise<void>

  // Workspaces
  pickAndAddWorkspace: () => Promise<void>
  openWorkspace: (workspaceId: string, skipConfirm?: boolean) => Promise<void>
  removeWorkspace: (workspaceId: string) => Promise<void>
  renameWorkspace: (workspaceId: string, name: string) => Promise<void>

  // Snippets
  refreshSnippets: () => Promise<void>
  openSnippetsFolder: () => Promise<void>
  createSnippet: (name: string) => Promise<void>
  toggleSnippet: (fileName: string) => Promise<void>

  // File explorer actions
  refreshDirectory: (dirPath?: string) => Promise<void>
  toggleFolder: (folderPath: string) => Promise<void>
  collapseAllFolders: () => void
  setSelectedPath: (path: string | null) => void
  setSearchQuery: (query: string) => Promise<void>
  createFileInFolder: (parentDir: string, defaultName?: string) => Promise<void>
  createFolderInFolder: (parentDir: string, defaultName?: string) => Promise<void>
  renameEntry: (targetPath: string, currentName: string, isDirectory: boolean) => Promise<void>
  deleteEntry: (targetPath: string, name: string, isDirectory: boolean) => Promise<void>
  moveEntry: (sourcePath: string, targetDir: string) => Promise<void>
  copyEntry: (sourcePath: string, targetDir: string) => Promise<void>
  openExternal: (targetPath: string) => Promise<void>
  revealInExplorer: (targetPath: string) => Promise<void>
  togglePinPath: (filePath: string) => void
  toggleFavoritePath: (filePath: string) => void

  // Tabs & Layout
  openModule: (moduleId: ModuleId, paneId?: string) => void
  openFileTab: (filePath: string, title?: string, paneId?: string) => void
  openOrCreateNoteByLink: (rawTarget: string, fromFilePath?: string, paneId?: string) => Promise<void>
  closeTab: (paneId: string, tabId: string) => void
  closeOtherTabs: (paneId: string, keepTabId: string) => void
  activateTab: (paneId: string, tabId: string) => void
  setActivePane: (paneId: string) => void
  togglePinTab: (paneId: string, tabId: string) => void
  reorderTabs: (paneId: string, fromIndex: number, toIndex: number) => void
  moveTabToPane: (fromPaneId: string, tabId: string, toPaneId: string, index?: number) => void
  splitActivePane: (direction: 'horizontal' | 'vertical', paneId?: string, tab?: TabItem) => void
  closeSplitPane: (paneId: string) => void
}

let metadataSaveTimer: ReturnType<typeof setTimeout> | null = null
let fsRefreshTimer: ReturnType<typeof setTimeout> | null = null
const pendingRefreshDirs = new Set<string>()
let unsubFsWatcher: (() => void) | null = null
let unsubIndexWatcher: (() => void) | null = null

function scheduleSaveMetadata(workspace: Workspace | null, metadata: WorkspaceMetadata): void {
  if (!workspace) return
  if (metadataSaveTimer) clearTimeout(metadataSaveTimer)
  metadataSaveTimer = setTimeout(() => {
    window.reves.workspace.saveMetadata(workspace.path, metadata).catch(() => {
      // Ignore transient save errors
    })
  }, 250)
}

function getParentDir(filePath: string): string {
  const norm = normalizePath(filePath)
  const idx = norm.lastIndexOf('/')
  if (idx <= 0) return filePath
  return filePath.slice(0, idx)
}

function getBaseName(filePath: string): string {
  const norm = normalizePath(filePath)
  return norm.split('/').pop() ?? filePath
}

function remapPathList(list: string[], oldPath: string, newPath: string): string[] {
  const oldNorm = normalizePath(oldPath)
  const oldLower = oldNorm.toLowerCase()
  return list.map((item) => {
    const itemNorm = normalizePath(item)
    const itemLower = itemNorm.toLowerCase()
    if (itemLower === oldLower) return newPath
    if (itemLower.startsWith(`${oldLower}/`)) {
      return `${newPath}${itemNorm.slice(oldNorm.length).replace(/\//g, '\\')}`
    }
    return item
  })
}

function removePathPrefix(list: string[], deletedPath: string): string[] {
  const norm = normalizePath(deletedPath).toLowerCase()
  return list.filter((item) => {
    const itemNorm = normalizePath(item).toLowerCase()
    return itemNorm !== norm && !itemNorm.startsWith(`${norm}/`)
  })
}

export const useAppStore = create<AppState>((set, get) => ({
  initialized: false,
  config: {
    workspaces: [],
    activeWorkspaceId: null,
    settings: { ...DEFAULT_SETTINGS }
  },
  activeWorkspace: null,
  metadata: createDefaultMetadata(),
  snippets: [],
  userDataPath: '',
  appVersion: '0.1.0',
  platform: 'win32',

  dirCache: {},
  selectedPath: null,
  searchQuery: '',
  searchResults: [],
  isSearching: false,
  isLoadingTree: false,

  toasts: [],
  confirmRequest: null,
  promptRequest: null,
  indexRevision: 0,

  initialize: async () => {
    try {
      const state = await window.reves.app.getInitialState()
      const metadata = state.metadata ?? createDefaultMetadata()

      set({
        initialized: true,
        config: state.config,
        activeWorkspace: state.activeWorkspace,
        metadata,
        snippets: state.snippets,
        userDataPath: state.userDataPath,
        appVersion: state.appVersion,
        platform: state.platform
      })

      if (state.activeWorkspace) {
        await get().refreshDirectory(state.activeWorkspace.path)
        for (const expanded of metadata.expandedFolders) {
          await get().refreshDirectory(expanded)
        }
      }

      if (unsubFsWatcher) unsubFsWatcher()
      unsubFsWatcher = window.reves.fs.onChange((event) => {
        const ws = get().activeWorkspace
        if (!ws || !isSamePath(ws.path, event.workspacePath)) return
        const parent = getParentDir(event.path)
        pendingRefreshDirs.add(parent)
        if (event.event === 'unlinkDir') {
          pendingRefreshDirs.add(event.path)
        }
        if (fsRefreshTimer) clearTimeout(fsRefreshTimer)
        fsRefreshTimer = setTimeout(() => {
          const dirs = Array.from(pendingRefreshDirs)
          pendingRefreshDirs.clear()
          const cache = get().dirCache
          for (const dir of dirs) {
            if (isSamePath(dir, ws.path) || Object.keys(cache).some((k) => isSamePath(k, dir))) {
              get().refreshDirectory(dir)
            }
          }
        }, 180)
      })
      if (unsubIndexWatcher) unsubIndexWatcher()
      unsubIndexWatcher = window.reves.index.onUpdated(() => {
        set((s) => ({ indexRevision: s.indexRevision + 1 }))
      })
    } catch (err) {
      set({ initialized: true })
      get().notify(`Failed to initialize: ${err instanceof Error ? err.message : String(err)}`, 'error')
    }
  },

  notify: (message, type = 'info') => {
    const id = genId('toast')
    set((s) => ({ toasts: [...s.toasts.slice(-3), { id, message, type }] }))
    setTimeout(() => {
      get().dismissToast(id)
    }, type === 'error' ? 4800 : 3000)
  },

  dismissToast: (id) => {
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }))
  },

  confirm: (options) =>
    new Promise<boolean>((resolve) => {
      set({ confirmRequest: { ...options, resolve } })
    }),

  resolveConfirm: (accepted) => {
    const req = get().confirmRequest
    set({ confirmRequest: null })
    req?.resolve(accepted)
  },

  prompt: (options) =>
    new Promise<string | null>((resolve) => {
      set({ promptRequest: { ...options, resolve } })
    }),

  resolvePrompt: (value) => {
    const req = get().promptRequest
    set({ promptRequest: null })
    req?.resolve(value)
  },

  updateSettings: async (patch) => {
    const prev = get().config.settings
    // Optimistic update
    set((s) => ({
      config: { ...s.config, settings: { ...s.config.settings, ...patch } }
    }))
    const res = await window.reves.settings.update(patch)
    if (!res.ok) {
      set((s) => ({ config: { ...s.config, settings: prev } }))
      get().notify(res.error ?? 'Failed to save settings', 'error')
      return
    }
    if (patch.showHiddenFiles !== undefined && get().activeWorkspace) {
      const ws = get().activeWorkspace!
      const expanded = [ws.path, ...get().metadata.expandedFolders]
      await Promise.all(expanded.map((dir) => get().refreshDirectory(dir)))
    }
  },

  resetSettings: async () => {
    const ok = await get().confirm({
      title: 'Reset all settings?',
      message: 'This restores appearance, sidebar, and safety preferences to their defaults.',
      detail: 'Your workspaces and files on disk will not be affected.',
      confirmLabel: 'Reset Settings',
      variant: 'warning'
    })
    if (!ok) return
    const res = await window.reves.settings.reset()
    if (res.ok && res.data) {
      set((s) => ({ config: { ...s.config, settings: res.data! } }))
      get().notify('Settings reset to defaults.', 'success')
    } else {
      get().notify(res.error ?? 'Failed to reset settings.', 'error')
    }
  },

  pickAndAddWorkspace: async () => {
    const pick = await window.reves.workspace.pickFolder()
    if (!pick.ok || !pick.data) return
    const res = await window.reves.workspace.add(pick.data)
    if (!res.ok || !res.data) {
      get().notify(res.error ?? 'Failed to open folder as workspace.', 'error')
      return
    }
    set({
      config: res.data.config,
      activeWorkspace: res.data.workspace,
      metadata: res.data.metadata,
      snippets: res.data.snippets,
      dirCache: {},
      selectedPath: null,
      searchQuery: '',
      searchResults: []
    })
    await get().refreshDirectory(res.data.workspace.path)
    for (const expanded of res.data.metadata.expandedFolders) {
      await get().refreshDirectory(expanded)
    }
    get().notify(`Opened workspace "${res.data.workspace.name}"`, 'success')
  },

  openWorkspace: async (workspaceId, skipConfirm = false) => {
    const current = get().activeWorkspace
    if (current?.id === workspaceId) return
    const target = get().config.workspaces.find((w) => w.id === workspaceId)
    if (!target) return

    if (current && !skipConfirm) {
      const ok = await get().confirm({
        title: `Switch to "${target.name}"?`,
        message: `You are switching from "${current.name}" to "${target.name}".`,
        detail: `Workspace path: ${target.path}\nYour current layout is saved automatically in .reves/.`,
        confirmLabel: 'Switch Workspace',
        variant: 'default'
      })
      if (!ok) return
    }

    const res = await window.reves.workspace.open(workspaceId)
    if (!res.ok || !res.data) {
      get().notify(res.error ?? 'Could not open workspace.', 'error')
      return
    }
    set({
      config: res.data.config,
      activeWorkspace: res.data.workspace,
      metadata: res.data.metadata,
      snippets: res.data.snippets,
      dirCache: {},
      selectedPath: null,
      searchQuery: '',
      searchResults: []
    })
    await get().refreshDirectory(res.data.workspace.path)
    for (const expanded of res.data.metadata.expandedFolders) {
      await get().refreshDirectory(expanded)
    }
  },

  removeWorkspace: async (workspaceId) => {
    const ws = get().config.workspaces.find((w) => w.id === workspaceId)
    if (!ws) return
    const ok = await get().confirm({
      title: `Remove "${ws.name}" from Rêves?`,
      message: 'This only removes the folder from your workspace list.',
      detail: `Your files at "${ws.path}" will NOT be deleted or modified.`,
      confirmLabel: 'Remove from List',
      variant: 'warning'
    })
    if (!ok) return
    const res = await window.reves.workspace.remove(workspaceId)
    if (!res.ok || !res.data) {
      get().notify(res.error ?? 'Failed to remove workspace.', 'error')
      return
    }
    set({
      config: res.data.config,
      activeWorkspace: res.data.activeWorkspace,
      metadata: res.data.metadata ?? createDefaultMetadata(),
      snippets: res.data.snippets,
      dirCache: {},
      selectedPath: null
    })
    if (res.data.activeWorkspace) {
      await get().refreshDirectory(res.data.activeWorkspace.path)
    }
    get().notify(`Removed "${ws.name}" from workspace list.`, 'info')
  },

  renameWorkspace: async (workspaceId, name) => {
    const res = await window.reves.workspace.rename(workspaceId, name)
    if (!res.ok || !res.data) {
      get().notify(res.error ?? 'Failed to rename workspace.', 'error')
      return
    }
    const active = res.data.workspaces.find((w) => w.id === res.data!.activeWorkspaceId) ?? null
    set({ config: res.data, activeWorkspace: active })
  },

  refreshSnippets: async () => {
    const res = await window.reves.snippets.list()
    if (res.ok && res.data) {
      set({ snippets: res.data })
    }
  },

  openSnippetsFolder: async () => {
    const res = await window.reves.snippets.openFolder()
    if (!res.ok) {
      get().notify(res.error ?? 'Could not open snippets folder.', 'error')
    }
  },

  createSnippet: async (name) => {
    const res = await window.reves.snippets.create(name)
    if (!res.ok || !res.data) {
      get().notify(res.error ?? 'Could not create CSS snippet.', 'error')
      return
    }
    await get().refreshSnippets()
    const enabled = new Set(get().config.settings.enabledSnippets)
    enabled.add(res.data.fileName)
    await get().updateSettings({ enabledSnippets: Array.from(enabled) })
    get().notify(`Created snippet "${res.data.fileName}"`, 'success')
  },

  toggleSnippet: async (fileName) => {
    const current = new Set(get().config.settings.enabledSnippets)
    if (current.has(fileName)) {
      current.delete(fileName)
    } else {
      current.add(fileName)
    }
    await get().updateSettings({ enabledSnippets: Array.from(current) })
  },

  refreshDirectory: async (dirPath) => {
    const ws = get().activeWorkspace
    if (!ws) return
    const target = dirPath ?? ws.path
    const { showHiddenFiles, sortBy, sortOrder } = get().config.settings
    if (isSamePath(target, ws.path)) {
      set({ isLoadingTree: true })
    }
    const res = await window.reves.fs.readDir(target, showHiddenFiles)
    if (res.ok && res.data) {
      const sorted = sortFileNodes(res.data, sortBy, sortOrder)
      set((s) => ({
        dirCache: { ...s.dirCache, [target]: sorted },
        isLoadingTree: isSamePath(target, ws.path) ? false : s.isLoadingTree
      }))
    } else if (isSamePath(target, ws.path)) {
      set({ isLoadingTree: false })
    }
  },

  toggleFolder: async (folderPath) => {
    const ws = get().activeWorkspace
    if (!ws) return
    const { metadata } = get()
    const isExpanded = metadata.expandedFolders.some((p) => isSamePath(p, folderPath))
    const nextExpanded = isExpanded
      ? metadata.expandedFolders.filter((p) => !isSamePath(p, folderPath))
      : [...metadata.expandedFolders, folderPath]

    const nextMetadata = { ...metadata, expandedFolders: nextExpanded }
    set({ metadata: nextMetadata })
    scheduleSaveMetadata(ws, nextMetadata)

    if (!isExpanded) {
      await get().refreshDirectory(folderPath)
    }
  },

  collapseAllFolders: () => {
    const ws = get().activeWorkspace
    const nextMetadata = { ...get().metadata, expandedFolders: [] }
    set({ metadata: nextMetadata })
    scheduleSaveMetadata(ws, nextMetadata)
  },

  setSelectedPath: (path) => set({ selectedPath: path }),

  setSearchQuery: async (query) => {
    set({ searchQuery: query })
    const ws = get().activeWorkspace
    if (!ws || !query.trim()) {
      set({ searchResults: [], isSearching: false })
      return
    }
    set({ isSearching: true })
    const res = await window.reves.fs.search(ws.path, query, get().config.settings.showHiddenFiles)
    // Guard against stale query responses
    if (get().searchQuery !== query) return
    if (res.ok && res.data) {
      set({ searchResults: res.data, isSearching: false })
    } else {
      set({ isSearching: false })
    }
  },

  createFileInFolder: async (parentDir, defaultName = 'Untitled.md') => {
    const ws = get().activeWorkspace
    if (!ws) return
    const name = await get().prompt({
      title: 'New File',
      message: `Create file inside "${isSamePath(parentDir, ws.path) ? ws.name : getBaseName(parentDir)}"`,
      initialValue: defaultName,
      placeholder: 'example.md',
      confirmLabel: 'Create'
    })
    if (!name || !name.trim()) return
    const finalName = name.trim()
    const initialContent = finalName.toLowerCase().endsWith('.md')
      ? `# ${finalName.replace(/\.md$/i, '')}\n\n`
      : ''
    const res = await window.reves.fs.createFile(parentDir, finalName, initialContent)
    if (!res.ok || !res.data) {
      get().notify(res.error ?? 'Failed to create file.', 'error')
      return
    }
    // Ensure parent folder is expanded
    if (!isSamePath(parentDir, ws.path)) {
      const expanded = get().metadata.expandedFolders
      if (!expanded.some((p) => isSamePath(p, parentDir))) {
        const nextMeta = { ...get().metadata, expandedFolders: [...expanded, parentDir] }
        set({ metadata: nextMeta })
        scheduleSaveMetadata(ws, nextMeta)
      }
    }
    await get().refreshDirectory(parentDir)
    set({ selectedPath: res.data.path })
    get().openFileTab(res.data.path, res.data.name)
    get().notify(`Created "${res.data.name}"`, 'success')
  },

  createFolderInFolder: async (parentDir, defaultName = 'New Folder') => {
    const ws = get().activeWorkspace
    if (!ws) return
    const name = await get().prompt({
      title: 'New Folder',
      message: `Create folder inside "${isSamePath(parentDir, ws.path) ? ws.name : getBaseName(parentDir)}"`,
      initialValue: defaultName,
      placeholder: 'Folder name',
      confirmLabel: 'Create'
    })
    if (!name || !name.trim()) return
    const res = await window.reves.fs.createFolder(parentDir, name.trim())
    if (!res.ok || !res.data) {
      get().notify(res.error ?? 'Failed to create folder.', 'error')
      return
    }
    if (!isSamePath(parentDir, ws.path)) {
      const expanded = get().metadata.expandedFolders
      if (!expanded.some((p) => isSamePath(p, parentDir))) {
        const nextMeta = { ...get().metadata, expandedFolders: [...expanded, parentDir] }
        set({ metadata: nextMeta })
        scheduleSaveMetadata(ws, nextMeta)
      }
    }
    await get().refreshDirectory(parentDir)
    set({ selectedPath: res.data.path })
    get().notify(`Created folder "${res.data.name}"`, 'success')
  },

  renameEntry: async (targetPath, currentName, isDirectory) => {
    const ws = get().activeWorkspace
    if (!ws) return
    const newName = await get().prompt({
      title: isDirectory ? 'Rename Folder' : 'Rename File',
      initialValue: currentName,
      placeholder: currentName,
      confirmLabel: 'Rename'
    })
    if (!newName || !newName.trim() || newName.trim() === currentName) return

    if (get().config.settings.confirmOnRename) {
      const isMd = !isDirectory && currentName.toLowerCase().endsWith('.md')
      let backlinkCount = 0
      if (isMd) {
        const blRes = await window.reves.index.getBacklinks(targetPath)
        if (blRes.ok && blRes.data) backlinkCount = blRes.data.length
      }
      const ok = await get().confirm({
        title: `Rename "${currentName}"?`,
        message: `This will rename the ${isDirectory ? 'folder' : 'file'} to "${newName.trim()}" on disk.`,
        detail:
          isMd && backlinkCount > 0
            ? `${backlinkCount} incoming [[wiki-link]] reference${backlinkCount === 1 ? '' : 's'} found. Rêves will automatically update them to match the new name.`
            : isDirectory
              ? 'Paths inside this folder will change on disk.'
              : undefined,
        confirmLabel: 'Rename',
        variant: backlinkCount > 0 ? 'warning' : 'default'
      })
      if (!ok) return
    }

    const res = await window.reves.fs.rename(targetPath, newName.trim())
    if (!res.ok || !res.data) {
      get().notify(res.error ?? 'Rename failed.', 'error')
      return
    }

    if (!isDirectory && currentName.toLowerCase().endsWith('.md')) {
      const updRes = await window.reves.index.updateLinksOnRename(targetPath, res.data.path)
      if (updRes.ok && updRes.data && updRes.data > 0) {
        get().notify(`Updated [[wiki-links]] in ${updRes.data} note${updRes.data === 1 ? '' : 's'}.`, 'info')
      }
    }

    const parentDir = getParentDir(targetPath)
    const { metadata } = get()
    const nextMetadata: WorkspaceMetadata = {
      ...metadata,
      pinnedPaths: remapPathList(metadata.pinnedPaths, targetPath, res.data.path),
      favoritePaths: remapPathList(metadata.favoritePaths, targetPath, res.data.path),
      recentPaths: remapPathList(metadata.recentPaths, targetPath, res.data.path),
      expandedFolders: remapPathList(metadata.expandedFolders, targetPath, res.data.path),
      layout: updateTabPathsAfterRename(metadata.layout, targetPath, res.data.path)
    }
    set({ metadata: nextMetadata, selectedPath: res.data.path })
    scheduleSaveMetadata(ws, nextMetadata)
    await get().refreshDirectory(parentDir)
    get().notify(`Renamed to "${res.data.name}"`, 'success')
  },

  deleteEntry: async (targetPath, name, isDirectory) => {
    const ws = get().activeWorkspace
    if (!ws) return
    const deleteMode = get().config.settings.deleteMode
    let itemCount = 1
    if (isDirectory) {
      const countRes = await window.reves.fs.countItems(targetPath)
      if (countRes.ok && typeof countRes.data === 'number') {
        itemCount = countRes.data
      }
    }

    const ok = await get().confirm({
      title: `Delete ${isDirectory ? 'folder' : 'file'} "${name}"?`,
      message:
        deleteMode === 'trash'
          ? `This will move "${name}" to the Recycle Bin.`
          : `This will PERMANENTLY delete "${name}" from your computer.`,
      detail: isDirectory
        ? `Contains ${itemCount >= 500 ? '500+' : itemCount} item${itemCount === 1 ? '' : 's'}. Path: ${targetPath}`
        : `Path: ${targetPath}${deleteMode === 'permanent' ? '\nThis action cannot be undone.' : ''}`,
      confirmLabel: deleteMode === 'trash' ? 'Move to Recycle Bin' : 'Delete Permanently',
      variant: 'danger'
    })
    if (!ok) return

    const res = await window.reves.fs.delete(targetPath, deleteMode)
    if (!res.ok) {
      get().notify(res.error ?? 'Delete failed.', 'error')
      return
    }

    const parentDir = getParentDir(targetPath)
    const { metadata } = get()
    const closed = closeTabsForDeletedPath(metadata.layout, targetPath)
    const nextMetadata: WorkspaceMetadata = {
      ...metadata,
      pinnedPaths: removePathPrefix(metadata.pinnedPaths, targetPath),
      favoritePaths: removePathPrefix(metadata.favoritePaths, targetPath),
      recentPaths: removePathPrefix(metadata.recentPaths, targetPath),
      expandedFolders: removePathPrefix(metadata.expandedFolders, targetPath),
      layout: closed.layout,
      activePaneId: closed.activePaneId
    }
    set({
      metadata: nextMetadata,
      selectedPath: isSamePath(get().selectedPath ?? '', targetPath) ? null : get().selectedPath
    })
    scheduleSaveMetadata(ws, nextMetadata)
    await get().refreshDirectory(parentDir)
    get().notify(
      deleteMode === 'trash' ? `Moved "${name}" to Recycle Bin.` : `Permanently deleted "${name}".`,
      'info'
    )
  },

  moveEntry: async (sourcePath, targetDir) => {
    const ws = get().activeWorkspace
    if (!ws) return
    const sourceParent = getParentDir(sourcePath)
    if (isSamePath(sourceParent, targetDir)) return
    const name = getBaseName(sourcePath)

    const countRes = await window.reves.fs.countItems(sourcePath)
    const count = countRes.ok && countRes.data ? countRes.data : 1
    if (count >= get().config.settings.bulkMoveConfirmThreshold) {
      const ok = await get().confirm({
        title: `Move "${name}" (${count >= 500 ? '500+' : count} items)?`,
        message: `Move into "${isSamePath(targetDir, ws.path) ? ws.name : getBaseName(targetDir)}"?`,
        detail: `From: ${sourcePath}\nTo: ${targetDir}`,
        confirmLabel: 'Move',
        variant: 'warning'
      })
      if (!ok) return
    }

    const res = await window.reves.fs.move(sourcePath, targetDir, false)
    if (!res.ok || !res.data) {
      get().notify(res.error ?? 'Could not move item.', 'error')
      return
    }

    const { metadata } = get()
    const nextMetadata: WorkspaceMetadata = {
      ...metadata,
      pinnedPaths: remapPathList(metadata.pinnedPaths, sourcePath, res.data.path),
      favoritePaths: remapPathList(metadata.favoritePaths, sourcePath, res.data.path),
      recentPaths: remapPathList(metadata.recentPaths, sourcePath, res.data.path),
      expandedFolders: remapPathList(metadata.expandedFolders, sourcePath, res.data.path),
      layout: updateTabPathsAfterRename(metadata.layout, sourcePath, res.data.path)
    }
    set({ metadata: nextMetadata, selectedPath: res.data.path })
    scheduleSaveMetadata(ws, nextMetadata)
    await Promise.all([
      get().refreshDirectory(sourceParent),
      get().refreshDirectory(targetDir)
    ])
    get().notify(`Moved "${name}"`, 'success')
  },

  copyEntry: async (sourcePath, targetDir) => {
    const ws = get().activeWorkspace
    if (!ws) return
    const res = await window.reves.fs.copy(sourcePath, targetDir)
    if (!res.ok || !res.data) {
      get().notify(res.error ?? 'Could not duplicate item.', 'error')
      return
    }
    await get().refreshDirectory(targetDir)
    get().notify(`Created copy "${res.data.name}"`, 'success')
  },

  openExternal: async (targetPath) => {
    const res = await window.reves.fs.openExternal(targetPath)
    if (!res.ok) {
      get().notify(res.error ?? 'Could not open externally.', 'error')
    }
  },

  revealInExplorer: async (targetPath) => {
    const res = await window.reves.fs.revealInExplorer(targetPath)
    if (!res.ok) {
      get().notify(res.error ?? 'Could not reveal item.', 'error')
    }
  },

  togglePinPath: (filePath) => {
    const ws = get().activeWorkspace
    const { metadata } = get()
    const isPinned = metadata.pinnedPaths.some((p) => isSamePath(p, filePath))
    const nextPinned = isPinned
      ? metadata.pinnedPaths.filter((p) => !isSamePath(p, filePath))
      : [filePath, ...metadata.pinnedPaths]
    const nextMetadata = { ...metadata, pinnedPaths: nextPinned }
    set({ metadata: nextMetadata })
    scheduleSaveMetadata(ws, nextMetadata)
  },

  toggleFavoritePath: (filePath) => {
    const ws = get().activeWorkspace
    const { metadata } = get()
    const isFav = metadata.favoritePaths.some((p) => isSamePath(p, filePath))
    const nextFavs = isFav
      ? metadata.favoritePaths.filter((p) => !isSamePath(p, filePath))
      : [filePath, ...metadata.favoritePaths]
    const nextMetadata = { ...metadata, favoritePaths: nextFavs }
    set({ metadata: nextMetadata })
    scheduleSaveMetadata(ws, nextMetadata)
  },

  openModule: (moduleId, paneId) => {
    const ws = get().activeWorkspace
    const { metadata } = get()
    const mod = MODULES.find((m) => m.id === moduleId)
    const tab: TabItem = {
      id: genId('tab'),
      kind: 'module',
      title: mod?.label ?? moduleId,
      moduleId
    }
    const res = addOrFocusTab(metadata.layout, paneId ?? metadata.activePaneId, tab)
    const nextMetadata = {
      ...metadata,
      layout: res.layout,
      activePaneId: res.activePaneId
    }
    set({ metadata: nextMetadata })
    scheduleSaveMetadata(ws, nextMetadata)
  },

  openFileTab: (filePath, title, paneId) => {
    const ws = get().activeWorkspace
    const { metadata } = get()
    const name = title ?? getBaseName(filePath)
    const tab: TabItem = {
      id: genId('tab'),
      kind: 'file',
      title: name,
      filePath
    }
    const res = addOrFocusTab(metadata.layout, paneId ?? metadata.activePaneId, tab)
    const nextRecents = [
      filePath,
      ...metadata.recentPaths.filter((p) => !isSamePath(p, filePath))
    ].slice(0, 20)
    const nextMetadata = {
      ...metadata,
      layout: res.layout,
      activePaneId: res.activePaneId,
      recentPaths: nextRecents
    }
    set({ metadata: nextMetadata, selectedPath: filePath })
    scheduleSaveMetadata(ws, nextMetadata)
  },

  openOrCreateNoteByLink: async (rawTarget, fromFilePath, paneId) => {
    const ws = get().activeWorkspace
    if (!ws) return
    const cleanTarget = rawTarget.split('#')[0].split('|')[0].trim()
    if (!cleanTarget) return

    const resolved = await window.reves.index.resolveLink(cleanTarget, fromFilePath)
    if (resolved.ok && resolved.data) {
      get().openFileTab(resolved.data, undefined, paneId)
      return
    }

    const fileName = cleanTarget.toLowerCase().endsWith('.md') ? cleanTarget : `${cleanTarget}.md`
    const stem = cleanTarget.replace(/\.md$/i, '').split('/').pop() ?? cleanTarget
    const created = await window.reves.fs.createFile(ws.path, fileName, `# ${stem}\n\n`)
    if (!created.ok || !created.data) {
      get().notify(created.error ?? `Could not create "${fileName}".`, 'error')
      return
    }
    await get().refreshDirectory(ws.path)
    await window.reves.index.rebuild()
    get().openFileTab(created.data.path, created.data.name, paneId)
    get().notify(`Created linked note "${created.data.name}"`, 'success')
  },

  closeTab: (paneId, tabId) => {
    const ws = get().activeWorkspace
    const { metadata } = get()
    const res = closeTabInPane(metadata.layout, paneId, tabId)
    const nextMetadata = {
      ...metadata,
      layout: res.layout,
      activePaneId: res.activePaneId
    }
    set({ metadata: nextMetadata })
    scheduleSaveMetadata(ws, nextMetadata)
  },

  closeOtherTabs: (paneId, keepTabId) => {
    const ws = get().activeWorkspace
    const { metadata } = get()
    const nextMetadata = {
      ...metadata,
      layout: closeOtherTabsInPane(metadata.layout, paneId, keepTabId)
    }
    set({ metadata: nextMetadata })
    scheduleSaveMetadata(ws, nextMetadata)
  },

  activateTab: (paneId, tabId) => {
    const ws = get().activeWorkspace
    const { metadata } = get()
    const nextMetadata = {
      ...metadata,
      layout: setActiveTabInPane(metadata.layout, paneId, tabId),
      activePaneId: paneId
    }
    set({ metadata: nextMetadata })
    scheduleSaveMetadata(ws, nextMetadata)
  },

  setActivePane: (paneId) => {
    const ws = get().activeWorkspace
    const { metadata } = get()
    if (metadata.activePaneId === paneId) return
    const nextMetadata = { ...metadata, activePaneId: paneId }
    set({ metadata: nextMetadata })
    scheduleSaveMetadata(ws, nextMetadata)
  },

  togglePinTab: (paneId, tabId) => {
    const ws = get().activeWorkspace
    const { metadata } = get()
    const nextMetadata = {
      ...metadata,
      layout: togglePinTabInPane(metadata.layout, paneId, tabId)
    }
    set({ metadata: nextMetadata })
    scheduleSaveMetadata(ws, nextMetadata)
  },

  reorderTabs: (paneId, fromIndex, toIndex) => {
    const ws = get().activeWorkspace
    const { metadata } = get()
    const nextMetadata = {
      ...metadata,
      layout: reorderTabsInPane(metadata.layout, paneId, fromIndex, toIndex)
    }
    set({ metadata: nextMetadata })
    scheduleSaveMetadata(ws, nextMetadata)
  },

  moveTabToPane: (fromPaneId, tabId, toPaneId, index) => {
    const ws = get().activeWorkspace
    const { metadata } = get()
    const res = moveTabBetweenPanes(metadata.layout, fromPaneId, tabId, toPaneId, index)
    const nextMetadata = {
      ...metadata,
      layout: res.layout,
      activePaneId: res.activePaneId
    }
    set({ metadata: nextMetadata })
    scheduleSaveMetadata(ws, nextMetadata)
  },

  splitActivePane: (direction, paneId, tab) => {
    const ws = get().activeWorkspace
    const { metadata } = get()
    const targetId = paneId ?? metadata.activePaneId
    const res = splitPane(metadata.layout, targetId, direction, tab)
    const nextMetadata = {
      ...metadata,
      layout: res.layout,
      activePaneId: res.activePaneId
    }
    set({ metadata: nextMetadata })
    scheduleSaveMetadata(ws, nextMetadata)
  },

  closeSplitPane: (paneId) => {
    const ws = get().activeWorkspace
    const { metadata } = get()
    const res = closePane(metadata.layout, paneId)
    const nextMetadata = {
      ...metadata,
      layout: res.layout,
      activePaneId: res.activePaneId
    }
    set({ metadata: nextMetadata })
    scheduleSaveMetadata(ws, nextMetadata)
  }
}))

export function getActiveModuleId(layout: LayoutNode, activePaneId: string): ModuleId | null {
  const pane = findLeafPane(layout, activePaneId) ?? getFirstLeafPane(layout)
  const activeTab = pane.tabs.find((t) => t.id === pane.activeTabId)
  return activeTab?.kind === 'module' ? (activeTab.moduleId ?? null) : null
}

export function getOpenPaneCount(layout: LayoutNode): number {
  return getAllLeafPanes(layout).length
}

export function createEmptyLayout(): LayoutNode {
  return createDefaultLayout()
}
