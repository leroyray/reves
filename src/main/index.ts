import { app, BrowserWindow, ipcMain, Menu, protocol, session, shell } from 'electron'
import path from 'path'
import { IPC_CHANNELS } from '@shared/channels'
import { ConfigService } from './services/configService'
import { WorkspaceService } from './services/workspaceService'
import { FileService, assertPathInsideRoot } from './services/fileService'
import { WatcherService } from './services/watcherService'
import { IndexService } from './services/indexService'
import { isOwnRequest, serveLocalFile } from './services/mediaProtocol'
import { serveRadioStream } from './services/radioService'
import { setUpGuard } from './services/webGuard'
import { allowWebPages, sendWebEvent, setUpWebSession } from './services/browserService'
import { RADIO_HOST } from '@shared/radio'
import { FLASHCARDS_HOST } from '@shared/flashcards'
import { serveCardMedia } from './services/flashcardService'
import { registerIpcHandlers } from './ipc/registerHandlers'

// Register custom local-file protocol before app is ready
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'reves-file',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true, // Filters and waveforms read pixels and sound
      stream: true
    }
  }
])

let mainWindow: BrowserWindow | null = null

function openWebUrl(url: string): void {
  if (/^(https?|mailto):/i.test(url)) shell.openExternal(url).catch(() => {})
}
const tellBrowser = sendWebEvent(() => mainWindow)
const configService = new ConfigService()
const workspaceService = new WorkspaceService()
const fileService = new FileService()
const indexService = new IndexService(() => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(IPC_CHANNELS.INDEX_UPDATED)
  }
})
const watcherService = new WatcherService((event) => {
  if (event.event === 'add' || event.event === 'change') {
    indexService.indexFile(event.path).catch(() => {})
  } else if (event.event === 'unlink') {
    indexService.removeFile(event.path)
  } else if (event.event === 'addDir') {
    indexService.addFolder(event.path)
  } else if (event.event === 'unlinkDir') {
    const active = configService.getActiveWorkspace()
    if (active) indexService.rebuild(active.path).catch(() => {})
  }
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(IPC_CHANNELS.FS_CHANGED, event)
  }
})

function createWindow(): void {
  const settings = configService.getSettings()
  const isDark = settings.theme !== 'light'

  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 880,
    minHeight: 560,
    show: false,
    title: 'Rêves',
    titleBarStyle: 'hidden',
    backgroundColor: settings.uiTheme === 'cyberpunk' ? '#07050d' : isDark ? '#111215' : '#f7f7f8',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      plugins: true, // Built-in PDF viewer
      webviewTag: true, // Web pages, each checked in allowWebPages
      spellcheck: settings.spellcheckEnabled
    }
  })

  allowWebPages(mainWindow, () => configService.getSettings(), tellBrowser)

  // Configure spellchecker languages
  try {
    const available = mainWindow.webContents.session.availableSpellCheckerLanguages
    const wanted = settings.spellcheckLanguages.filter((l) => available.includes(l))
    if (wanted.length > 0) {
      mainWindow.webContents.session.setSpellCheckerLanguages(wanted)
    }
  } catch {
    // Ignore spellchecker init issues
  }

  // Native right-click spelling suggestions when editing
  mainWindow.webContents.on('context-menu', (_event, params) => {
    if (!params.misspelledWord && !params.isEditable) return
    const menuItems: Electron.MenuItemConstructorOptions[] = []
    for (const suggestion of params.dictionarySuggestions.slice(0, 6)) {
      menuItems.push({
        label: suggestion,
        click: () => mainWindow?.webContents.replaceMisspelling(suggestion)
      })
    }
    if (params.misspelledWord) {
      if (menuItems.length > 0) menuItems.push({ type: 'separator' })
      menuItems.push({
        label: `Add "${params.misspelledWord}" to dictionary`,
        click: () =>
          mainWindow?.webContents.session.addWordToSpellCheckerDictionary(params.misspelledWord)
      })
    }
    if (menuItems.length > 0) {
      Menu.buildFromTemplate(menuItems).popup({ window: mainWindow ?? undefined })
    }
  })

  // The app window must never leave the app: web links open in the default browser
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    openWebUrl(url)
    return { action: 'deny' }
  })
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (url === mainWindow?.webContents.getURL()) return
    event.preventDefault()
    openWebUrl(url)
  })

  // Let the renderer write unsaved notes before the window goes away
  let readyToClose = false
  mainWindow.on('close', (event) => {
    const win = mainWindow
    if (readyToClose || !win || win.webContents.isCrashed()) return
    event.preventDefault()
    const finish = (): void => {
      if (readyToClose) return
      readyToClose = true
      clearTimeout(timer)
      ipcMain.removeListener(IPC_CHANNELS.APP_FLUSH_DONE, finish)
      if (!win.isDestroyed()) win.close()
    }
    const timer = setTimeout(finish, 3000)
    ipcMain.on(IPC_CHANNELS.APP_FLUSH_DONE, finish)
    win.webContents.send(IPC_CHANNELS.APP_FLUSH_REQUEST)
  })

  mainWindow.on('ready-to-show', () => {
    mainWindow?.show()
  })

  mainWindow.on('maximize', () => {
    mainWindow?.webContents.send(IPC_CHANNELS.WINDOW_MAXIMIZED_CHANGED, true)
  })

  mainWindow.on('unmaximize', () => {
    mainWindow?.webContents.send(IPC_CHANNELS.WINDOW_MAXIMIZED_CHANGED, false)
  })

  mainWindow.on('closed', () => {
    mainWindow = null
  })

  if (process.env.ELECTRON_RENDERER_URL) {
    mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'))
  }
}

const gotSingleInstanceLock = app.requestSingleInstanceLock()
if (!gotSingleInstanceLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.focus()
    }
  })

  app.whenReady().then(async () => {
    await configService.init()

    session.defaultSession.webRequest.onBeforeRequest({ urls: ['reves-file://*/*'] }, (details, done) =>
      done({ cancel: !isOwnRequest(details) })
    )

    // Securely serve files strictly inside registered workspace roots
    protocol.handle('reves-file', (request) => {
      try {
        const parsed = new URL(request.url)
        if (parsed.host === RADIO_HOST) return serveRadioStream(parsed.searchParams.get('url') ?? '')
        if (parsed.host === FLASHCARDS_HOST) {
          return serveCardMedia(parsed, request, (id) => configService.getConfig().workspaces.find((w) => w.id === id)?.path)
        }
        const rawPath = parsed.searchParams.get('path') ?? ''
        if (!rawPath) {
          return new Response('Missing file path', { status: 400 })
        }
        const roots = configService.getWorkspaceRoots()
        let allowedPath: string | null = null
        for (const root of roots) {
          try {
            allowedPath = assertPathInsideRoot(rawPath, root)
            break
          } catch {
            // Try next registered workspace root
          }
        }
        if (!allowedPath) {
          return new Response('Access denied', { status: 403 })
        }
        return serveLocalFile(allowedPath, request)
      } catch {
        return new Response('Invalid request', { status: 400 })
      }
    })

    setUpWebSession(configService.getSettings(), tellBrowser)
    await setUpGuard(tellBrowser)

    registerIpcHandlers(
      () => mainWindow,
      configService,
      workspaceService,
      fileService,
      watcherService,
      indexService
    )

    createWindow()

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createWindow()
      }
    })
  })

  app.on('before-quit', async () => {
    await watcherService.stop()
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit()
    }
  })
}
