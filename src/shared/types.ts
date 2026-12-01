/**
 * murmur — shared domain model.
 * This file is the single contract between the main process (engine) and the renderer (UI).
 * Keep it dependency-free so both sides can import it.
 */

// ───────────────────────────── Runtimes (CLI adapters) ─────────────────────────────

/** How murmur turns a CLI's stdout into chat events. */
export type ParserKind = 'claude-stream' | 'codex-json' | 'agy-stream' | 'opencode-json' | 'text'

/** How the assembled prompt is delivered to the CLI. */
export type PromptMode = 'stdin' | 'arg' | 'file'

/**
 * A runtime is a locally-installed agent CLI (Claude Code, Codex, Antigravity, Gemini, OpenCode…).
 * Built-ins live in `src/main/runtimes/builtin.ts`; users can add their own in
 * `<userData>/runtimes.yaml` without rebuilding.
 *
 * Arg templates support placeholders: {prompt} {promptFile} {model} {permission} {cwd} {sessionId}
 * An arg group is only emitted when every placeholder inside it has a non-empty value.
 */
export interface RuntimeDefinition {
  id: string // 'claude'
  name: string // 'Claude Code'
  vendor?: string // 'Anthropic'
  color: string // brand accent hex, e.g. '#D97757'
  /** Executable base names searched on PATH (+ .exe/.cmd on Windows). */
  executables: string[]
  /** Extra absolute candidate paths (may contain ~ and %ENV% / $ENV). */
  candidates?: string[]
  /** Base args, always emitted (after the executable). */
  args: string[]
  /** Optional conditional groups, appended in order. */
  modelArgs?: string[] // e.g. ['--model', '{model}']
  permissionArgs?: string[] // e.g. ['--permission-mode', '{permission}']
  resumeArgs?: string[] // e.g. ['--resume', '{sessionId}']
  extraDirArgs?: string[] // e.g. ['--add-dir', '{dir}'] repeated per extra dir
  promptMode: PromptMode
  /** For promptMode 'arg' | 'file': the args that carry the prompt, e.g. ['-p', '{prompt}']. */
  promptArgs?: string[]
  parser: ParserKind
  permissionModes?: { value: string; label: string; description?: string }[]
  defaultPermission?: string
  suggestedModels?: string[]
  /** Command a user runs to log in, shown when auth errors are detected. */
  loginHint?: string
  installHint?: string // e.g. 'npm i -g @anthropic-ai/claude-code'
  docsUrl?: string
  builtin?: boolean
}

export interface RuntimeStatus {
  id: string
  detected: boolean
  executablePath?: string
  version?: string
  error?: string
}

export type RuntimeInfo = RuntimeDefinition & { status: RuntimeStatus }

// ───────────────────────────── Agents (contacts in the crew) ─────────────────────────────

export interface Agent {
  id: string
  name: string // 'Ada'
  handle: string // 'ada' → @ada in group chats (unique, lowercase, [a-z0-9-_])
  avatar: string // emoji or 1-2 letters
  color: string // UI accent hex
  runtimeId: string // 'claude'
  model?: string
  permission?: string
  /** Default working directory for this agent. Conversations can override. */
  workspace?: string
  /** Persona / role instructions prepended to every turn. */
  instructions?: string
  /** Short tagline shown in the crew list. */
  tagline?: string
  createdAt: number
  updatedAt: number
}

export type AgentDraft = Omit<Agent, 'id' | 'createdAt' | 'updatedAt'>

export type AgentPresence = 'idle' | 'thinking' | 'working' | 'error'

// ───────────────────────────── Conversations ─────────────────────────────

/**
 * direct  — 1:1 chat with one agent.
 * group   — several agents in one room:
 *   'mention'  — only @mentioned agents reply (default agent = first if none mentioned)
 *   'council'  — every agent answers the same message in parallel (compare answers)
 *   'relay'    — agents answer one after another, each seeing the previous replies
 */
export type ConversationKind = 'direct' | 'group'
export type GroupStrategy = 'mention' | 'council' | 'relay'

export interface Conversation {
  id: string
  title: string
  kind: ConversationKind
  agentIds: string[]
  strategy: GroupStrategy
  /** Overrides each agent's workspace for this conversation. */
  workspace?: string
  /** In Council mode, isolate each parallel agent in its own git worktree (default true). */
  worktreeIsolation?: boolean
  pinned?: boolean
  createdAt: number
  updatedAt: number
  lastMessagePreview?: string
  unread?: number
}

export type ConversationDraft = Pick<Conversation, 'title' | 'kind' | 'agentIds' | 'strategy'> & {
  workspace?: string
}

// ───────────────────────────── Messages ─────────────────────────────

export type MessageRole = 'user' | 'agent' | 'system'
export type MessageStatus = 'queued' | 'streaming' | 'done' | 'error' | 'cancelled'

export type ToolKind = 'shell' | 'read' | 'edit' | 'write' | 'search' | 'web' | 'task' | 'other'

export interface ToolCall {
  id: string
  name: string // raw tool name from the CLI, e.g. 'Bash', 'run_command'
  kind: ToolKind // normalized for icons
  title: string // human summary, e.g. 'Get-ChildItem' or 'src/App.tsx'
  input?: string // pretty JSON / command (truncated)
  output?: string // truncated output
  status: 'running' | 'done' | 'error'
  startedAt: number
  finishedAt?: number
}

export interface Usage {
  inputTokens?: number
  outputTokens?: number
  cachedTokens?: number
  costUsd?: number
}

export interface Message {
  id: string
  conversationId: string
  role: MessageRole
  agentId?: string // for role 'agent'
  text: string // markdown
  /** Optional reasoning / thinking text if the CLI exposes it. */
  thinking?: string
  tools: ToolCall[]
  status: MessageStatus
  error?: {
    kind: 'auth' | 'rate-limit' | 'not-found' | 'crash' | 'timeout' | 'other'
    message: string
    hint?: string
  }
  createdAt: number
  startedAt?: number
  finishedAt?: number
  usage?: Usage
  /** Agents mentioned in a user message. */
  mentions?: string[]
  /** Set when this message is a handoff continuation from another agent's message. */
  handoffFrom?: { agentId: string; messageId: string }
  /** Isolated git worktree created for this agent run (Council parallel edits). */
  worktree?: {
    path: string
    repoPath: string
    branch: string
    baseBranch: string
    changedFiles?: number
    merged?: boolean
    cleaned?: boolean
  }
  /** CLI command actually executed (display only, prompt redacted). */
  command?: string
}

// ───────────────────────────── Settings ─────────────────────────────

export type ThemeMode = 'dark' | 'light' | 'system'

export type MascotKind = 'muri' | 'pip' | 'fold' | 'custom'

export interface MascotReply {
  handled: boolean
  message?: string
  settings?: Settings
}

export interface Settings {
  defaultWorkspace: string
  /** Optional shared-memory folder (markdown notes) every agent can read via --add-dir. */
  memoryDir?: string
  /** How many recent messages from the conversation are replayed into a fresh CLI session. */
  contextMessages: number
  timeoutMinutes: number
  theme: ThemeMode
  /** Visual intensity of the murmuration background (0 = off). */
  flockIntensity: number
  sendOnEnter: boolean
  onboarded: boolean
  /** The app companion. Older settings default to Muri without changing crew identities. */
  mascot?: MascotKind
  /** Validated local GIF, embedded so moving the original file does not break it. */
  mascotGif?: string
  chatVoiceId?: string
  chatVoiceSource?: 'system' | 'studio'
  chatSystemVoice?: string
  chatVoiceEngine?: NarrationEngine
  voiceStudioDir?: string
  chatVoiceLanguage?: 'en' | 'hi'
  chatReadReplies?: boolean
}

// ───────────────────────────── Unified MCP Hub ─────────────────────────────

export type McpTransport = 'http' | 'stdio'
export type McpConnectionStatus = 'disconnected' | 'connected' | 'error'

export interface McpToolInfo {
  name: string
  description?: string
}

export interface McpConnection {
  id: string
  name: string
  preset?: 'aiawaaz' | 'canva' | 'custom'
  description?: string
  icon: string
  color: string
  transport: McpTransport
  url?: string // for http transport
  headers?: Record<string, string> // e.g. Authorization: Bearer ...
  command?: string // for stdio transport
  args?: string[]
  env?: Record<string, string>
  enabled: boolean
  status: McpConnectionStatus
  lastError?: string
  tools: McpToolInfo[]
  updatedAt: number
}

export type McpConnectionDraft = Omit<
  McpConnection,
  'id' | 'status' | 'tools' | 'updatedAt' | 'lastError'
> & {
  id?: string
}

export interface McpHubServerStatus {
  running: boolean
  port: number
  endpoint: string // e.g. http://127.0.0.1:8787/mcp
  apiKey?: string
  exposedTools: McpToolInfo[]
}

// ───────────────────────────── Built-in PostPilot (Social Scheduler) ─────────────────────────────

export type SocialPlatform = 'youtube' | 'instagram' | 'x' | 'linkedin' | 'whatsapp'
export type PostTargetStatus = 'scheduled' | 'posting' | 'published' | 'failed' | 'cancelled'

export interface PostPilotProfile {
  id: string
  name: string
  color: string
  createdAt: number
}

export interface PostPilotAccount {
  id: string
  profileId: string
  platform: SocialPlatform
  handle: string
  displayName: string
  connected: boolean
  credentials?: Record<string, string> // masked when sent to renderer
  lastCheckedAt?: number
  error?: string
}

export interface PostPilotTarget {
  accountId: string
  platform: SocialPlatform
  status: PostTargetStatus
  remoteId?: string
  remoteUrl?: string
  error?: string
  publishedAt?: number
  options?: {
    visibility?: 'public' | 'unlisted' | 'private'
    recipient?: string // WhatsApp phone number
    isShort?: boolean
  }
}

export interface PostPilotPost {
  id: string
  profileId: string
  title: string
  caption: string
  videoPath?: string
  videoHash?: string
  thumbnailPath?: string
  srtPath?: string
  publishAt: number // epoch ms
  targets: PostPilotTarget[]
  createdAt: number
  updatedAt: number
}

export interface PostPilotScheduleInput {
  profileId: string
  title: string
  caption: string
  videoPath?: string
  thumbnailPath?: string
  srtPath?: string
  publishAt: number
  targets: {
    accountId: string
    platform: SocialPlatform
    options?: PostPilotTarget['options']
  }[]
}

export interface PostPilotSettings {
  timezone: string
  dailySlots: string[] // e.g. ['09:00', '19:00']
}

export interface PostPilotState {
  profiles: PostPilotProfile[]
  accounts: PostPilotAccount[]
  posts: PostPilotPost[]
  settings: PostPilotSettings
  publishedHashes: number
}

// ───────────────────────────── Built-in Production Desk (Video Pipeline) ─────────────────────────────

export type ProductionPreset = 'broadcast-16x9' | 'manga-9x16'
export type ProductionStepName = 'script' | 'voice' | 'visuals' | 'render' | 'schedule'
export type ProductionJobStatus = 'queued' | 'running' | 'completed' | 'failed' | 'held'

export interface ProductionScene {
  id: string
  say: string
  headline: string
  visual: string
  caption?: string
  label?: string
  source?: string
  culprit?: string
  characterOnScreen?: boolean
}

export interface ProductionScript {
  id: string
  channelId: string
  title: string
  preset: ProductionPreset
  character: {
    name: string
    description: string
    voice: string
    canvaReference?: string
  }
  scenes: ProductionScene[]
  publishAt?: string
  visibility?: 'public' | 'unlisted' | 'private'
  hold?: boolean
}

export interface ProductionChannel {
  id: string
  name: string
  preset: ProductionPreset
  scriptDir?: string
  autoSchedule: boolean
  defaultVoice: string
  postPilotAccountId?: string
}

export interface ProductionJob {
  id: string
  scriptId: string
  channelId: string
  title: string
  preset: ProductionPreset
  status: ProductionJobStatus
  currentStep?: ProductionStepName
  steps: Record<ProductionStepName, 'pending' | 'running' | 'done' | 'error' | 'skipped'>
  outputMp4Path?: string
  outputSrtPath?: string
  postPilotPostId?: string
  error?: string
  logs: string[]
  createdAt: number
  updatedAt: number
}

export interface ProductionState {
  channels: ProductionChannel[]
  jobs: ProductionJob[]
  ffmpegAvailable: boolean
  ffprobeAvailable: boolean
}

// ───────────────────────────── Built-in Narration Studio (Voice Studio) ─────────────────────────────

export type NarrationFormat = 'reels' | 'longform' | 'podcast'
export type NarrationEngine = 'aiawaaz' | 'local-gpu'

export interface NarrationVoice {
  id: string
  name: string
  engine: NarrationEngine
  language?: string
  description?: string
  samplePath?: string
}

export interface NarrationPronunciation {
  term: string
  spoken: string
  language: 'en' | 'hi'
  kind: 'name' | 'technical'
}

export interface NarrationJob {
  id: string
  title: string
  script: string
  format: NarrationFormat
  engine: NarrationEngine
  voiceId: string
  voiceName: string
  expression: number // 0.1 - 1.0
  pauseMs: number
  status: 'queued' | 'generating' | 'done' | 'error'
  outputPath?: string
  durationSec?: number
  error?: string
  createdAt: number
}

export interface NarrationGenerateInput {
  speechLanguage?: 'en' | 'hi'
  /** Chat dictation keeps technical identifiers intact rather than applying narration dictionaries. */
  preserveTechnicalTerms?: boolean
  title: string
  script: string
  format: NarrationFormat
  engine: NarrationEngine
  voiceId: string
  expression: number
  pauseMs: number
  expandRupees?: boolean
  outputDir?: string
}

export interface NarrationState {
  voices: NarrationVoice[]
  jobs: NarrationJob[]
  pronunciations: NarrationPronunciation[]
  outputDir: string
  expandRupees: boolean
  localEngineAvailable: boolean
  aiawaazConnected: boolean
}

// ───────────────────────────── Shared Brain Vault ─────────────────────────────

export interface BrainNoteSummary {
  relativePath: string
  title: string
  category: 'core' | 'journal' | 'handoff' | 'note'
  updatedAt: number
  sizeBytes: number
}

export interface BrainSummary {
  configured: boolean
  accessible: boolean
  rootDir?: string
  hasAgentsMd: boolean
  hasPolicyMd: boolean
  hasJournalTool: boolean
  noteCount: number
  recentNotes: BrainNoteSummary[]
}

// ───────────────────────────── Mobile Remote Control (Direct LAN + QR Pairing) ─────────────────────────────

export interface RemotePendingRequest {
  id: string
  deviceName: string
  userAgent: string
  ip: string
  code: string
  requestedAt: number
}

export interface RemoteConnectedDevice {
  id: string
  deviceName: string
  ip: string
  connectedAt: number
  lastSeenAt: number
}

export interface RemoteControlStatus {
  running: boolean
  protocol: 'https' | 'http'
  host: string
  port: number
  url: string
  qrDataUrl: string
  pairingCode: string
  pendingRequests: RemotePendingRequest[]
  devices: RemoteConnectedDevice[]
  error?: string
}

// ───────────────────────────── Live events (main → renderer) ─────────────────────────────

export type MurmurEvent =
  | { type: 'settings.changed'; settings: Settings }
  | { type: 'conversation.upserted'; conversation: Conversation }
  | { type: 'conversation.deleted'; conversationId: string }
  | { type: 'message.upserted'; message: Message } // full snapshot (create / status change)
  | {
      type: 'message.delta'
      conversationId: string
      messageId: string
      text?: string
      thinking?: string
    }
  | { type: 'message.tool'; conversationId: string; messageId: string; tool: ToolCall } // upsert by tool.id
  | { type: 'agent.presence'; agentId: string; presence: AgentPresence; conversationId?: string }
  | { type: 'agents.changed'; agents: Agent[] }
  | { type: 'runtimes.changed'; runtimes: RuntimeInfo[] }
  | { type: 'run.log'; messageId: string; line: string; stream: 'stdout' | 'stderr' | 'system' }
  | { type: 'mcp.changed'; server: McpHubServerStatus; connections: McpConnection[] }
  | { type: 'postpilot.changed'; state: PostPilotState }
  | { type: 'production.changed'; state: ProductionState }
  | { type: 'narration.changed'; state: NarrationState }
  | { type: 'remote.changed'; status: RemoteControlStatus }
