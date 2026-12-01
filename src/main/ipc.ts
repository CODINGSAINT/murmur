import os from 'os'
import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import {
  API_METHODS,
  EVENT_CHANNEL,
  channelFor,
  type AppInfo,
  type HandoffInput,
  type MurmurApi,
  type SendMessageInput
} from '../shared/ipc'
import type {
  AgentDraft,
  Conversation,
  ConversationDraft,
  McpConnectionDraft,
  Message,
  MascotReply,
  MurmurEvent,
  NarrationGenerateInput,
  NarrationPronunciation,
  PostPilotAccount,
  PostPilotPost,
  PostPilotProfile,
  PostPilotScheduleInput,
  PostPilotSettings,
  ProductionChannel,
  ProductionScript,
  RuntimeDefinition,
  Settings
} from '../shared/types'
import { getBrainSummary, readBrainNote } from './brain/service'
import type { MurmurOrchestrator } from './engine'
import { cleanupWorktree, inspectWorktreeChanges, mergeWorktreeIntoMain } from './engine/worktree'
import type { McpHubService } from './mcp/hub'
import type { RuntimeRegistry } from './runtimes'
import { newId, type MurmurStore } from './store'
import { customizeMascot } from './mascot'
import { parseMascotRequest } from '../shared/mascot'
import { speakReply, transcribeVoice } from './voice'
import type { MobileRemoteServer } from './remote/server'
import type { NarrationService } from './studio/narration/service'
import type { PostPilotService } from './studio/postpilot/service'
import type { ProductionDeskService } from './studio/production/service'

export type ApiMethodName = (typeof API_METHODS)[number]

let remoteEventSink: ((event: MurmurEvent) => void) | null = null

export function setRemoteEventSink(sink: ((event: MurmurEvent) => void) | null): void {
  remoteEventSink = sink
}

export function broadcastEvent(event: MurmurEvent): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed() && !win.webContents.isDestroyed()) {
      win.webContents.send(EVENT_CHANNEL, event)
    }
  }
  remoteEventSink?.(event)
}

export interface RegisterIpcDeps {
  store: MurmurStore
  runtimes: RuntimeRegistry
  orchestrator: MurmurOrchestrator
  mcpHub: McpHubService
  postPilot: PostPilotService
  productionDesk: ProductionDeskService
  narration: NarrationService
  remote: MobileRemoteServer
  getMainWindow: () => BrowserWindow | null
}

export function registerIpcHandlers(deps: RegisterIpcDeps): void {
  const {
    store,
    runtimes,
    orchestrator,
    mcpHub,
    postPilot,
    productionDesk,
    narration,
    remote,
    getMainWindow
  } = deps

  const handleMascot = async (request: string): Promise<MascotReply> => {
    const reply = await customizeMascot(request, store, async () => {
      const options: Electron.OpenDialogOptions = {
        title: 'Choose your murmur companion GIF',
        properties: ['openFile'],
        filters: [{ name: 'Animated GIF', extensions: ['gif'] }]
      }
      const win = getMainWindow()
      const result = win
        ? await dialog.showOpenDialog(win, options)
        : await dialog.showOpenDialog(options)
      return result.canceled ? null : result.filePaths[0] || null
    })
    if (reply.settings) broadcastEvent({ type: 'settings.changed', settings: reply.settings })
    return reply
  }

  const handlers: {
    [K in ApiMethodName]: (
      event: Electron.IpcMainInvokeEvent,
      ...args: Parameters<MurmurApi[K]>
    ) => ReturnType<MurmurApi[K]>
  } = {
    // ── app ──
    getAppInfo: async (): Promise<AppInfo> => ({
      version: app.getVersion(),
      platform: process.platform,
      userDataDir: app.getPath('userData'),
      homeDir: os.homedir()
    }),

    openExternal: async (_, url: string): Promise<void> => {
      if (typeof url === 'string' && /^https?:\/\//i.test(url)) {
        await shell.openExternal(url)
      }
    },

    revealPath: async (_, targetPath: string): Promise<void> => {
      if (typeof targetPath === 'string' && targetPath.trim()) {
        shell.showItemInFolder(targetPath)
      }
    },

    pickDirectory: async (_, defaultPath?: string): Promise<string | null> => {
      const win = getMainWindow()
      const opts: Electron.OpenDialogOptions = {
        properties: ['openDirectory', 'createDirectory'],
        defaultPath: defaultPath || store.getSettings().defaultWorkspace || os.homedir()
      }
      const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
      if (res.canceled || res.filePaths.length === 0) return null
      return res.filePaths[0]
    },

    pickFile: async (
      _,
      filters?: { name: string; extensions: string[] }[]
    ): Promise<string | null> => {
      const win = getMainWindow()
      const opts: Electron.OpenDialogOptions = {
        properties: ['openFile'],
        ...(filters && filters.length > 0 ? { filters } : {})
      }
      const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
      if (res.canceled || res.filePaths.length === 0) return null
      return res.filePaths[0]
    },

    windowControl: async (ev, action: 'minimize' | 'maximize' | 'close'): Promise<void> => {
      const win = BrowserWindow.fromWebContents(ev.sender) ?? getMainWindow()
      if (!win || win.isDestroyed()) return
      if (action === 'minimize') {
        win.minimize()
      } else if (action === 'maximize') {
        if (win.isMaximized()) win.unmaximize()
        else win.maximize()
      } else if (action === 'close') {
        win.close()
      }
    },

    // ── runtimes ──
    listRuntimes: async () => runtimes.list(),

    rescanRuntimes: async () => {
      const list = await runtimes.scan()
      broadcastEvent({ type: 'runtimes.changed', runtimes: list })
      return list
    },

    saveCustomRuntime: async (_, def: RuntimeDefinition) => {
      const list = await runtimes.saveCustom(def)
      broadcastEvent({ type: 'runtimes.changed', runtimes: list })
      return list
    },

    deleteCustomRuntime: async (_, id: string) => {
      const list = await runtimes.deleteCustom(id)
      broadcastEvent({ type: 'runtimes.changed', runtimes: list })
      return list
    },

    // ── agents ──
    listAgents: async () => store.listAgents(),

    createAgent: async (_, draft: AgentDraft) => {
      const agent = store.createAgent(draft)
      broadcastEvent({ type: 'agents.changed', agents: store.listAgents() })
      return agent
    },

    updateAgent: async (_, id: string, patch: Partial<AgentDraft>) => {
      const agent = store.updateAgent(id, patch)
      broadcastEvent({ type: 'agents.changed', agents: store.listAgents() })
      return agent
    },

    deleteAgent: async (_, id: string) => {
      store.deleteAgent(id)
      broadcastEvent({ type: 'agents.changed', agents: store.listAgents() })
    },

    getPresence: async () => orchestrator.getPresence(),

    // ── conversations ──
    listConversations: async () => store.listConversations(),

    createConversation: async (_, draft: ConversationDraft) => {
      const conv = store.createConversation(draft)
      broadcastEvent({ type: 'conversation.upserted', conversation: conv })
      return conv
    },

    updateConversation: async (_, id: string, patch: Partial<Conversation>) => {
      const conv = store.updateConversation(id, patch)
      broadcastEvent({ type: 'conversation.upserted', conversation: conv })
      return conv
    },

    deleteConversation: async (_, id: string) => {
      store.deleteConversation(id)
      broadcastEvent({ type: 'conversation.deleted', conversationId: id })
    },

    listMessages: async (_, conversationId: string) => store.listMessages(conversationId),

    markRead: async (_, conversationId: string) => {
      const conv = store.getConversation(conversationId)
      if (!conv || !conv.unread) return
      const updated = store.updateConversation(conversationId, {
        unread: 0,
        updatedAt: conv.updatedAt
      })
      broadcastEvent({ type: 'conversation.upserted', conversation: updated })
    },

    // ── runs ──
    sendMessage: async (_, input: SendMessageInput) => {
      if (!parseMascotRequest(input.text)) return orchestrator.sendMessage(input)
      if (!store.getConversation(input.conversationId)) throw new Error('Conversation not found.')
      const reply = await handleMascot(input.text)
      const now = Date.now()
      const userMessage: Message = {
        id: newId('msg'),
        conversationId: input.conversationId,
        role: 'user',
        text: input.text,
        tools: [],
        status: 'done',
        createdAt: now
      }
      const response: Message = {
        id: newId('msg'),
        conversationId: input.conversationId,
        role: 'system',
        text: reply.message || '',
        tools: [],
        status: 'done',
        createdAt: now + 1
      }
      for (const message of [userMessage, response]) {
        store.appendMessage(message)
        broadcastEvent({ type: 'message.upserted', message })
      }
      const conversation = store.updateConversation(input.conversationId, {
        lastMessagePreview: response.text
      })
      broadcastEvent({ type: 'conversation.upserted', conversation })
      return { userMessage, agentMessages: [response] }
    },
    handoff: async (_, input: HandoffInput) => orchestrator.handoff(input),
    cancelRun: async (_, messageId: string) => orchestrator.cancelRun(messageId),
    retry: async (_, messageId: string) => orchestrator.retry(messageId),
    getRunLog: async (_, messageId: string) => store.getRunLog(messageId),

    // ── settings ──
    getSettings: async () => store.getSettings(),
    narConnectLocalStudio: async (_, directory: string) => {
      const state = await narration.connectLocalStudio(directory)
      const settings = store.updateSettings({ voiceStudioDir: directory })
      broadcastEvent({ type: 'settings.changed', settings })
      return state
    },
    transcribeVoice: async (_, wav: Uint8Array) => transcribeVoice(wav),
    speakReply: async (_, messageId: string) => {
      const found = store.findMessageById(messageId)
      if (!found) throw new Error('Reply not found.')
      return speakReply(found.message, store.getSettings(), narration)
    },
    customizeMascot: async (_, request: string) => handleMascot(request),
    updateSettings: async (_, patch: Partial<Settings>) => store.updateSettings(patch),

    // ── unified MCP hub ──
    mcpGetState: async () => mcpHub.getState(),
    mcpSaveConnection: async (_, draft: McpConnectionDraft) => mcpHub.saveConnection(draft),
    mcpDeleteConnection: async (_, id: string) => mcpHub.deleteConnection(id),
    mcpTestConnection: async (_, id: string) => mcpHub.testConnection(id),
    mcpCallTool: async (_, serverId: string, toolName: string, args: Record<string, unknown>) =>
      mcpHub.callTool(serverId, toolName, args),
    mcpToggleServer: async (_, enabled: boolean, port?: number) =>
      mcpHub.toggleServer(enabled, port),

    // ── built-in PostPilot ──
    ppGetState: async () => postPilot.getState(),
    ppSaveProfile: async (_, profile: Partial<PostPilotProfile> & { name: string }) =>
      postPilot.saveProfile(profile),
    ppDeleteProfile: async (_, id: string) => postPilot.deleteProfile(id),
    ppSaveAccount: async (
      _,
      account: Partial<PostPilotAccount> & {
        profileId: string
        platform: PostPilotAccount['platform']
        handle: string
      }
    ) => postPilot.saveAccount(account),
    ppDeleteAccount: async (_, id: string) => postPilot.deleteAccount(id),
    ppSchedulePost: async (_, input: PostPilotScheduleInput) => postPilot.schedulePost(input),
    ppUpdatePost: async (
      _,
      id: string,
      patch: Partial<Pick<PostPilotPost, 'title' | 'caption' | 'publishAt'>>
    ) => postPilot.updatePost(id, patch),
    ppPostAction: async (
      _,
      id: string,
      action: 'post-now' | 'cancel' | 'retry' | 'mark-published' | 'delete'
    ) => postPilot.postAction(id, action),
    ppUpdateSettings: async (_, patch: Partial<PostPilotSettings>) =>
      postPilot.updateSettings(patch),

    // ── built-in Production Desk ──
    prodGetState: async () => productionDesk.getState(),
    prodSaveChannel: async (_, channel: ProductionChannel) => productionDesk.saveChannel(channel),
    prodDeleteChannel: async (_, id: string) => productionDesk.deleteChannel(id),
    prodSubmitScript: async (_, script: ProductionScript) => productionDesk.submitScript(script),
    prodJobAction: async (_, id: string, action: 'run' | 'resume' | 'schedule' | 'delete') =>
      productionDesk.jobAction(id, action),
    prodScanFolders: async () => productionDesk.scanFolders(),

    // ── built-in Narration Studio ──
    narGetState: async () => narration.getState(),
    narRefreshVoices: async () => narration.refreshVoices(),
    narGenerate: async (_, input: NarrationGenerateInput) => narration.generate(input),
    narDeleteJob: async (_, id: string) => narration.deleteJob(id),
    narSavePronunciations: async (_, items: NarrationPronunciation[], expandRupees?: boolean) =>
      narration.savePronunciations(items, expandRupees),
    narSetOutputDir: async (_, dir: string) => narration.setOutputDir(dir),

    // ── shared brain vault ──
    getBrainSummary: async () => getBrainSummary(store.getSettings().memoryDir),
    readBrainNote: async (_, relativePath: string) =>
      readBrainNote(store.getSettings().memoryDir, relativePath),

    // ── git worktree isolation ──
    worktreeDiff: async (_, worktreePath: string) => inspectWorktreeChanges(worktreePath),

    worktreeMerge: async (_, conversationId: string, messageId: string) => {
      const msg = store.getMessage(conversationId, messageId)
      if (!msg?.worktree) {
        return { ok: false, message: 'No git worktree attached to this message.' }
      }
      const res = await mergeWorktreeIntoMain(
        msg.worktree.path,
        msg.worktree.repoPath,
        msg.worktree.branch
      )
      if (res.ok) {
        const updated: Message = {
          ...msg,
          worktree: { ...msg.worktree, merged: true, cleaned: true }
        }
        store.updateMessage(updated, true)
        broadcastEvent({ type: 'message.upserted', message: updated })
      }
      return res
    },

    worktreeDiscard: async (_, conversationId: string, messageId: string) => {
      const msg = store.getMessage(conversationId, messageId)
      if (!msg?.worktree) return
      await cleanupWorktree(msg.worktree.path, msg.worktree.repoPath, msg.worktree.branch)
      const updated: Message = {
        ...msg,
        worktree: { ...msg.worktree, cleaned: true, changedFiles: 0 }
      }
      store.updateMessage(updated, true)
      broadcastEvent({ type: 'message.upserted', message: updated })
    },

    // ── mobile remote control ──
    remoteGetStatus: async () => remote.getStatus(),
    remoteStart: async () => remote.start(),
    remoteStop: async () => remote.stop(),
    remoteApprove: async (_, requestId: string) => remote.approveRequest(requestId),
    remoteDeny: async (_, requestId: string) => remote.denyRequest(requestId),
    remoteDisconnect: async (_, deviceId: string) => remote.disconnectDevice(deviceId),
    remoteRotateQr: async () => remote.rotateQr()
  }

  for (const method of API_METHODS) {
    const channel = channelFor(method)
    ipcMain.removeHandler(channel)
    ipcMain.handle(channel, (event, ...args: unknown[]) => {
      const fn = handlers[method] as (ev: Electron.IpcMainInvokeEvent, ...a: unknown[]) => unknown
      return fn(event, ...args)
    })
  }
}
