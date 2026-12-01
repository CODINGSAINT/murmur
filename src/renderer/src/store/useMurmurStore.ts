import { create } from 'zustand'
import type { AppInfo } from '../../../shared/ipc'
import type {
  Agent,
  AgentDraft,
  AgentPresence,
  BrainSummary,
  Conversation,
  ConversationDraft,
  GroupStrategy,
  McpConnection,
  McpConnectionDraft,
  McpHubServerStatus,
  Message,
  MurmurEvent,
  NarrationGenerateInput,
  NarrationJob,
  NarrationPronunciation,
  NarrationState,
  PostPilotAccount,
  PostPilotPost,
  PostPilotProfile,
  PostPilotScheduleInput,
  PostPilotSettings,
  PostPilotState,
  ProductionChannel,
  ProductionJob,
  ProductionScript,
  ProductionState,
  RemoteControlStatus,
  RuntimeDefinition,
  RuntimeInfo,
  Settings,
  ToolCall
} from '../../../shared/types'
import { getApi } from '../lib/api'

export interface LogEntry {
  line: string
  stream: 'stdout' | 'stderr' | 'system'
}

export type ActiveView =
  | { kind: 'chat' }
  | { kind: 'postpilot' }
  | { kind: 'production' }
  | { kind: 'narration' }
  | { kind: 'mcp' }
  | { kind: 'brain' }

interface PendingDelta {
  conversationId: string
  text: string
  thinking: string
}

// Frame-coalescing buffer for high-frequency streaming deltas
const pendingDeltas = new Map<string, PendingDelta>()
let deltaRafId: number | null = null
let unsubscribeEvents: (() => void) | null = null

export interface MurmurStore {
  initialized: boolean
  loading: boolean
  appInfo: AppInfo | null
  settings: Settings
  runtimes: RuntimeInfo[]
  agents: Agent[]
  presence: Record<string, AgentPresence>
  conversations: Conversation[]
  messagesByConv: Record<string, Message[]>
  loadedConversations: Record<string, boolean>
  logsByMessage: Record<string, LogEntry[]>
  brainSummary: BrainSummary | null

  // Built-in Studio v2 state
  mcpServer: McpHubServerStatus | null
  mcpConnections: McpConnection[]
  postPilot: PostPilotState | null
  production: ProductionState | null
  narration: NarrationState | null
  remoteStatus: RemoteControlStatus | null

  // UI state
  activeView: ActiveView
  activeConversationId: string | null
  selectedRunMessageId: string | null
  railCollapsed: boolean
  railWidth: number
  activityOpen: boolean
  activityWidth: number
  searchQuery: string
  commandPaletteOpen: boolean
  agentStudio: { open: boolean; agent?: Agent }
  newGroupOpen: boolean
  settingsOpen: boolean
  settingsTab: 'general' | 'engine' | 'runtimes' | 'about'
  remoteDialogOpen: boolean

  // UI actions
  init: () => Promise<void>
  setActiveView: (view: ActiveView) => void
  selectConversation: (id: string | null) => Promise<void>
  setSelectedRunMessageId: (id: string | null) => void
  setRailCollapsed: (v: boolean) => void
  setRailWidth: (w: number) => void
  setActivityOpen: (v: boolean) => void
  setActivityWidth: (w: number) => void
  setSearchQuery: (q: string) => void
  setCommandPaletteOpen: (v: boolean) => void
  openAgentStudio: (agent?: Agent) => void
  closeAgentStudio: () => void
  setNewGroupOpen: (v: boolean) => void
  openSettings: (tab?: 'general' | 'engine' | 'runtimes' | 'about') => void
  closeSettings: () => void
  setRemoteDialogOpen: (v: boolean) => void
  refreshRemoteStatus: () => Promise<RemoteControlStatus>
  startRemote: () => Promise<RemoteControlStatus>
  stopRemote: () => Promise<RemoteControlStatus>
  approveRemote: (requestId: string) => Promise<RemoteControlStatus>
  denyRemote: (requestId: string) => Promise<RemoteControlStatus>
  disconnectRemote: (deviceId: string) => Promise<RemoteControlStatus>
  rotateRemoteQr: () => Promise<RemoteControlStatus>

  // Chat & Agent domain actions
  sendMessage: (text: string, targetAgentIds?: string[]) => Promise<void>
  handoffMessage: (fromMessageId: string, toAgentId: string, note?: string) => Promise<void>
  retryMessage: (messageId: string) => Promise<void>
  cancelRun: (messageId: string) => Promise<void>
  loadRunLog: (messageId: string) => Promise<void>

  openOrCreateDirectChat: (agentId: string) => Promise<void>
  createGroupChat: (draft: ConversationDraft) => Promise<Conversation>
  updateConversation: (id: string, patch: Partial<Conversation>) => Promise<void>
  setConversationStrategy: (id: string, strategy: GroupStrategy) => Promise<void>
  deleteConversation: (id: string) => Promise<void>

  saveAgent: (draft: AgentDraft, existingId?: string) => Promise<Agent>
  deleteAgent: (id: string) => Promise<void>

  updateSettings: (patch: Partial<Settings>) => Promise<void>
  rescanRuntimes: () => Promise<RuntimeInfo[]>
  saveCustomRuntime: (def: RuntimeDefinition) => Promise<void>
  deleteCustomRuntime: (id: string) => Promise<void>

  // Shared Brain
  refreshBrain: () => Promise<void>

  // MCP Hub actions
  refreshMcp: () => Promise<void>
  saveMcpConnection: (draft: McpConnectionDraft) => Promise<McpConnection>
  deleteMcpConnection: (id: string) => Promise<void>
  testMcpConnection: (id: string) => Promise<McpConnection>
  callMcpTool: (
    serverId: string,
    toolName: string,
    args: Record<string, unknown>
  ) => Promise<unknown>
  toggleMcpServer: (enabled: boolean, port?: number) => Promise<McpHubServerStatus>

  // PostPilot actions
  refreshPostPilot: () => Promise<void>
  savePostPilotProfile: (
    profile: Partial<PostPilotProfile> & { name: string }
  ) => Promise<PostPilotState>
  deletePostPilotProfile: (id: string) => Promise<PostPilotState>
  savePostPilotAccount: (
    account: Partial<PostPilotAccount> & {
      profileId: string
      platform: PostPilotAccount['platform']
      handle: string
    }
  ) => Promise<PostPilotState>
  deletePostPilotAccount: (id: string) => Promise<PostPilotState>
  schedulePostPilotPost: (input: PostPilotScheduleInput) => Promise<PostPilotPost>
  updatePostPilotPost: (
    id: string,
    patch: Partial<Pick<PostPilotPost, 'title' | 'caption' | 'publishAt'>>
  ) => Promise<PostPilotState>
  postPilotAction: (
    id: string,
    action: 'post-now' | 'cancel' | 'retry' | 'mark-published' | 'delete'
  ) => Promise<PostPilotState>
  updatePostPilotSettings: (patch: Partial<PostPilotSettings>) => Promise<PostPilotState>

  // Production Desk actions
  refreshProduction: () => Promise<void>
  saveProductionChannel: (channel: ProductionChannel) => Promise<ProductionState>
  deleteProductionChannel: (id: string) => Promise<ProductionState>
  submitProductionScript: (script: ProductionScript) => Promise<ProductionJob>
  productionJobAction: (
    id: string,
    action: 'run' | 'resume' | 'schedule' | 'delete'
  ) => Promise<ProductionState>
  scanProductionFolders: () => Promise<ProductionState>

  // Narration Studio actions
  refreshNarration: () => Promise<void>
  refreshNarrationVoices: () => Promise<NarrationState>
  generateNarration: (input: NarrationGenerateInput) => Promise<NarrationJob>
  deleteNarrationJob: (id: string) => Promise<NarrationState>
  saveNarrationPronunciations: (
    items: NarrationPronunciation[],
    expandRupees?: boolean
  ) => Promise<NarrationState>
  setNarrationOutputDir: (dir: string) => Promise<NarrationState>
}

const DEFAULT_SETTINGS: Settings = {
  defaultWorkspace: '',
  contextMessages: 20,
  timeoutMinutes: 30,
  theme: 'dark',
  flockIntensity: 0.75,
  sendOnEnter: true,
  onboarded: true
}

function upsertMessageList(list: Message[], msg: Message): Message[] {
  const idx = list.findIndex((m) => m.id === msg.id)
  if (idx === -1) return [...list, msg]
  const next = list.slice()
  next[idx] = msg
  return next
}

function upsertToolInList(tools: ToolCall[], tool: ToolCall): ToolCall[] {
  const idx = tools.findIndex((t) => t.id === tool.id)
  if (idx === -1) return [...tools, tool]
  const next = tools.slice()
  next[idx] = tool
  return next
}

export const useMurmurStore = create<MurmurStore>((set, get) => {
  const flushDeltas = (): void => {
    deltaRafId = null
    if (pendingDeltas.size === 0) return

    const batch = Array.from(pendingDeltas.entries())
    pendingDeltas.clear()

    set((state) => {
      const nextByConv = { ...state.messagesByConv }
      let changed = false

      for (const [messageId, delta] of batch) {
        const list = nextByConv[delta.conversationId]
        if (!list) continue
        const idx = list.findIndex((m) => m.id === messageId)
        if (idx === -1) continue

        const msg = list[idx]
        const updatedList = list.slice()
        updatedList[idx] = {
          ...msg,
          text: delta.text ? msg.text + delta.text : msg.text,
          thinking: delta.thinking ? (msg.thinking ?? '') + delta.thinking : msg.thinking
        }
        nextByConv[delta.conversationId] = updatedList
        changed = true
      }

      return changed ? { messagesByConv: nextByConv } : state
    })
  }

  const handleEvent = (event: MurmurEvent): void => {
    switch (event.type) {
      case 'conversation.upserted': {
        set((state) => {
          const idx = state.conversations.findIndex((c) => c.id === event.conversation.id)
          const next = state.conversations.slice()
          if (idx === -1) next.unshift(event.conversation)
          else next[idx] = event.conversation
          return { conversations: next }
        })
        break
      }

      case 'conversation.deleted': {
        set((state) => {
          const conversations = state.conversations.filter((c) => c.id !== event.conversationId)
          const nextByConv = { ...state.messagesByConv }
          delete nextByConv[event.conversationId]
          const activeConversationId =
            state.activeConversationId === event.conversationId
              ? (conversations[0]?.id ?? null)
              : state.activeConversationId
          return { conversations, messagesByConv: nextByConv, activeConversationId }
        })
        break
      }

      case 'message.upserted': {
        if (pendingDeltas.has(event.message.id)) {
          pendingDeltas.delete(event.message.id)
        }
        set((state) => {
          const convId = event.message.conversationId
          const prev = state.messagesByConv[convId] ?? []
          const nextList = upsertMessageList(prev, event.message)
          const autoSelectRun =
            event.message.role === 'agent' &&
            convId === state.activeConversationId &&
            (event.message.status === 'streaming' || event.message.status === 'queued')
              ? event.message.id
              : state.selectedRunMessageId
          return {
            messagesByConv: { ...state.messagesByConv, [convId]: nextList },
            selectedRunMessageId: autoSelectRun
          }
        })
        break
      }

      case 'message.delta': {
        const cur = pendingDeltas.get(event.messageId) ?? {
          conversationId: event.conversationId,
          text: '',
          thinking: ''
        }
        if (event.text) cur.text += event.text
        if (event.thinking) cur.thinking += event.thinking
        pendingDeltas.set(event.messageId, cur)
        if (deltaRafId === null) {
          deltaRafId = requestAnimationFrame(flushDeltas)
        }
        break
      }

      case 'message.tool': {
        set((state) => {
          const list = state.messagesByConv[event.conversationId]
          if (!list) return state
          const idx = list.findIndex((m) => m.id === event.messageId)
          if (idx === -1) return state
          const msg = list[idx]
          const nextList = list.slice()
          nextList[idx] = {
            ...msg,
            tools: upsertToolInList(msg.tools, event.tool)
          }
          return {
            messagesByConv: { ...state.messagesByConv, [event.conversationId]: nextList }
          }
        })
        break
      }

      case 'agent.presence': {
        set((state) => ({
          presence: { ...state.presence, [event.agentId]: event.presence }
        }))
        break
      }

      case 'settings.changed': {
        set({ settings: event.settings })
        break
      }

      case 'agents.changed': {
        set({ agents: event.agents })
        break
      }

      case 'runtimes.changed': {
        set({ runtimes: event.runtimes })
        break
      }

      case 'run.log': {
        set((state) => {
          const prev = state.logsByMessage[event.messageId] ?? []
          const next = prev.length > 1200 ? prev.slice(-1000) : prev
          return {
            logsByMessage: {
              ...state.logsByMessage,
              [event.messageId]: [...next, { line: event.line, stream: event.stream }]
            }
          }
        })
        break
      }

      case 'mcp.changed': {
        set({ mcpServer: event.server, mcpConnections: event.connections })
        break
      }

      case 'postpilot.changed': {
        set({ postPilot: event.state })
        break
      }

      case 'production.changed': {
        set({ production: event.state })
        break
      }

      case 'narration.changed': {
        set({ narration: event.state })
        break
      }

      case 'remote.changed': {
        set({ remoteStatus: event.status })
        break
      }
    }
  }

  return {
    initialized: false,
    loading: true,
    appInfo: null,
    settings: DEFAULT_SETTINGS,
    runtimes: [],
    agents: [],
    presence: {},
    conversations: [],
    messagesByConv: {},
    loadedConversations: {},
    logsByMessage: {},
    brainSummary: null,

    mcpServer: null,
    mcpConnections: [],
    postPilot: null,
    production: null,
    narration: null,
    remoteStatus: null,

    activeView: { kind: 'chat' },
    activeConversationId: null,
    selectedRunMessageId: null,
    railCollapsed: false,
    railWidth: 244,
    activityOpen: true,
    activityWidth: 300,
    searchQuery: '',
    commandPaletteOpen: false,
    agentStudio: { open: false },
    newGroupOpen: false,
    settingsOpen: false,
    settingsTab: 'general',
    remoteDialogOpen: false,

    async init() {
      if (get().initialized) return
      const api = await getApi()

      if (unsubscribeEvents) unsubscribeEvents()
      unsubscribeEvents = api.onEvent(handleEvent)

      const [
        appInfo,
        settings,
        runtimes,
        agents,
        presence,
        conversations,
        brainSummary,
        mcpState,
        postPilot,
        production,
        narration
      ] = await Promise.all([
        api.getAppInfo(),
        api.getSettings(),
        api.listRuntimes(),
        api.listAgents(),
        api.getPresence(),
        api.listConversations(),
        api.getBrainSummary().catch(() => null),
        api.mcpGetState().catch(() => null),
        api.ppGetState().catch(() => null),
        api.prodGetState().catch(() => null),
        api.narGetState().catch(() => null)
      ])

      const sorted = [...conversations].sort((a, b) => {
        if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1
        return b.updatedAt - a.updatedAt
      })

      const firstId = sorted[0]?.id ?? null

      set({
        initialized: true,
        loading: false,
        appInfo,
        settings,
        runtimes,
        agents,
        presence,
        conversations: sorted,
        brainSummary,
        mcpServer: mcpState?.server ?? null,
        mcpConnections: mcpState?.connections ?? [],
        postPilot,
        production,
        narration,
        activeConversationId: firstId
      })

      if (firstId) {
        await get().selectConversation(firstId)
      }
    },

    setActiveView: (view) => set({ activeView: view }),

    async selectConversation(id) {
      set({ activeView: { kind: 'chat' }, activeConversationId: id, selectedRunMessageId: null })
      if (!id) return
      const api = await getApi()
      if (!get().loadedConversations[id]) {
        const msgs = await api.listMessages(id)
        set((state) => ({
          messagesByConv: { ...state.messagesByConv, [id]: msgs },
          loadedConversations: { ...state.loadedConversations, [id]: true }
        }))
      }
      const conv = get().conversations.find((c) => c.id === id)
      if (conv?.unread) {
        api.markRead(id).catch(() => {})
      }
    },

    setSelectedRunMessageId: (id) => set({ selectedRunMessageId: id }),
    setRailCollapsed: (v) => set({ railCollapsed: v }),
    setRailWidth: (w) => set({ railWidth: Math.max(210, Math.min(360, w)) }),
    setActivityOpen: (v) => set({ activityOpen: v }),
    setActivityWidth: (w) => set({ activityWidth: Math.max(260, Math.min(480, w)) }),
    setSearchQuery: (q) => set({ searchQuery: q }),
    setCommandPaletteOpen: (v) => set({ commandPaletteOpen: v }),
    openAgentStudio: (agent) => set({ agentStudio: { open: true, agent } }),
    closeAgentStudio: () => set({ agentStudio: { open: false, agent: undefined } }),
    setNewGroupOpen: (v) => set({ newGroupOpen: v }),
    openSettings: (tab = 'general') => set({ settingsOpen: true, settingsTab: tab }),
    closeSettings: () => set({ settingsOpen: false }),

    async sendMessage(text, targetAgentIds) {
      const convId = get().activeConversationId
      if (!convId || !text.trim()) return
      const api = await getApi()
      await api.sendMessage({ conversationId: convId, text: text.trim(), targetAgentIds })
    },

    async handoffMessage(fromMessageId, toAgentId, note) {
      const convId = get().activeConversationId
      if (!convId) return
      const api = await getApi()
      await api.handoff({ conversationId: convId, fromMessageId, toAgentId, note })
    },

    async retryMessage(messageId) {
      const api = await getApi()
      await api.retry(messageId)
    },

    async cancelRun(messageId) {
      const api = await getApi()
      await api.cancelRun(messageId)
    },

    async loadRunLog(messageId) {
      const api = await getApi()
      const lines = await api.getRunLog(messageId)
      const parsed: LogEntry[] = lines.map((raw) => {
        if (raw.startsWith('[stderr] ')) return { stream: 'stderr', line: raw.slice(9) }
        if (raw.startsWith('[system] ')) return { stream: 'system', line: raw.slice(9) }
        if (raw.startsWith('[stdout] ')) return { stream: 'stdout', line: raw.slice(9) }
        return { stream: 'stdout', line: raw }
      })
      set((state) => ({
        logsByMessage: { ...state.logsByMessage, [messageId]: parsed }
      }))
    },

    async openOrCreateDirectChat(agentId) {
      const existing = get().conversations.find(
        (c) => c.kind === 'direct' && c.agentIds.length === 1 && c.agentIds[0] === agentId
      )
      if (existing) {
        await get().selectConversation(existing.id)
        return
      }
      const agent = get().agents.find((a) => a.id === agentId)
      if (!agent) return
      const api = await getApi()
      const conv = await api.createConversation({
        title: agent.name,
        kind: 'direct',
        agentIds: [agent.id],
        strategy: 'mention',
        workspace: agent.workspace || get().settings.defaultWorkspace || undefined
      })
      set((state) => ({
        conversations: state.conversations.some((c) => c.id === conv.id)
          ? state.conversations
          : [conv, ...state.conversations]
      }))
      await get().selectConversation(conv.id)
    },

    async createGroupChat(draft) {
      const api = await getApi()
      const conv = await api.createConversation(draft)
      set((state) => ({
        conversations: state.conversations.some((c) => c.id === conv.id)
          ? state.conversations
          : [conv, ...state.conversations]
      }))
      await get().selectConversation(conv.id)
      return conv
    },

    async updateConversation(id, patch) {
      const api = await getApi()
      const updated = await api.updateConversation(id, patch)
      set((state) => ({
        conversations: state.conversations.map((c) => (c.id === id ? updated : c))
      }))
    },

    async setConversationStrategy(id, strategy) {
      await get().updateConversation(id, { strategy })
    },

    async deleteConversation(id) {
      const api = await getApi()
      await api.deleteConversation(id)
    },

    async saveAgent(draft, existingId) {
      const api = await getApi()
      if (existingId) {
        const updated = await api.updateAgent(existingId, draft)
        set((state) => ({
          agents: state.agents.map((a) => (a.id === existingId ? updated : a))
        }))
        return updated
      }
      const created = await api.createAgent(draft)
      set((state) => ({
        agents: state.agents.some((a) => a.id === created.id)
          ? state.agents
          : [...state.agents, created]
      }))
      return created
    },

    async deleteAgent(id) {
      const api = await getApi()
      await api.deleteAgent(id)
    },

    async updateSettings(patch) {
      const api = await getApi()
      const updated = await api.updateSettings(patch)
      set({ settings: updated })
      if ('memoryDir' in patch) {
        get()
          .refreshBrain()
          .catch(() => {})
      }
    },

    async rescanRuntimes() {
      const api = await getApi()
      const runtimes = await api.rescanRuntimes()
      set({ runtimes })
      return runtimes
    },

    async saveCustomRuntime(def) {
      const api = await getApi()
      const runtimes = await api.saveCustomRuntime(def)
      set({ runtimes })
    },

    async deleteCustomRuntime(id) {
      const api = await getApi()
      const runtimes = await api.deleteCustomRuntime(id)
      set({ runtimes })
    },

    async refreshBrain() {
      const api = await getApi()
      const brainSummary = await api.getBrainSummary()
      set({ brainSummary })
    },

    // ── MCP Hub ──
    async refreshMcp() {
      const api = await getApi()
      const res = await api.mcpGetState()
      set({ mcpServer: res.server, mcpConnections: res.connections })
    },
    async saveMcpConnection(draft) {
      const api = await getApi()
      const saved = await api.mcpSaveConnection(draft)
      await get().refreshMcp()
      return saved
    },
    async deleteMcpConnection(id) {
      const api = await getApi()
      await api.mcpDeleteConnection(id)
      await get().refreshMcp()
    },
    async testMcpConnection(id) {
      const api = await getApi()
      const tested = await api.mcpTestConnection(id)
      await get().refreshMcp()
      return tested
    },
    async callMcpTool(serverId, toolName, args) {
      const api = await getApi()
      return api.mcpCallTool(serverId, toolName, args)
    },
    async toggleMcpServer(enabled, port) {
      const api = await getApi()
      const server = await api.mcpToggleServer(enabled, port)
      set({ mcpServer: server })
      return server
    },

    // ── PostPilot ──
    async refreshPostPilot() {
      const api = await getApi()
      const postPilot = await api.ppGetState()
      set({ postPilot })
    },
    async savePostPilotProfile(profile) {
      const api = await getApi()
      const postPilot = await api.ppSaveProfile(profile)
      set({ postPilot })
      return postPilot
    },
    async deletePostPilotProfile(id) {
      const api = await getApi()
      const postPilot = await api.ppDeleteProfile(id)
      set({ postPilot })
      return postPilot
    },
    async savePostPilotAccount(account) {
      const api = await getApi()
      const postPilot = await api.ppSaveAccount(account)
      set({ postPilot })
      return postPilot
    },
    async deletePostPilotAccount(id) {
      const api = await getApi()
      const postPilot = await api.ppDeleteAccount(id)
      set({ postPilot })
      return postPilot
    },
    async schedulePostPilotPost(input) {
      const api = await getApi()
      const post = await api.ppSchedulePost(input)
      await get().refreshPostPilot()
      return post
    },
    async updatePostPilotPost(id, patch) {
      const api = await getApi()
      const postPilot = await api.ppUpdatePost(id, patch)
      set({ postPilot })
      return postPilot
    },
    async postPilotAction(id, action) {
      const api = await getApi()
      const postPilot = await api.ppPostAction(id, action)
      set({ postPilot })
      return postPilot
    },
    async updatePostPilotSettings(patch) {
      const api = await getApi()
      const postPilot = await api.ppUpdateSettings(patch)
      set({ postPilot })
      return postPilot
    },

    // ── Production Desk ──
    async refreshProduction() {
      const api = await getApi()
      const production = await api.prodGetState()
      set({ production })
    },
    async saveProductionChannel(channel) {
      const api = await getApi()
      const production = await api.prodSaveChannel(channel)
      set({ production })
      return production
    },
    async deleteProductionChannel(id) {
      const api = await getApi()
      const production = await api.prodDeleteChannel(id)
      set({ production })
      return production
    },
    async submitProductionScript(script) {
      const api = await getApi()
      const job = await api.prodSubmitScript(script)
      await get().refreshProduction()
      return job
    },
    async productionJobAction(id, action) {
      const api = await getApi()
      const production = await api.prodJobAction(id, action)
      set({ production })
      return production
    },
    async scanProductionFolders() {
      const api = await getApi()
      const production = await api.prodScanFolders()
      set({ production })
      return production
    },

    // ── Narration Studio ──
    async refreshNarration() {
      const api = await getApi()
      const narration = await api.narGetState()
      set({ narration })
    },
    async refreshNarrationVoices() {
      const api = await getApi()
      const narration = await api.narRefreshVoices()
      set({ narration })
      return narration
    },
    async generateNarration(input) {
      const api = await getApi()
      const job = await api.narGenerate(input)
      await get().refreshNarration()
      return job
    },
    async deleteNarrationJob(id) {
      const api = await getApi()
      const narration = await api.narDeleteJob(id)
      set({ narration })
      return narration
    },
    async saveNarrationPronunciations(items, expandRupees) {
      const api = await getApi()
      const narration = await api.narSavePronunciations(items, expandRupees)
      set({ narration })
      return narration
    },
    async setNarrationOutputDir(dir) {
      const api = await getApi()
      const narration = await api.narSetOutputDir(dir)
      set({ narration })
      return narration
    },

    // ── Mobile Remote Control ──
    setRemoteDialogOpen(v) {
      set({ remoteDialogOpen: v })
      if (v) {
        void get().refreshRemoteStatus()
      }
    },
    async refreshRemoteStatus() {
      const api = await getApi()
      const remoteStatus = await api.remoteGetStatus()
      set({ remoteStatus })
      return remoteStatus
    },
    async startRemote() {
      const api = await getApi()
      const remoteStatus = await api.remoteStart()
      set({ remoteStatus })
      return remoteStatus
    },
    async stopRemote() {
      const api = await getApi()
      const remoteStatus = await api.remoteStop()
      set({ remoteStatus })
      return remoteStatus
    },
    async approveRemote(requestId) {
      const api = await getApi()
      const remoteStatus = await api.remoteApprove(requestId)
      set({ remoteStatus })
      return remoteStatus
    },
    async denyRemote(requestId) {
      const api = await getApi()
      const remoteStatus = await api.remoteDeny(requestId)
      set({ remoteStatus })
      return remoteStatus
    },
    async disconnectRemote(deviceId) {
      const api = await getApi()
      const remoteStatus = await api.remoteDisconnect(deviceId)
      set({ remoteStatus })
      return remoteStatus
    },
    async rotateRemoteQr() {
      const api = await getApi()
      const remoteStatus = await api.remoteRotateQr()
      set({ remoteStatus })
      return remoteStatus
    }
  }
})
