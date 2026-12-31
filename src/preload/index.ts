import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { AtlasAnswer, AtlasAnswers, AtlasKeys, AtlasRequest } from '@shared/atlas'
import type { ExportChoice, FlashcardCall, FlashcardCalls, ImportResult } from '@shared/flashcards'
import type { RadioData } from '@shared/radio'
import type { BrowserData, Download, GuardChange, Sense, SiteChoices, WebEvent, WebGuard } from '@shared/browser'
import { IPC_CHANNELS } from '@shared/channels'
import type { Passwords } from '@shared/passwords'
import type { SongNote } from '@shared/music'
import type {
  AppConfig,
  AppSettings,
  BacklinkEntry,
  CssSnippet,
  DeleteMode,
  FileInfo,
  FileNode,
  FsChangeEvent,
  GraphData,
  InitialAppState,
  MentionResults,
  NoteMeta,
  OperationResult,
  SearchResult,
  VaultFile,
  VaultSearchHit,
  VaultStats,
  Workspace,
  WorkspaceMetadata
} from '@shared/types'

export interface WorkspaceTransitionPayload {
  workspace: Workspace
  metadata: WorkspaceMetadata
  snippets: CssSnippet[]
  config: AppConfig
}

export interface WorkspaceRemovedPayload {
  config: AppConfig
  activeWorkspace: Workspace | null
  metadata: WorkspaceMetadata | null
  snippets: CssSnippet[]
}

export interface RevesAPI {
  app: {
    getInitialState: () => Promise<InitialAppState>
    getInfo: () => Promise<{ version: string; userDataPath: string; platform: NodeJS.Platform }>
    openUrl: (url: string) => Promise<OperationResult<void>>
    onFlushRequest: (cb: () => Promise<void>) => () => void
  }
  window: {
    minimize: () => Promise<void>
    maximize: () => Promise<void>
    close: () => Promise<void>
    isMaximized: () => Promise<boolean>
    onMaximizedChange: (cb: (isMaximized: boolean) => void) => () => void
  }
  workspace: {
    pickFolder: () => Promise<OperationResult<string>>
    add: (folderPath: string, name?: string) => Promise<OperationResult<WorkspaceTransitionPayload>>
    open: (workspaceId: string) => Promise<OperationResult<WorkspaceTransitionPayload>>
    remove: (workspaceId: string) => Promise<OperationResult<WorkspaceRemovedPayload>>
    rename: (workspaceId: string, name: string) => Promise<OperationResult<AppConfig>>
    getMetadata: (workspacePath: string) => Promise<OperationResult<WorkspaceMetadata>>
    saveMetadata: (
      workspacePath: string,
      metadata: WorkspaceMetadata
    ) => Promise<OperationResult<void>>
  }
  settings: {
    update: (patch: Partial<AppSettings>) => Promise<OperationResult<AppSettings>>
    reset: () => Promise<OperationResult<AppSettings>>
  }
  fs: {
    /** Copies dropped files into a folder. Gives back those that are in the workspace already. */
    importFiles: (targetDir: string, files: File[]) => Promise<OperationResult<{ copied: string[]; inside: string[] }>>
    readDir: (dirPath: string, showHidden?: boolean) => Promise<OperationResult<FileNode[]>>
    readFileText: (filePath: string) => Promise<OperationResult<string>>
    writeFileText: (
      filePath: string,
      content: string,
      overwrite?: boolean
    ) => Promise<OperationResult<void>>
    /** Whether Rêves itself put this text in the file, and not another program */
    isOwnText: (filePath: string, text: string) => Promise<OperationResult<boolean>>
    createFile: (
      parentDir: string,
      name: string,
      initialContent?: string
    ) => Promise<OperationResult<FileInfo>>
    createFolder: (parentDir: string, name: string) => Promise<OperationResult<FileInfo>>
    rename: (targetPath: string, newName: string) => Promise<OperationResult<FileInfo>>
    delete: (targetPath: string, mode?: DeleteMode) => Promise<OperationResult<void>>
    move: (
      sourcePath: string,
      targetDir: string,
      overwrite?: boolean
    ) => Promise<OperationResult<FileInfo>>
    copy: (sourcePath: string, targetDir: string) => Promise<OperationResult<FileInfo>>
    exists: (targetPath: string) => Promise<OperationResult<boolean>>
    getInfo: (targetPath: string) => Promise<OperationResult<FileInfo>>
    countItems: (targetPath: string) => Promise<OperationResult<number>>
    search: (
      dirPath: string,
      query: string,
      showHidden?: boolean
    ) => Promise<OperationResult<SearchResult[]>>
    openExternal: (targetPath: string) => Promise<OperationResult<void>>
    revealInExplorer: (targetPath: string) => Promise<OperationResult<void>>
    onChange: (cb: (event: FsChangeEvent) => void) => () => void
  }
  snippets: {
    list: () => Promise<OperationResult<CssSnippet[]>>
    openFolder: () => Promise<OperationResult<string>>
    create: (name: string) => Promise<OperationResult<CssSnippet>>
  }
  index: {
    rebuild: () => Promise<OperationResult<void>>
    listNotes: () => Promise<OperationResult<NoteMeta[]>>
    listFiles: () => Promise<OperationResult<VaultFile[]>>
    search: (query: string, limit?: number) => Promise<OperationResult<VaultSearchHit[]>>
    getBacklinks: (filePath: string) => Promise<OperationResult<BacklinkEntry[]>>
    resolveLink: (rawTarget: string, fromFilePath?: string) => Promise<OperationResult<string | null>>
    getGraph: () => Promise<OperationResult<GraphData>>
    listTags: () => Promise<OperationResult<{ tag: string; count: number }[]>>
    listFolders: () => Promise<OperationResult<string[]>>
    updateLinksOnRename: (oldPath: string, newPath: string) => Promise<OperationResult<number>>
    attachFile: (
      notePath: string,
      fileName: string,
      /** A file from the computer is copied by its path, however large it is */
      file: File
    ) => Promise<OperationResult<string>>
    onUpdated: (cb: () => void) => () => void
    searchAll: (query: string, limit?: number) => Promise<OperationResult<MentionResults>>
    stats: () => Promise<OperationResult<VaultStats>>
    listSongs: () => Promise<OperationResult<SongNote[]>>
  }
  dashboard: {
    load: (workspacePath: string) => Promise<OperationResult<{ data: unknown; damaged: boolean }>>
    save: (workspacePath: string, data: unknown) => Promise<OperationResult<void>>
    /** Returns a path relative to the workspace. */
    pickImage: () => Promise<OperationResult<string>>
  }
  device: {
    getLocation: () => Promise<OperationResult<{ lat: number; lon: number }>>
    openLocationSettings: () => Promise<OperationResult<void>>
  }
  atlas: {
    get: <K extends AtlasRequest['kind']>(request: Extract<AtlasRequest, { kind: K }>) => Promise<OperationResult<AtlasAnswer<AtlasAnswers[K]>>>
    saveKeys: (keys: AtlasKeys) => Promise<OperationResult<void>>
  }
  flashcards: {
    call: <K extends FlashcardCall>(call: K, ...args: Parameters<FlashcardCalls[K]>) => Promise<OperationResult<ReturnType<FlashcardCalls[K]>>>
    pickPackage: () => Promise<OperationResult<string>>
    pathOf: (file: File) => string
    importPackage: (file: string, progress: boolean) => Promise<OperationResult<ImportResult>>
    exportPackage: (choice: ExportChoice, name: string) => Promise<OperationResult<{ notes: number; cards: number; missing: string[]; file: string }>>
    /** Copies a picture or sound into the media folder, and gives back its name there */
    addMedia: (name: string, file: File | Blob) => Promise<OperationResult<string>>
    openMedia: (name: string) => Promise<OperationResult<void>>
  }
  radio: {
    load: () => Promise<OperationResult<{ data: RadioData; damaged: boolean }>>
    save: (data: RadioData) => Promise<OperationResult<void>>
  }
  browser: {
    load: () => Promise<OperationResult<{ data: BrowserData; damaged: boolean }>>
    save: (data: BrowserData) => Promise<OperationResult<void>>
    /** Removes every website's cookies and sign-ins */
    signOut: () => Promise<OperationResult<void>>
    /** The text selected in a web page */
    selection: (webContentsId: number) => Promise<OperationResult<string>>
    /** Which websites may use the camera and microphone */
    sites: () => Promise<OperationResult<SiteChoices>>
    setSite: (origin: string, senses: Sense[], to: 'allow' | 'block' | null) => Promise<OperationResult<void>>
    forgetSites: () => Promise<OperationResult<void>>
    /** Answers a website that asked. `null` refuses once. */
    answer: (id: number, to: 'allow' | 'block' | null) => Promise<OperationResult<void>>
    /** Ad blocking and the proxy */
    guard: () => Promise<OperationResult<WebGuard>>
    setGuard: (change: GuardChange) => Promise<OperationResult<WebGuard>>
    updateLists: () => Promise<OperationResult<void>>
    checkProxy: () => Promise<OperationResult<WebGuard>>
    downloads: () => Promise<OperationResult<Download[]>>
    /** Dragging starts a drag that every program accepts */
    download: (id: number, action: 'show' | 'cancel' | 'remove' | 'drag') => Promise<OperationResult<void>>
    onEvent: (cb: (event: WebEvent) => void) => () => void
  }
  passwords: {
    list: () => Promise<OperationResult<Passwords>>
    switch: (on: boolean) => Promise<OperationResult<void>>
    /** Fills a login into the page that asked for it */
    fill: (webContentsId: number, id: string) => Promise<OperationResult<void>>
    /** Answers whether a login that was just used is saved */
    offer: (id: number, answer: 'save' | 'never' | 'no') => Promise<OperationResult<void>>
    reveal: (id: string) => Promise<OperationResult<string>>
    copy: (id: string) => Promise<OperationResult<void>>
    /** Without a password, the saved one stays */
    edit: (id: string, to: { user: string; password?: string }) => Promise<OperationResult<void>>
    remove: (id: string) => Promise<OperationResult<void>>
    /** Lets a website offer to save again */
    allow: (site: string) => Promise<OperationResult<void>>
  }
}

const api: RevesAPI = {
  app: {
    getInitialState: () => ipcRenderer.invoke(IPC_CHANNELS.APP_GET_INITIAL_STATE),
    getInfo: () => ipcRenderer.invoke(IPC_CHANNELS.APP_GET_INFO),
    openUrl: (url) => ipcRenderer.invoke(IPC_CHANNELS.APP_OPEN_URL, url),
    onFlushRequest: (cb) => {
      const listener = (): void => {
        cb().finally(() => ipcRenderer.send(IPC_CHANNELS.APP_FLUSH_DONE))
      }
      ipcRenderer.on(IPC_CHANNELS.APP_FLUSH_REQUEST, listener)
      return () => ipcRenderer.removeListener(IPC_CHANNELS.APP_FLUSH_REQUEST, listener)
    }
  },
  window: {
    minimize: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_MINIMIZE),
    maximize: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_MAXIMIZE),
    close: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_CLOSE),
    isMaximized: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_IS_MAXIMIZED),
    onMaximizedChange: (cb) => {
      const listener = (_event: Electron.IpcRendererEvent, val: boolean): void => cb(val)
      ipcRenderer.on(IPC_CHANNELS.WINDOW_MAXIMIZED_CHANGED, listener)
      return () => ipcRenderer.removeListener(IPC_CHANNELS.WINDOW_MAXIMIZED_CHANGED, listener)
    }
  },
  workspace: {
    pickFolder: () => ipcRenderer.invoke(IPC_CHANNELS.WORKSPACE_PICK_FOLDER),
    add: (folderPath, name) => ipcRenderer.invoke(IPC_CHANNELS.WORKSPACE_ADD, folderPath, name),
    open: (workspaceId) => ipcRenderer.invoke(IPC_CHANNELS.WORKSPACE_OPEN, workspaceId),
    remove: (workspaceId) => ipcRenderer.invoke(IPC_CHANNELS.WORKSPACE_REMOVE, workspaceId),
    rename: (workspaceId, name) =>
      ipcRenderer.invoke(IPC_CHANNELS.WORKSPACE_RENAME, workspaceId, name),
    getMetadata: (workspacePath) =>
      ipcRenderer.invoke(IPC_CHANNELS.WORKSPACE_GET_METADATA, workspacePath),
    saveMetadata: (workspacePath, metadata) =>
      ipcRenderer.invoke(IPC_CHANNELS.WORKSPACE_SAVE_METADATA, workspacePath, metadata)
  },
  settings: {
    update: (patch) => ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_UPDATE, patch),
    reset: () => ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_RESET)
  },
  fs: {
    importFiles: (targetDir, files) =>
      ipcRenderer.invoke(IPC_CHANNELS.FS_IMPORT, targetDir, files.map((f) => webUtils.getPathForFile(f)).filter(Boolean)),
    readDir: (dirPath, showHidden) =>
      ipcRenderer.invoke(IPC_CHANNELS.FS_READ_DIR, dirPath, showHidden),
    readFileText: (filePath) => ipcRenderer.invoke(IPC_CHANNELS.FS_READ_FILE_TEXT, filePath),
    writeFileText: (filePath, content, overwrite) =>
      ipcRenderer.invoke(IPC_CHANNELS.FS_WRITE_FILE_TEXT, filePath, content, overwrite),
    isOwnText: (filePath, text) => ipcRenderer.invoke(IPC_CHANNELS.FS_IS_OWN_TEXT, filePath, text),
    createFile: (parentDir, name, initialContent) =>
      ipcRenderer.invoke(IPC_CHANNELS.FS_CREATE_FILE, parentDir, name, initialContent),
    createFolder: (parentDir, name) =>
      ipcRenderer.invoke(IPC_CHANNELS.FS_CREATE_FOLDER, parentDir, name),
    rename: (targetPath, newName) =>
      ipcRenderer.invoke(IPC_CHANNELS.FS_RENAME, targetPath, newName),
    delete: (targetPath, mode) => ipcRenderer.invoke(IPC_CHANNELS.FS_DELETE, targetPath, mode),
    move: (sourcePath, targetDir, overwrite) =>
      ipcRenderer.invoke(IPC_CHANNELS.FS_MOVE, sourcePath, targetDir, overwrite),
    copy: (sourcePath, targetDir) => ipcRenderer.invoke(IPC_CHANNELS.FS_COPY, sourcePath, targetDir),
    exists: (targetPath) => ipcRenderer.invoke(IPC_CHANNELS.FS_EXISTS, targetPath),
    getInfo: (targetPath) => ipcRenderer.invoke(IPC_CHANNELS.FS_GET_INFO, targetPath),
    countItems: (targetPath) => ipcRenderer.invoke(IPC_CHANNELS.FS_COUNT_ITEMS, targetPath),
    search: (dirPath, query, showHidden) =>
      ipcRenderer.invoke(IPC_CHANNELS.FS_SEARCH, dirPath, query, showHidden),
    openExternal: (targetPath) => ipcRenderer.invoke(IPC_CHANNELS.FS_OPEN_EXTERNAL, targetPath),
    revealInExplorer: (targetPath) =>
      ipcRenderer.invoke(IPC_CHANNELS.FS_REVEAL_IN_EXPLORER, targetPath),
    onChange: (cb) => {
      const listener = (_event: Electron.IpcRendererEvent, event: FsChangeEvent): void => cb(event)
      ipcRenderer.on(IPC_CHANNELS.FS_CHANGED, listener)
      return () => ipcRenderer.removeListener(IPC_CHANNELS.FS_CHANGED, listener)
    }
  },
  snippets: {
    list: () => ipcRenderer.invoke(IPC_CHANNELS.SNIPPETS_LIST),
    openFolder: () => ipcRenderer.invoke(IPC_CHANNELS.SNIPPETS_OPEN_FOLDER),
    create: (name) => ipcRenderer.invoke(IPC_CHANNELS.SNIPPETS_CREATE, name)
  },
  index: {
    rebuild: () => ipcRenderer.invoke(IPC_CHANNELS.INDEX_REBUILD),
    listNotes: () => ipcRenderer.invoke(IPC_CHANNELS.INDEX_LIST_NOTES),
    listFiles: () => ipcRenderer.invoke(IPC_CHANNELS.INDEX_LIST_FILES),
    search: (query, limit) => ipcRenderer.invoke(IPC_CHANNELS.INDEX_SEARCH, query, limit),
    getBacklinks: (filePath) => ipcRenderer.invoke(IPC_CHANNELS.INDEX_GET_BACKLINKS, filePath),
    resolveLink: (rawTarget, fromFilePath) =>
      ipcRenderer.invoke(IPC_CHANNELS.INDEX_RESOLVE_LINK, rawTarget, fromFilePath),
    getGraph: () => ipcRenderer.invoke(IPC_CHANNELS.INDEX_GET_GRAPH),
    listTags: () => ipcRenderer.invoke(IPC_CHANNELS.INDEX_LIST_TAGS),
    listFolders: () => ipcRenderer.invoke(IPC_CHANNELS.INDEX_LIST_FOLDERS),
    updateLinksOnRename: (oldPath, newPath) =>
      ipcRenderer.invoke(IPC_CHANNELS.INDEX_UPDATE_LINKS_ON_RENAME, oldPath, newPath),
    attachFile: async (notePath, fileName, file) =>
      ipcRenderer.invoke(
        IPC_CHANNELS.INDEX_ATTACH_FILE,
        notePath,
        fileName,
        webUtils.getPathForFile(file) || new Uint8Array(await file.arrayBuffer())
      ),
    onUpdated: (cb) => {
      const listener = (): void => cb()
      ipcRenderer.on(IPC_CHANNELS.INDEX_UPDATED, listener)
      return () => ipcRenderer.removeListener(IPC_CHANNELS.INDEX_UPDATED, listener)
    },
    searchAll: (query, limit) => ipcRenderer.invoke(IPC_CHANNELS.INDEX_SEARCH_ALL, query, limit),
    stats: () => ipcRenderer.invoke(IPC_CHANNELS.INDEX_STATS),
    listSongs: () => ipcRenderer.invoke(IPC_CHANNELS.INDEX_LIST_SONGS)
  },
  dashboard: {
    load: (workspacePath) => ipcRenderer.invoke(IPC_CHANNELS.DASHBOARD_LOAD, workspacePath),
    save: (workspacePath, data) =>
      ipcRenderer.invoke(IPC_CHANNELS.DASHBOARD_SAVE, workspacePath, data),
    pickImage: () => ipcRenderer.invoke(IPC_CHANNELS.DASHBOARD_PICK_IMAGE)
  },
  device: {
    getLocation: () => ipcRenderer.invoke(IPC_CHANNELS.DEVICE_LOCATION),
    openLocationSettings: () => ipcRenderer.invoke(IPC_CHANNELS.DEVICE_LOCATION_SETTINGS)
  },
  atlas: {
    get: (request) => ipcRenderer.invoke(IPC_CHANNELS.ATLAS_GET, request),
    saveKeys: (keys) => ipcRenderer.invoke(IPC_CHANNELS.ATLAS_SAVE_KEYS, keys)
  },
  flashcards: {
    call: (call, ...args) => ipcRenderer.invoke(IPC_CHANNELS.FLASHCARDS_CALL, call, args),
    pickPackage: () => ipcRenderer.invoke(IPC_CHANNELS.FLASHCARDS_PICK),
    pathOf: (file) => webUtils.getPathForFile(file),
    importPackage: (file, progress) => ipcRenderer.invoke(IPC_CHANNELS.FLASHCARDS_IMPORT, file, progress),
    exportPackage: (choice, name) => ipcRenderer.invoke(IPC_CHANNELS.FLASHCARDS_EXPORT, choice, name),
    addMedia: async (name, file) =>
      ipcRenderer.invoke(
        IPC_CHANNELS.FLASHCARDS_ADD_MEDIA,
        name,
        (file instanceof File && webUtils.getPathForFile(file)) || new Uint8Array(await file.arrayBuffer())
      ),
    openMedia: (name) => ipcRenderer.invoke(IPC_CHANNELS.FLASHCARDS_OPEN_MEDIA, name)
  },
  radio: {
    load: () => ipcRenderer.invoke(IPC_CHANNELS.RADIO_LOAD),
    save: (data) => ipcRenderer.invoke(IPC_CHANNELS.RADIO_SAVE, data)
  },
  browser: {
    load: () => ipcRenderer.invoke(IPC_CHANNELS.BROWSER_LOAD),
    save: (data) => ipcRenderer.invoke(IPC_CHANNELS.BROWSER_SAVE, data),
    signOut: () => ipcRenderer.invoke(IPC_CHANNELS.BROWSER_SIGN_OUT),
    sites: () => ipcRenderer.invoke(IPC_CHANNELS.BROWSER_SITES),
    setSite: (origin, senses, to) => ipcRenderer.invoke(IPC_CHANNELS.BROWSER_SITE_SET, origin, senses, to),
    forgetSites: () => ipcRenderer.invoke(IPC_CHANNELS.BROWSER_SITES_FORGET),
    answer: (id, to) => ipcRenderer.invoke(IPC_CHANNELS.BROWSER_ANSWER, id, to),
    guard: () => ipcRenderer.invoke(IPC_CHANNELS.BROWSER_GUARD),
    setGuard: (change) => ipcRenderer.invoke(IPC_CHANNELS.BROWSER_GUARD_SET, change),
    updateLists: () => ipcRenderer.invoke(IPC_CHANNELS.BROWSER_LISTS_UPDATE),
    checkProxy: () => ipcRenderer.invoke(IPC_CHANNELS.BROWSER_PROXY_CHECK),
    downloads: () => ipcRenderer.invoke(IPC_CHANNELS.BROWSER_DOWNLOADS),
    download: (id, action) => ipcRenderer.invoke(IPC_CHANNELS.BROWSER_DOWNLOAD_ACTION, id, action),
    selection: (id) => ipcRenderer.invoke(IPC_CHANNELS.BROWSER_SELECTION, id),
    onEvent: (cb) => {
      const listener = (_event: Electron.IpcRendererEvent, event: WebEvent): void => cb(event)
      ipcRenderer.on(IPC_CHANNELS.BROWSER_EVENT, listener)
      return () => ipcRenderer.removeListener(IPC_CHANNELS.BROWSER_EVENT, listener)
    }
  },
  passwords: {
    list: () => ipcRenderer.invoke(IPC_CHANNELS.PASSWORDS_LIST),
    switch: (on) => ipcRenderer.invoke(IPC_CHANNELS.PASSWORDS_SWITCH, on),
    fill: (webContentsId, id) => ipcRenderer.invoke(IPC_CHANNELS.PASSWORDS_FILL, webContentsId, id),
    offer: (id, answer) => ipcRenderer.invoke(IPC_CHANNELS.PASSWORDS_OFFER, id, answer),
    reveal: (id) => ipcRenderer.invoke(IPC_CHANNELS.PASSWORDS_REVEAL, id),
    copy: (id) => ipcRenderer.invoke(IPC_CHANNELS.PASSWORDS_COPY, id),
    edit: (id, to) => ipcRenderer.invoke(IPC_CHANNELS.PASSWORDS_EDIT, id, to),
    remove: (id) => ipcRenderer.invoke(IPC_CHANNELS.PASSWORDS_REMOVE, id),
    allow: (site) => ipcRenderer.invoke(IPC_CHANNELS.PASSWORDS_ALLOW, site)
  }
}

contextBridge.exposeInMainWorld('reves', api)
