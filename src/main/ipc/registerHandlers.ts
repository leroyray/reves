import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import path from 'path'
import { z } from 'zod'
import { IPC_CHANNELS } from '@shared/channels'
import type {
  AppSettings,
  InitialAppState,
  OperationResult,
  WorkspaceMetadata
} from '@shared/types'
import { ConfigService } from '../services/configService'
import { FileService } from '../services/fileService'
import { isOwnText } from '../services/noteFiles'
import { WorkspaceService } from '../services/workspaceService'
import { WatcherService } from '../services/watcherService'
import { IndexService } from '../services/indexService'
import { DashboardService, getDeviceLocation } from '../services/dashboardService'
import { getAtlas, saveAtlasKeys } from '../services/atlasService'
import { addCardMedia, callFlashcards, cardMediaPath, exportDeck, importDeck } from '../services/flashcardService'
import { loadRadio, saveRadio } from '../services/radioService'
import { changeGuard, checkProxy, guardState, updateLists } from '../services/webGuard'
import { actOnDownload, listDownloads, loadBrowser, saveBrowser, selectedText, signOutEverywhere } from '../services/browserService'
import { allowSaving, answerOffer, copyPassword, editLogin, fillLogin, listPasswords, removeLogin, revealPassword, switchPasswords } from '../services/passwordService'
import { answerSite, forgetSites, listSites, setSite } from '../services/sitePermissions'

const SettingsPatchSchema = z
  .object({
    uiTheme: z.enum(['default', 'cyberpunk']).optional(),
    theme: z.enum(['dark', 'light', 'system']).optional(),
    accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
    fontUi: z.string().min(1).max(300).optional(),
    fontMono: z.string().min(1).max(300).optional(),
    fontSize: z.number().min(10).max(24).optional(),
    showHiddenFiles: z.boolean().optional(),
    showFileExtensions: z.boolean().optional(),
    hideMarkdownExtension: z.boolean().optional(),
    deleteMode: z.enum(['trash', 'permanent']).optional(),
    defaultWorkspaceId: z.string().nullable().optional(),
    defaultNewNoteFolder: z.string().optional(),
    attachmentFolder: z.string().max(400).nullable().optional(),
    sidebarOpen: z.boolean().optional(),
    sidebarWidth: z.number().min(180).max(600).optional(),
    sortBy: z.enum(['name', 'modified', 'size', 'type']).optional(),
    sortOrder: z.enum(['asc', 'desc']).optional(),
    customCssEnabled: z.boolean().optional(),
    enabledSnippets: z.array(z.string()).optional(),
    confirmOnRename: z.boolean().optional(),
    bulkMoveConfirmThreshold: z.number().min(1).max(100).optional(),
    editorDefaultMode: z.enum(['live', 'source', 'reading']).optional(),
    noteSidebar: z.enum(['properties', 'backlinks', 'closed']).optional(),
    autoSave: z.boolean().optional(),
    autoSaveDelayMs: z.number().min(300).max(10000).optional(),
    editorLineNumbers: z.boolean().optional(),
    spellcheckEnabled: z.boolean().optional(),
    spellcheckLanguages: z.array(z.string()).optional(),
    clock24h: z.boolean().optional(),
    dailyNoteFolder: z.string().nullable().optional(),
    dailyNoteTemplate: z.string().optional(),
    templateFolder: z.string().optional(),
    atlasFolder: z.string().max(400).optional(),
    templateDateFormat: z.string().max(80).optional(),
    templateTimeFormat: z.string().max(80).optional(),
    hotkeys: z.record(z.string().max(40), z.string().max(40)).optional(),
    weekStartsMonday: z.boolean().optional(),
    graphStyle: z.enum(['auto', 'simple', 'space', 'ascii']).optional(),
    graphNodeSize: z.enum(['file', 'links', 'uniform']).optional(),
    graphGlitter: z.boolean().optional(),
    railOrder: z.array(z.string().max(40)).max(50).optional()
  })
  .strict()

function wrap<T>(fn: () => Promise<T>): Promise<OperationResult<T>> {
  return fn()
    .then((data) => ({ ok: true, data }))
    .catch((err) => ({
      ok: false,
      error: err instanceof Error ? err.message : String(err)
    }))
}

export function registerIpcHandlers(
  getWindow: () => BrowserWindow | null,
  configService: ConfigService,
  workspaceService: WorkspaceService,
  fileService: FileService,
  watcherService: WatcherService,
  indexService: IndexService
): void {
  const requireActiveRoot = (): string => {
    const active = configService.getActiveWorkspace()
    if (!active) {
      throw new Error('No workspace is currently open.')
    }
    return active.path
  }

  // App bootstrap
  ipcMain.handle(IPC_CHANNELS.APP_GET_INITIAL_STATE, async (): Promise<InitialAppState> => {
    const config = configService.getConfig()
    const activeWorkspace = configService.getActiveWorkspace()
    let metadata: WorkspaceMetadata | null = null
    if (activeWorkspace) {
      try {
        metadata = await workspaceService.loadMetadata(activeWorkspace.path)
        await watcherService.watch(activeWorkspace.path)
        await indexService.rebuild(activeWorkspace.path)
      } catch {
        metadata = null
      }
    }
    const snippets = await workspaceService.listSnippets(activeWorkspace?.path ?? null)
    return {
      config,
      activeWorkspace,
      metadata,
      snippets,
      userDataPath: app.getPath('userData'),
      appVersion: app.getVersion(),
      platform: process.platform
    }
  })

  ipcMain.handle(IPC_CHANNELS.APP_GET_INFO, () => ({
    version: app.getVersion(),
    userDataPath: app.getPath('userData'),
    platform: process.platform
  }))

  ipcMain.handle(IPC_CHANNELS.APP_OPEN_URL, async (_e, url: unknown) =>
    wrap(async () => {
      const target = z.string().regex(/^(https?|mailto):/i).parse(url)
      await shell.openExternal(target)
    })
  )

  // Window controls
  ipcMain.handle(IPC_CHANNELS.WINDOW_MINIMIZE, () => {
    getWindow()?.minimize()
  })
  ipcMain.handle(IPC_CHANNELS.WINDOW_MAXIMIZE, () => {
    const win = getWindow()
    if (!win) return
    if (win.isMaximized()) {
      win.unmaximize()
    } else {
      win.maximize()
    }
  })
  ipcMain.handle(IPC_CHANNELS.WINDOW_CLOSE, () => {
    getWindow()?.close()
  })
  ipcMain.handle(IPC_CHANNELS.WINDOW_IS_MAXIMIZED, () => {
    return getWindow()?.isMaximized() ?? false
  })

  // Workspaces
  ipcMain.handle(IPC_CHANNELS.WORKSPACE_PICK_FOLDER, async () => {
    const win = getWindow()
    const result = await dialog.showOpenDialog(win ?? undefined!, {
      title: 'Select Workspace Folder',
      properties: ['openDirectory', 'createDirectory']
    })
    if (result.canceled || result.filePaths.length === 0) {
      return { ok: false, cancelled: true }
    }
    return { ok: true, data: result.filePaths[0] }
  })

  ipcMain.handle(IPC_CHANNELS.WORKSPACE_ADD, async (_e, folderPath: unknown, name?: unknown) =>
    wrap(async () => {
      const validPath = z.string().min(1).parse(folderPath)
      const validName = typeof name === 'string' ? name : undefined
      const workspace = await configService.addWorkspace(validPath, validName)
      const metadata = await workspaceService.loadMetadata(workspace.path)
      await watcherService.watch(workspace.path)
      await indexService.rebuild(workspace.path)
      const snippets = await workspaceService.listSnippets(workspace.path)
      return { workspace, metadata, snippets, config: configService.getConfig() }
    })
  )

  ipcMain.handle(IPC_CHANNELS.WORKSPACE_OPEN, async (_e, workspaceId: unknown) =>
    wrap(async () => {
      const id = z.string().min(1).parse(workspaceId)
      const workspace = await configService.setActiveWorkspace(id)
      if (!workspace) throw new Error('Workspace not found.')
      const metadata = await workspaceService.loadMetadata(workspace.path)
      await watcherService.watch(workspace.path)
      await indexService.rebuild(workspace.path)
      const snippets = await workspaceService.listSnippets(workspace.path)
      return { workspace, metadata, snippets, config: configService.getConfig() }
    })
  )

  ipcMain.handle(IPC_CHANNELS.WORKSPACE_REMOVE, async (_e, workspaceId: unknown) =>
    wrap(async () => {
      const id = z.string().min(1).parse(workspaceId)
      const config = await configService.removeWorkspace(id)
      const active = configService.getActiveWorkspace()
      if (active) {
        const metadata = await workspaceService.loadMetadata(active.path)
        await watcherService.watch(active.path)
        await indexService.rebuild(active.path)
        const snippets = await workspaceService.listSnippets(active.path)
        return { config, activeWorkspace: active, metadata, snippets }
      }
      await watcherService.stop()
      const snippets = await workspaceService.listSnippets(null)
      return { config, activeWorkspace: null, metadata: null, snippets }
    })
  )

  ipcMain.handle(IPC_CHANNELS.WORKSPACE_RENAME, async (_e, workspaceId: unknown, name: unknown) =>
    wrap(async () => {
      const id = z.string().min(1).parse(workspaceId)
      const validName = z.string().min(1).max(120).parse(name)
      return configService.renameWorkspace(id, validName)
    })
  )

  ipcMain.handle(IPC_CHANNELS.WORKSPACE_GET_METADATA, async (_e, workspacePath: unknown) =>
    wrap(async () => {
      const validPath = z.string().min(1).parse(workspacePath)
      return workspaceService.loadMetadata(validPath)
    })
  )

  ipcMain.handle(
    IPC_CHANNELS.WORKSPACE_SAVE_METADATA,
    async (_e, workspacePath: unknown, metadata: unknown) =>
      wrap(async () => {
        const validPath = z.string().min(1).parse(workspacePath)
        await workspaceService.saveMetadata(validPath, metadata as WorkspaceMetadata)
      })
  )

  // Settings
  ipcMain.handle(IPC_CHANNELS.SETTINGS_UPDATE, async (_e, patch: unknown) =>
    wrap(async () => {
      const validated = SettingsPatchSchema.parse(patch) as Partial<AppSettings>
      const updated = await configService.updateSettings(validated)
      const win = getWindow()
      if (win && validated.spellcheckEnabled !== undefined) {
        win.webContents.session.setSpellCheckerEnabled(validated.spellcheckEnabled)
      }
      if (win && validated.spellcheckLanguages) {
        try {
          const available = win.webContents.session.availableSpellCheckerLanguages
          const wanted = updated.spellcheckLanguages.filter((l) => available.includes(l))
          if (wanted.length > 0) win.webContents.session.setSpellCheckerLanguages(wanted)
        } catch {
          // Ignore
        }
      }
      return updated
    })
  )

  ipcMain.handle(IPC_CHANNELS.SETTINGS_RESET, async () =>
    wrap(async () => configService.resetSettings())
  )

  // Filesystem
  ipcMain.handle(IPC_CHANNELS.FS_READ_DIR, async (_e, dirPath: unknown, showHidden?: unknown) =>
    wrap(async () => {
      const root = requireActiveRoot()
      const target = z.string().min(1).parse(dirPath)
      return fileService.readDir(root, target, { showHidden: Boolean(showHidden) })
    })
  )

  ipcMain.handle(IPC_CHANNELS.FS_READ_FILE_TEXT, async (_e, filePath: unknown) =>
    wrap(async () => {
      const root = requireActiveRoot()
      const target = z.string().min(1).parse(filePath)
      return fileService.readFileText(root, target)
    })
  )

  ipcMain.handle(
    IPC_CHANNELS.FS_WRITE_FILE_TEXT,
    async (_e, filePath: unknown, content: unknown, overwrite?: unknown) =>
      wrap(async () => {
        const root = requireActiveRoot()
        const target = z.string().min(1).parse(filePath)
        const text = z.string().parse(content)
        await fileService.writeFileText(
          root,
          target,
          text,
          typeof overwrite === 'boolean' ? overwrite : true
        )
        await indexService.indexFile(target)
      })
  )

  ipcMain.handle(IPC_CHANNELS.FS_IS_OWN_TEXT, async (_e, filePath: unknown, text: unknown) =>
    wrap(async () => isOwnText(z.string().min(1).parse(filePath), z.string().parse(text)))
  )

  ipcMain.handle(
    IPC_CHANNELS.FS_CREATE_FILE,
    async (_e, parentDir: unknown, name: unknown, initialContent?: unknown) =>
      wrap(async () => {
        const root = requireActiveRoot()
        const parent = z.string().min(1).parse(parentDir)
        const fileName = z.string().min(1).parse(name)
        const content = typeof initialContent === 'string' ? initialContent : ''
        return fileService.createFile(root, parent, fileName, content)
      })
  )

  ipcMain.handle(IPC_CHANNELS.FS_CREATE_FOLDER, async (_e, parentDir: unknown, name: unknown) =>
    wrap(async () => {
      const root = requireActiveRoot()
      const parent = z.string().min(1).parse(parentDir)
      const folderName = z.string().min(1).parse(name)
      return fileService.createFolder(root, parent, folderName)
    })
  )

  ipcMain.handle(IPC_CHANNELS.FS_RENAME, async (_e, targetPath: unknown, newName: unknown) =>
    wrap(async () => {
      const root = requireActiveRoot()
      const target = z.string().min(1).parse(targetPath)
      const name = z.string().min(1).parse(newName)
      // Which links point here can only be worked out while the old name still exists
      indexService.captureLinksTo(target)
      return fileService.rename(root, target, name)
    })
  )

  ipcMain.handle(IPC_CHANNELS.FS_DELETE, async (_e, targetPath: unknown, mode?: unknown) =>
    wrap(async () => {
      const root = requireActiveRoot()
      const target = z.string().min(1).parse(targetPath)
      const deleteMode = mode === 'permanent' ? 'permanent' : 'trash'
      await fileService.delete(root, target, deleteMode)
    })
  )

  ipcMain.handle(
    IPC_CHANNELS.FS_MOVE,
    async (_e, sourcePath: unknown, targetDir: unknown, overwrite?: unknown) =>
      wrap(async () => {
        const root = requireActiveRoot()
        const source = z.string().min(1).parse(sourcePath)
        const dest = z.string().min(1).parse(targetDir)
        return fileService.move(root, source, dest, Boolean(overwrite))
      })
  )

  ipcMain.handle(IPC_CHANNELS.FS_COPY, async (_e, sourcePath: unknown, targetDir: unknown) =>
    wrap(async () => {
      const root = requireActiveRoot()
      const source = z.string().min(1).parse(sourcePath)
      const dest = z.string().min(1).parse(targetDir)
      return fileService.copy(root, source, dest)
    })
  )

  ipcMain.handle(IPC_CHANNELS.FS_EXISTS, async (_e, targetPath: unknown) =>
    wrap(async () => {
      const root = requireActiveRoot()
      const target = z.string().min(1).parse(targetPath)
      return fileService.exists(root, target)
    })
  )

  ipcMain.handle(IPC_CHANNELS.FS_GET_INFO, async (_e, targetPath: unknown) =>
    wrap(async () => {
      const root = requireActiveRoot()
      const target = z.string().min(1).parse(targetPath)
      return fileService.getInfo(root, target)
    })
  )

  ipcMain.handle(IPC_CHANNELS.FS_COUNT_ITEMS, async (_e, targetPath: unknown) =>
    wrap(async () => {
      const root = requireActiveRoot()
      const target = z.string().min(1).parse(targetPath)
      return fileService.countItems(root, target)
    })
  )

  ipcMain.handle(
    IPC_CHANNELS.FS_SEARCH,
    async (_e, dirPath: unknown, query: unknown, showHidden?: unknown) =>
      wrap(async () => {
        const root = requireActiveRoot()
        const dir = z.string().min(1).parse(dirPath)
        const q = z.string().parse(query)
        return fileService.search(root, dir, q, { showHidden: Boolean(showHidden) })
      })
  )

  ipcMain.handle(IPC_CHANNELS.FS_OPEN_EXTERNAL, async (_e, targetPath: unknown) =>
    wrap(async () => {
      const root = requireActiveRoot()
      const target = z.string().min(1).parse(targetPath)
      await fileService.openExternal(root, target)
    })
  )

  ipcMain.handle(IPC_CHANNELS.FS_REVEAL_IN_EXPLORER, async (_e, targetPath: unknown) =>
    wrap(async () => {
      const root = requireActiveRoot()
      const target = z.string().min(1).parse(targetPath)
      await fileService.revealInExplorer(root, target)
    })
  )

  // CSS Snippets
  ipcMain.handle(IPC_CHANNELS.SNIPPETS_LIST, async () =>
    wrap(async () => {
      const active = configService.getActiveWorkspace()
      return workspaceService.listSnippets(active?.path ?? null)
    })
  )

  ipcMain.handle(IPC_CHANNELS.SNIPPETS_OPEN_FOLDER, async () =>
    wrap(async () => {
      const active = configService.getActiveWorkspace()
      const dir = workspaceService.getSnippetsDir(active?.path ?? null)
      const err = await shell.openPath(dir)
      if (err) throw new Error(err)
      return dir
    })
  )

  ipcMain.handle(IPC_CHANNELS.SNIPPETS_CREATE, async (_e, name: unknown) =>
    wrap(async () => {
      const validName = z.string().min(1).max(80).parse(name)
      const active = configService.getActiveWorkspace()
      return workspaceService.createSnippet(active?.path ?? null, validName)
    })
  )

  // Home dashboard (Phase 3)
  const dashboardService = new DashboardService()
  const requireWorkspaceRoot = (value: unknown): string => {
    const wanted = path.resolve(z.string().min(1).parse(value)).toLowerCase()
    const root = configService.getWorkspaceRoots().find((r) => r.toLowerCase() === wanted)
    if (!root) throw new Error('Unknown workspace.')
    return root
  }

  ipcMain.handle(IPC_CHANNELS.DASHBOARD_LOAD, async (_e, workspacePath: unknown) =>
    wrap(async () => dashboardService.load(requireWorkspaceRoot(workspacePath)))
  )

  ipcMain.handle(IPC_CHANNELS.DASHBOARD_SAVE, async (_e, workspacePath: unknown, data: unknown) =>
    wrap(async () => {
      const valid = z.object({ version: z.literal(1), home: z.object({}).passthrough() }).passthrough()
      await dashboardService.save(requireWorkspaceRoot(workspacePath), valid.parse(data))
    })
  )

  ipcMain.handle(IPC_CHANNELS.DASHBOARD_PICK_IMAGE, async () => {
    const result = await dialog.showOpenDialog(getWindow() ?? undefined!, {
      title: 'Choose an image',
      properties: ['openFile'],
      filters: [
        { name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'bmp', 'svg'] }
      ]
    })
    if (result.canceled || result.filePaths.length === 0) return { ok: false, cancelled: true }
    return wrap(async () => dashboardService.importImage(requireActiveRoot(), result.filePaths[0]))
  })

  ipcMain.handle(IPC_CHANNELS.DEVICE_LOCATION, async () => wrap(getDeviceLocation))

  ipcMain.handle(IPC_CHANNELS.DEVICE_LOCATION_SETTINGS, async () =>
    wrap(async () => shell.openExternal('ms-settings:privacy-location'))
  )

  ipcMain.handle(IPC_CHANNELS.ATLAS_GET, async (_e, request: unknown) => wrap(() => getAtlas(request)))
  ipcMain.handle(IPC_CHANNELS.ATLAS_SAVE_KEYS, async (_e, keys: unknown) => wrap(() => saveAtlasKeys(keys)))
  ipcMain.handle(IPC_CHANNELS.RADIO_LOAD, async () => wrap(loadRadio))
  ipcMain.handle(IPC_CHANNELS.RADIO_SAVE, async (_e, data: unknown) => wrap(async () => saveRadio(data)))

  // Flashcards
  ipcMain.handle(IPC_CHANNELS.FLASHCARDS_CALL, async (_e, call: unknown, args: unknown) => wrap(() => callFlashcards(requireActiveRoot(), call, args)))
  ipcMain.handle(IPC_CHANNELS.FLASHCARDS_PICK, async () => {
    const result = await dialog.showOpenDialog(getWindow() ?? undefined!, {
      title: 'Import an Anki deck',
      properties: ['openFile'],
      filters: [{ name: 'Anki decks', extensions: ['apkg', 'colpkg'] }]
    })
    return result.canceled || !result.filePaths[0] ? { ok: false, cancelled: true } : { ok: true, data: result.filePaths[0] }
  })
  ipcMain.handle(IPC_CHANNELS.FLASHCARDS_IMPORT, async (_e, file: unknown, progress: unknown) =>
    wrap(() => importDeck(requireActiveRoot(), z.string().regex(/\.(apkg|colpkg)$/i).parse(file), z.boolean().parse(progress)))
  )
  ipcMain.handle(IPC_CHANNELS.FLASHCARDS_EXPORT, async (_e, raw: unknown, name: unknown) => {
    const choice = z.object({ deckId: z.number().int().nullable(), progress: z.boolean(), media: z.boolean() }).parse(raw)
    const suggested = z.string().max(500).parse(name).replace(/::/g, ' - ').replace(/[<>:"/\\|?*\x00-\x1f]/g, '').slice(0, 100)
    const root = requireActiveRoot()
    const result = await dialog.showSaveDialog(getWindow() ?? undefined!, {
      title: 'Export flashcards',
      defaultPath: path.join(app.getPath('documents'), `${suggested || 'Flashcards'}.apkg`),
      filters: [{ name: 'Anki deck', extensions: ['apkg'] }]
    })
    if (result.canceled || !result.filePath) return { ok: false, cancelled: true }
    return wrap(async () => ({ ...(await exportDeck(root, result.filePath, choice)), file: result.filePath }))
  })
  ipcMain.handle(IPC_CHANNELS.FLASHCARDS_ADD_MEDIA, async (_e, name: unknown, source: unknown) =>
    wrap(() => addCardMedia(requireActiveRoot(), z.string().min(1).max(300).parse(name), z.union([z.string().min(1), z.instanceof(Uint8Array)]).parse(source)))
  )
  ipcMain.handle(IPC_CHANNELS.FLASHCARDS_OPEN_MEDIA, async (_e, name: unknown) =>
    wrap(async () => {
      const file = cardMediaPath(requireActiveRoot(), z.string().parse(name))
      // Files come from other people's decks: only sound and video may be handed to another program
      if (!file || !/\.(mp3|wav|flac|ogg|oga|opus|m4a|aac|wma|aiff?|amr|3gpp?|spx|mp2|mp4|m4v|webm|mkv|mov|ogv|avi|mpe?g|flv)$/i.test(file)) throw new Error('This file cannot be opened.')
      const problem = await shell.openPath(file)
      if (problem) throw new Error(problem)
    })
  )

  // Web browser
  ipcMain.handle(IPC_CHANNELS.BROWSER_LOAD, async () => wrap(loadBrowser))
  ipcMain.handle(IPC_CHANNELS.BROWSER_SAVE, async (_e, data: unknown) => wrap(async () => saveBrowser(data)))
  ipcMain.handle(IPC_CHANNELS.BROWSER_SIGN_OUT, async () => wrap(signOutEverywhere))
  ipcMain.handle(IPC_CHANNELS.BROWSER_SITES, async () => wrap(async () => listSites()))
  ipcMain.handle(IPC_CHANNELS.BROWSER_SITES_FORGET, async () => wrap(forgetSites))
  ipcMain.handle(IPC_CHANNELS.BROWSER_SITE_SET, async (_e, origin: unknown, senses: unknown, to: unknown) =>
    wrap(async () => setSite(z.string().max(300).parse(origin), z.array(z.enum(['camera', 'microphone'])).max(2).parse(senses), z.enum(['allow', 'block']).nullable().parse(to)))
  )
  ipcMain.handle(IPC_CHANNELS.BROWSER_ANSWER, async (_e, id: unknown, to: unknown) =>
    wrap(async () => answerSite(z.number().int().parse(id), z.enum(['allow', 'block']).nullable().parse(to)))
  )
  ipcMain.handle(IPC_CHANNELS.BROWSER_GUARD, async () => wrap(async () => guardState()))
  ipcMain.handle(IPC_CHANNELS.BROWSER_GUARD_SET, async (_e, change: unknown) => wrap(async () => changeGuard(change)))
  ipcMain.handle(IPC_CHANNELS.BROWSER_LISTS_UPDATE, async () => wrap(updateLists))
  ipcMain.handle(IPC_CHANNELS.BROWSER_PROXY_CHECK, async () => wrap(checkProxy))
  ipcMain.handle(IPC_CHANNELS.BROWSER_DOWNLOADS, async () => wrap(listDownloads))
  ipcMain.handle(IPC_CHANNELS.BROWSER_DOWNLOAD_ACTION, async (e, id: unknown, action: unknown) =>
    wrap(async () => actOnDownload(z.number().int().parse(id), z.enum(['show', 'cancel', 'remove', 'drag']).parse(action), e.sender))
  )
  ipcMain.handle(IPC_CHANNELS.FS_IMPORT, async (_e, targetDir: unknown, sources: unknown) =>
    wrap(async () => fileService.importFiles(requireActiveRoot(), z.string().min(1).parse(targetDir), z.array(z.string().min(1)).max(1000).parse(sources)))
  )
  ipcMain.handle(IPC_CHANNELS.BROWSER_SELECTION, async (_e, id: unknown) => wrap(async () => selectedText(z.number().int().parse(id))))

  // Saved logins. Only the app's own window may ask, never a website.
  const forApp = <T>(channel: string, run: (...args: unknown[]) => Promise<T>): void =>
    ipcMain.handle(channel, async (e, ...args: unknown[]) =>
      wrap(async () => {
        const win = getWindow()
        if (!win || e.senderFrame !== win.webContents.mainFrame) throw new Error('Not allowed.')
        return run(...args)
      })
    )
  const loginId = z.string().min(1).max(100)
  forApp(IPC_CHANNELS.PASSWORDS_LIST, listPasswords)
  forApp(IPC_CHANNELS.PASSWORDS_SWITCH, async (on) => switchPasswords(z.boolean().parse(on)))
  forApp(IPC_CHANNELS.PASSWORDS_FILL, async (page, id) => fillLogin(z.number().int().parse(page), loginId.parse(id)))
  forApp(IPC_CHANNELS.PASSWORDS_OFFER, async (id, answer) => answerOffer(z.number().int().parse(id), z.enum(['save', 'never', 'no']).parse(answer)))
  forApp(IPC_CHANNELS.PASSWORDS_REVEAL, async (id) => revealPassword(loginId.parse(id)))
  forApp(IPC_CHANNELS.PASSWORDS_COPY, async (id) => copyPassword(loginId.parse(id)))
  forApp(IPC_CHANNELS.PASSWORDS_EDIT, async (id, to) =>
    editLogin(loginId.parse(id), z.object({ user: z.string().trim().max(500), password: z.string().max(2000).optional() }).parse(to))
  )
  forApp(IPC_CHANNELS.PASSWORDS_REMOVE, async (id) => removeLogin(loginId.parse(id)))
  forApp(IPC_CHANNELS.PASSWORDS_ALLOW, async (site) => allowSaving(z.string().max(300).parse(site)))

  // Knowledge Index, Links, Search & Graph (Phase 2)
  ipcMain.handle(IPC_CHANNELS.INDEX_SEARCH_ALL, async (_e, query: unknown, limit?: unknown) =>
    wrap(async () =>
      indexService.searchMentions(z.string().parse(query), typeof limit === 'number' ? limit : 60)
    )
  )

  ipcMain.handle(IPC_CHANNELS.INDEX_LIST_SONGS, async () => wrap(async () => indexService.listSongs()))

  ipcMain.handle(IPC_CHANNELS.INDEX_STATS, async () => wrap(async () => indexService.getStats()))

  ipcMain.handle(IPC_CHANNELS.INDEX_REBUILD, async () =>
    wrap(async () => {
      const root = requireActiveRoot()
      await indexService.rebuild(root)
    })
  )

  ipcMain.handle(IPC_CHANNELS.INDEX_LIST_NOTES, async () =>
    wrap(async () => indexService.listNotes())
  )

  ipcMain.handle(IPC_CHANNELS.INDEX_LIST_FILES, async () =>
    wrap(async () => indexService.listFiles())
  )

  ipcMain.handle(IPC_CHANNELS.INDEX_SEARCH, async (_e, query: unknown, limit?: unknown) =>
    wrap(async () => {
      const q = z.string().parse(query)
      const lim = typeof limit === 'number' ? limit : 40
      return indexService.search(q, lim)
    })
  )

  ipcMain.handle(IPC_CHANNELS.INDEX_GET_BACKLINKS, async (_e, filePath: unknown) =>
    wrap(async () => {
      const target = z.string().min(1).parse(filePath)
      return indexService.getBacklinks(target)
    })
  )

  ipcMain.handle(
    IPC_CHANNELS.INDEX_RESOLVE_LINK,
    async (_e, rawTarget: unknown, fromFilePath?: unknown) =>
      wrap(async () => {
        const target = z.string().min(1).parse(rawTarget)
        const from = typeof fromFilePath === 'string' ? fromFilePath : undefined
        return indexService.resolveLinkTarget(target, from)
      })
  )

  ipcMain.handle(IPC_CHANNELS.INDEX_GET_GRAPH, async () =>
    wrap(async () => indexService.getGraphData())
  )

  ipcMain.handle(IPC_CHANNELS.INDEX_LIST_TAGS, async () =>
    wrap(async () => indexService.listTags())
  )

  ipcMain.handle(IPC_CHANNELS.INDEX_LIST_FOLDERS, async () =>
    wrap(async () => indexService.listFolders())
  )

  ipcMain.handle(
    IPC_CHANNELS.INDEX_UPDATE_LINKS_ON_RENAME,
    async (_e, oldPath: unknown, newPath: unknown) =>
      wrap(async () => {
        const oldP = z.string().min(1).parse(oldPath)
        const newP = z.string().min(1).parse(newPath)
        return indexService.updateLinksAfterRename(oldP, newP)
      })
  )

  ipcMain.handle(
    IPC_CHANNELS.INDEX_ATTACH_FILE,
    async (_e, notePath: unknown, fileName: unknown, bytes: unknown) =>
      wrap(async () => {
        const root = requireActiveRoot()
        const note = z.string().min(1).parse(notePath)
        const name = z.string().min(1).parse(fileName)
        // A path for a file that is on the computer already
        const data = typeof bytes === 'string' || bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes as ArrayBuffer)
        return indexService.saveAttachment(root, note, name, data, configService.getConfig().settings.attachmentFolder)
      })
  )
}
