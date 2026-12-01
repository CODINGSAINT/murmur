/**
 * murmur — IPC contract. The preload script exposes `window.murmur` implementing MurmurApi.
 * Main process registers `ipcMain.handle(channel, ...)` for each method using the channel
 * name `murmur:<method>` (e.g. `murmur:listAgents`). Events are pushed on channel `murmur:event`.
 */
import type {
  Agent,
  AgentDraft,
  AgentPresence,
  BrainSummary,
  Conversation,
  ConversationDraft,
  McpConnection,
  McpConnectionDraft,
  McpHubServerStatus,
  Message,
  MascotReply,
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
  Settings
} from './types'

export interface SendMessageInput {
  conversationId: string
  text: string
  /** Explicit target agents (overrides @mentions / strategy). */
  targetAgentIds?: string[]
}

export interface HandoffInput {
  conversationId: string
  /** The agent message being handed off (its context + unfinished work). */
  fromMessageId: string
  toAgentId: string
  note?: string
}

export interface AppInfo {
  version: string
  platform: 'win32' | 'darwin' | 'linux' | string
  userDataDir: string
  homeDir: string
}

export interface MurmurApi {
  // app
  getAppInfo(): Promise<AppInfo>
  openExternal(url: string): Promise<void>
  revealPath(path: string): Promise<void>
  pickDirectory(defaultPath?: string): Promise<string | null>
  pickFile(filters?: { name: string; extensions: string[] }[]): Promise<string | null>
  /** Window controls for the frameless title bar. */
  windowControl(action: 'minimize' | 'maximize' | 'close'): Promise<void>

  // runtimes
  listRuntimes(): Promise<RuntimeInfo[]>
  rescanRuntimes(): Promise<RuntimeInfo[]>
  saveCustomRuntime(def: RuntimeDefinition): Promise<RuntimeInfo[]>
  deleteCustomRuntime(id: string): Promise<RuntimeInfo[]>

  // agents
  listAgents(): Promise<Agent[]>
  createAgent(draft: AgentDraft): Promise<Agent>
  updateAgent(id: string, patch: Partial<AgentDraft>): Promise<Agent>
  deleteAgent(id: string): Promise<void>
  getPresence(): Promise<Record<string, AgentPresence>>

  // conversations
  listConversations(): Promise<Conversation[]>
  createConversation(draft: ConversationDraft): Promise<Conversation>
  updateConversation(id: string, patch: Partial<Conversation>): Promise<Conversation>
  deleteConversation(id: string): Promise<void>
  listMessages(conversationId: string): Promise<Message[]>
  markRead(conversationId: string): Promise<void>

  // runs
  sendMessage(input: SendMessageInput): Promise<{ userMessage: Message; agentMessages: Message[] }>
  handoff(input: HandoffInput): Promise<Message>
  cancelRun(messageId: string): Promise<void>
  retry(messageId: string): Promise<Message>
  getRunLog(messageId: string): Promise<string[]>

  // settings
  getSettings(): Promise<Settings>
  customizeMascot(request: string): Promise<MascotReply>
  transcribeVoice(wav: Uint8Array): Promise<{ text: string; language: string }>
  speakReply(messageId: string): Promise<{ audio: string; voiceName: string }>
  updateSettings(patch: Partial<Settings>): Promise<Settings>

  // unified MCP hub
  mcpGetState(): Promise<{ server: McpHubServerStatus; connections: McpConnection[] }>
  mcpSaveConnection(draft: McpConnectionDraft): Promise<McpConnection>
  mcpDeleteConnection(id: string): Promise<void>
  mcpTestConnection(id: string): Promise<McpConnection>
  mcpCallTool(serverId: string, toolName: string, args: Record<string, unknown>): Promise<unknown>
  mcpToggleServer(enabled: boolean, port?: number): Promise<McpHubServerStatus>

  // built-in PostPilot
  ppGetState(): Promise<PostPilotState>
  ppSaveProfile(profile: Partial<PostPilotProfile> & { name: string }): Promise<PostPilotState>
  ppDeleteProfile(id: string): Promise<PostPilotState>
  ppSaveAccount(
    account: Partial<PostPilotAccount> & {
      profileId: string
      platform: PostPilotAccount['platform']
      handle: string
    }
  ): Promise<PostPilotState>
  ppDeleteAccount(id: string): Promise<PostPilotState>
  ppSchedulePost(input: PostPilotScheduleInput): Promise<PostPilotPost>
  ppUpdatePost(
    id: string,
    patch: Partial<Pick<PostPilotPost, 'title' | 'caption' | 'publishAt'>>
  ): Promise<PostPilotState>
  ppPostAction(
    id: string,
    action: 'post-now' | 'cancel' | 'retry' | 'mark-published' | 'delete'
  ): Promise<PostPilotState>
  ppUpdateSettings(patch: Partial<PostPilotSettings>): Promise<PostPilotState>

  // built-in Production Desk
  prodGetState(): Promise<ProductionState>
  prodSaveChannel(channel: ProductionChannel): Promise<ProductionState>
  prodDeleteChannel(id: string): Promise<ProductionState>
  prodSubmitScript(script: ProductionScript): Promise<ProductionJob>
  prodJobAction(
    id: string,
    action: 'run' | 'resume' | 'schedule' | 'delete'
  ): Promise<ProductionState>
  prodScanFolders(): Promise<ProductionState>

  // built-in Narration Studio
  narGetState(): Promise<NarrationState>
  narRefreshVoices(): Promise<NarrationState>
  narConnectLocalStudio(directory: string): Promise<NarrationState>
  narGenerate(input: NarrationGenerateInput): Promise<NarrationJob>
  narDeleteJob(id: string): Promise<NarrationState>
  narSavePronunciations(
    items: NarrationPronunciation[],
    expandRupees?: boolean
  ): Promise<NarrationState>
  narSetOutputDir(dir: string): Promise<NarrationState>

  // shared brain vault
  getBrainSummary(): Promise<BrainSummary>
  readBrainNote(relativePath: string): Promise<{ relativePath: string; content: string }>

  // git worktree isolation (Council parallel edits)
  worktreeDiff(worktreePath: string): Promise<{ files: string[]; diff: string }>
  worktreeMerge(
    conversationId: string,
    messageId: string
  ): Promise<{ ok: boolean; message: string }>
  worktreeDiscard(conversationId: string, messageId: string): Promise<void>

  // mobile remote control (direct LAN + QR approval)
  remoteGetStatus(): Promise<RemoteControlStatus>
  remoteStart(): Promise<RemoteControlStatus>
  remoteStop(): Promise<RemoteControlStatus>
  remoteApprove(requestId: string): Promise<RemoteControlStatus>
  remoteDeny(requestId: string): Promise<RemoteControlStatus>
  remoteDisconnect(deviceId: string): Promise<RemoteControlStatus>
  remoteRotateQr(): Promise<RemoteControlStatus>

  // events
  onEvent(listener: (event: MurmurEvent) => void): () => void
}

export const API_METHODS = [
  'getAppInfo',
  'openExternal',
  'revealPath',
  'pickDirectory',
  'pickFile',
  'windowControl',
  'listRuntimes',
  'rescanRuntimes',
  'saveCustomRuntime',
  'deleteCustomRuntime',
  'listAgents',
  'createAgent',
  'updateAgent',
  'deleteAgent',
  'getPresence',
  'listConversations',
  'createConversation',
  'updateConversation',
  'deleteConversation',
  'listMessages',
  'markRead',
  'sendMessage',
  'handoff',
  'cancelRun',
  'retry',
  'getRunLog',
  'getSettings',
  'customizeMascot',
  'transcribeVoice',
  'speakReply',
  'updateSettings',
  'mcpGetState',
  'mcpSaveConnection',
  'mcpDeleteConnection',
  'mcpTestConnection',
  'mcpCallTool',
  'mcpToggleServer',
  'ppGetState',
  'ppSaveProfile',
  'ppDeleteProfile',
  'ppSaveAccount',
  'ppDeleteAccount',
  'ppSchedulePost',
  'ppUpdatePost',
  'ppPostAction',
  'ppUpdateSettings',
  'prodGetState',
  'prodSaveChannel',
  'prodDeleteChannel',
  'prodSubmitScript',
  'prodJobAction',
  'prodScanFolders',
  'narGetState',
  'narRefreshVoices',
  'narConnectLocalStudio',
  'narGenerate',
  'narDeleteJob',
  'narSavePronunciations',
  'narSetOutputDir',
  'getBrainSummary',
  'readBrainNote',
  'worktreeDiff',
  'worktreeMerge',
  'worktreeDiscard',
  'remoteGetStatus',
  'remoteStart',
  'remoteStop',
  'remoteApprove',
  'remoteDeny',
  'remoteDisconnect',
  'remoteRotateQr'
] as const satisfies readonly Exclude<keyof MurmurApi, 'onEvent'>[]

export const EVENT_CHANNEL = 'murmur:event'
export const channelFor = (method: string): string => `murmur:${method}`
