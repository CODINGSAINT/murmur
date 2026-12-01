import path from 'path'
import { app, BrowserWindow, Menu, nativeImage, Notification, shell, Tray } from 'electron'
import { electronApp, is, optimizer } from '@electron-toolkit/utils'
import { autoUpdater } from 'electron-updater'
import icon from '../../resources/icon.png?asset'
import { getBrainSummary, readBrainNote } from './brain/service'
import { MurmurOrchestrator } from './engine'
import { fixProcessPath } from './env'
import { broadcastEvent, registerIpcHandlers, setRemoteEventSink } from './ipc'
import { McpHubService } from './mcp/hub'
import { MobileRemoteServer } from './remote/server'
import { RuntimeRegistry } from './runtimes'
import { MurmurStore } from './store'
import { NarrationService } from './studio/narration/service'
import { PostPilotService } from './studio/postpilot/service'
import { ProductionDeskService } from './studio/production/service'
import { speakReply, transcribeVoice } from './voice'

let mainWindow: BrowserWindow | null = null
let tray: Tray | null = null
let store: MurmurStore | null = null
let orchestrator: MurmurOrchestrator | null = null
let mcpHub: McpHubService | null = null
let postPilot: PostPilotService | null = null
let remoteServer: MobileRemoteServer | null = null
let isQuitting = false

// Single-instance lock
const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    focusMainWindow()
  })
}

function focusMainWindow(): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createWindow()
    return
  }
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.show()
  mainWindow.focus()
}

function createWindow(): BrowserWindow {
  const isMac = process.platform === 'darwin'

  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 640,
    show: false,
    backgroundColor: '#00000000',
    ...(process.platform === 'win32'
      ? { backgroundMaterial: 'acrylic' as const }
      : isMac
        ? { vibrancy: 'under-window' as const, visualEffectState: 'active' as const }
        : { backgroundColor: '#050506' }),
    autoHideMenuBar: true,
    icon,
    titleBarStyle: isMac ? 'hiddenInset' : 'hidden',
    ...(isMac
      ? { trafficLightPosition: { x: 16, y: 14 } }
      : {
          titleBarOverlay: {
            color: '#00000000',
            symbolColor: '#9aa0b4',
            height: 40
          }
        }),
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      sandbox: false
    }
  })

  win.on('ready-to-show', () => {
    win.show()
  })

  win.on('closed', () => {
    if (mainWindow === win) {
      mainWindow = null
    }
  })

  win.webContents.setWindowOpenHandler((details) => {
    if (/^https?:\/\//i.test(details.url)) {
      void shell.openExternal(details.url)
    }
    return { action: 'deny' }
  })

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    void win.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    void win.loadFile(path.join(__dirname, '../renderer/index.html'))
  }

  mainWindow = win
  return win
}

function createTray(): void {
  try {
    const img = nativeImage.createFromPath(icon)
    const trayIcon = img.isEmpty() ? img : img.resize({ width: 18, height: 18 })
    tray = new Tray(trayIcon)
    tray.setToolTip('murmur — Local AI Crew')
    const menu = Menu.buildFromTemplate([
      {
        label: 'Open murmur',
        click: () => focusMainWindow()
      },
      { type: 'separator' },
      {
        label: 'Quit',
        click: () => {
          isQuitting = true
          app.quit()
        }
      }
    ])
    tray.setContextMenu(menu)
    tray.on('click', () => focusMainWindow())
  } catch {
    // Tray creation is optional on headless/minimal Linux setups
  }
}

function setupAutoUpdater(): void {
  if (is.dev) return
  try {
    autoUpdater.autoDownload = true
    autoUpdater.autoInstallOnAppQuit = true
    autoUpdater.on('error', () => {
      // Silently ignore offline/update check failures
    })
    void autoUpdater.checkForUpdatesAndNotify().catch(() => {})
  } catch {
    // Ignore updater initialization failures in unpackaged builds
  }
}

app.whenReady().then(async () => {
  fixProcessPath()
  electronApp.setAppUserModelId('dev.murmur.app')

  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  const userDataDir = app.getPath('userData')
  const dataDir = path.join(userDataDir, 'data')
  const studioDir = path.join(userDataDir, 'studio')

  store = new MurmurStore(dataDir)
  const runtimes = new RuntimeRegistry(userDataDir)

  mcpHub = new McpHubService({
    dataDir,
    emit: broadcastEvent
  })

  postPilot = new PostPilotService({
    baseDir: path.join(studioDir, 'postpilot'),
    emit: broadcastEvent
  })

  const narration = new NarrationService({
    localStudioDir: store.getSettings().voiceStudioDir,
    baseDir: path.join(studioDir, 'narration'),
    mcpHub,
    emit: broadcastEvent
  })

  const productionDesk = new ProductionDeskService({
    baseDir: path.join(studioDir, 'production'),
    mcpHub,
    narrationService: narration,
    postPilotService: postPilot,
    emit: broadcastEvent
  })

  // Register unified MCP tools exposed by murmur's embedded MCP server
  postPilot.registerMcpTools(mcpHub)
  productionDesk.registerMcpTools(mcpHub)
  narration.registerMcpTools(mcpHub)

  mcpHub.registerTool(
    'brain_summary',
    'Summarize the configured Shared Brain Vault notes and structure.',
    () => getBrainSummary(store?.getSettings().memoryDir)
  )
  mcpHub.registerTool(
    'brain_read_note',
    'Read a markdown note from the Shared Brain Vault by relative path.',
    (args) =>
      readBrainNote(store?.getSettings().memoryDir, String(args.relativePath || args.path || ''))
  )
  mcpHub.registerTool(
    'murmur_list_agents',
    'List all configured AI crew agents in murmur.',
    () => store?.listAgents() ?? []
  )

  void mcpHub.startServer().catch(() => {
    // Non-fatal if localhost bind fails in restricted environments
  })

  orchestrator = new MurmurOrchestrator({
    store,
    runtimes,
    emit: broadcastEvent,
    onAgentFinished: ({ conversation, message, agent }) => {
      const win = mainWindow
      const isFocused = Boolean(win && !win.isDestroyed() && win.isFocused())
      if (!isFocused && Notification.isSupported()) {
        const body =
          message.status === 'error'
            ? message.error?.message || 'Run failed'
            : message.text.trim().slice(0, 140) || 'Finished.'
        const notif = new Notification({
          title: `${agent.name} in ${conversation.title}`,
          body,
          icon
        })
        notif.on('click', () => focusMainWindow())
        notif.show()
      }
    }
  })

  const activeStore = store
  const activeOrchestrator = orchestrator

  remoteServer = new MobileRemoteServer({
    userDataDir,
    listAgents: () => activeStore.listAgents(),
    listConversations: () => activeStore.listConversations(),
    listMessages: (conversationId) => activeStore.listMessages(conversationId),
    getPresence: () => activeOrchestrator.getPresence(),
    getSettings: () => activeStore.getSettings(),
    sendMessage: (input) => activeOrchestrator.sendMessage(input),
    cancelRun: (messageId) => activeOrchestrator.cancelRun(messageId),
    transcribeVoice: (wav) => transcribeVoice(wav),
    speakReply: async (messageId) => {
      const found = activeStore.findMessageById(messageId)
      if (!found) throw new Error('Reply not found.')
      return speakReply(found.message, activeStore.getSettings(), narration)
    },
    emit: broadcastEvent
  })
  setRemoteEventSink((event) => remoteServer?.pushEvent(event))

  registerIpcHandlers({
    store,
    runtimes,
    orchestrator,
    mcpHub,
    postPilot,
    productionDesk,
    narration,
    remote: remoteServer,
    getMainWindow: () => mainWindow
  })

  createWindow()
  createTray()
  setupAutoUpdater()

  // Scan local CLIs in background and seed default crew on first run
  void runtimes.scan().then((detected) => {
    broadcastEvent({ type: 'runtimes.changed', runtimes: detected })
    if (!store) return
    const { seededAgents, seededConversation } = store.seedIfEmpty(detected)
    if (seededAgents.length > 0) {
      broadcastEvent({ type: 'agents.changed', agents: store.listAgents() })
    }
    if (seededConversation) {
      broadcastEvent({ type: 'conversation.upserted', conversation: seededConversation })
    }
  })

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow()
    } else {
      focusMainWindow()
    }
  })
})

app.on('before-quit', () => {
  isQuitting = true
  setRemoteEventSink(null)
  void remoteServer?.stop()
  postPilot?.shutdown()
  void mcpHub?.shutdown()
  orchestrator?.dispose()
  store?.flushAll()
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' && isQuitting) {
    app.quit()
  } else if (process.platform !== 'darwin') {
    app.quit()
  }
})
