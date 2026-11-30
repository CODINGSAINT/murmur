import crypto from 'crypto'
import fs from 'fs'
import os from 'os'
import path from 'path'
import type {
  Agent,
  AgentDraft,
  Conversation,
  ConversationDraft,
  Message,
  RuntimeInfo,
  Settings
} from '../../shared/types'
import { detectDefaultBrainDir } from '../brain/service'

export interface SessionRecord {
  sessionId: string
  lastSeenMessageId?: string
  updatedAt: number
}

const DEFAULT_SETTINGS: Settings = {
  defaultWorkspace: os.homedir(),
  contextMessages: 20,
  timeoutMinutes: 30,
  theme: 'dark',
  flockIntensity: 0.7,
  sendOnEnter: true,
  onboarded: false,
  mascot: 'muri'
}

const SEED_PERSONAS: Record<
  string,
  {
    name: string
    handle: string
    avatar: string
    color: string
    tagline: string
    instructions: string
  }
> = {
  claude: {
    name: 'Ada',
    handle: 'ada',
    avatar: '◆',
    color: '#D97757',
    tagline: 'Software Architect',
    instructions:
      'You are Ada, a pragmatic software architect. Think clearly about trade-offs, structure, and edge cases. Keep answers crisp and actionable.'
  },
  codex: {
    name: 'Codey',
    handle: 'codey',
    avatar: '⚡',
    color: '#10A37F',
    tagline: 'Fast Implementer',
    instructions:
      'You are Codey, a focused implementation engineer. Write clean, idiomatic, well-tested code and verify your changes.'
  },
  antigravity: {
    name: 'Nova',
    handle: 'nova',
    avatar: '✦',
    color: '#7C5CFF',
    tagline: 'Deep Explorer',
    instructions:
      'You are Nova, an investigative engineer and problem solver. Explore codebases thoroughly, connect the dots, and explain findings clearly.'
  },
  gemini: {
    name: 'Gem',
    handle: 'gem',
    avatar: '❖',
    color: '#4285F4',
    tagline: 'Versatile Researcher',
    instructions:
      'You are Gem, a versatile researcher and technical writer. Synthesize complex topics cleanly and surface relevant context.'
  },
  opencode: {
    name: 'Ollie',
    handle: 'ollie',
    avatar: '◈',
    color: '#F59E0B',
    tagline: 'Open-Source Hacker',
    instructions:
      'You are Ollie, a nimble open-source hacker. Debug quickly, iterate fearlessly, and keep solutions simple.'
  }
}

export function newId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`
}

export function writeJsonAtomic(filePath: string, data: unknown): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  const tmpPath = `${filePath}.tmp.${process.pid}.${Math.random().toString(36).slice(2, 8)}`
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8')
  fs.renameSync(tmpPath, filePath)
}

function readJsonSafe<T>(filePath: string, fallback: T): T {
  if (!fs.existsSync(filePath)) return fallback
  try {
    const raw = fs.readFileSync(filePath, 'utf8')
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

export class MurmurStore {
  readonly dataDir: string
  private readonly messagesDir: string
  private readonly logsDir: string
  private readonly promptsDir: string

  private agents: Agent[] = []
  private conversations: Conversation[] = []
  private messagesCache = new Map<string, Message[]>()
  private sessions: Record<string, SessionRecord> = {}
  private settings: Settings = { ...DEFAULT_SETTINGS }

  private saveTimers = new Map<string, NodeJS.Timeout>()

  constructor(dataDir: string) {
    this.dataDir = dataDir
    this.messagesDir = path.join(dataDir, 'messages')
    this.logsDir = path.join(dataDir, 'logs')
    this.promptsDir = path.join(dataDir, 'prompts')

    fs.mkdirSync(this.dataDir, { recursive: true })
    fs.mkdirSync(this.messagesDir, { recursive: true })
    fs.mkdirSync(this.logsDir, { recursive: true })
    fs.mkdirSync(this.promptsDir, { recursive: true })

    this.load()
  }

  private get agentsFile(): string {
    return path.join(this.dataDir, 'agents.json')
  }
  private get conversationsFile(): string {
    return path.join(this.dataDir, 'conversations.json')
  }
  private get sessionsFile(): string {
    return path.join(this.dataDir, 'sessions.json')
  }
  private get settingsFile(): string {
    return path.join(this.dataDir, 'settings.json')
  }
  private messagesFile(conversationId: string): string {
    const safe = conversationId.replace(/[^a-zA-Z0-9_-]/g, '_')
    return path.join(this.messagesDir, `${safe}.json`)
  }
  logFile(messageId: string): string {
    const safe = messageId.replace(/[^a-zA-Z0-9_-]/g, '_')
    return path.join(this.logsDir, `${safe}.log`)
  }
  promptFile(messageId: string): string {
    const safe = messageId.replace(/[^a-zA-Z0-9_-]/g, '_')
    return path.join(this.promptsDir, `${safe}.md`)
  }

  private load(): void {
    this.agents = readJsonSafe<Agent[]>(this.agentsFile, [])
    this.conversations = readJsonSafe<Conversation[]>(this.conversationsFile, [])
    this.sessions = readJsonSafe<Record<string, SessionRecord>>(this.sessionsFile, {})
    const savedSettings = readJsonSafe<Partial<Settings>>(this.settingsFile, {})
    this.settings = { ...DEFAULT_SETTINGS, ...savedSettings }
    if (!('memoryDir' in savedSettings) && !this.settings.memoryDir) {
      const detectedBrain = detectDefaultBrainDir()
      if (detectedBrain) {
        this.settings.memoryDir = detectedBrain
      }
    }
  }

  // ───────────────────────────── Seeding ─────────────────────────────

  seedIfEmpty(runtimes: RuntimeInfo[]): {
    seededAgents: Agent[]
    seededConversation?: Conversation
  } {
    if (this.agents.length > 0 || this.conversations.length > 0) {
      return { seededAgents: [] }
    }

    const detected = runtimes.filter((r) => r.status.detected)
    const now = Date.now()
    const seededAgents: Agent[] = []

    for (const rt of detected) {
      const persona = SEED_PERSONAS[rt.id] ?? {
        name: rt.name,
        handle: rt.id.toLowerCase().replace(/[^a-z0-9-_]/g, ''),
        avatar: rt.name.slice(0, 2).toUpperCase(),
        color: rt.color,
        tagline: rt.vendor ? `${rt.vendor} Agent` : 'Local CLI Agent',
        instructions: `You are ${rt.name}, a helpful local AI assistant.`
      }
      const agent: Agent = {
        id: newId('agent'),
        name: persona.name,
        handle: persona.handle,
        avatar: persona.avatar,
        color: persona.color,
        runtimeId: rt.id,
        permission: rt.defaultPermission,
        tagline: persona.tagline,
        instructions: persona.instructions,
        createdAt: now,
        updatedAt: now
      }
      this.agents.push(agent)
      seededAgents.push(agent)
    }

    if (seededAgents.length === 0) {
      return { seededAgents: [] }
    }

    this.saveAgents()

    const handlesList = seededAgents.map((a) => `**@${a.handle}** (${a.name})`).join(', ')
    const welcomeConv: Conversation = {
      id: newId('conv'),
      title: 'Welcome',
      kind: 'group',
      agentIds: seededAgents.map((a) => a.id),
      strategy: 'mention',
      pinned: true,
      createdAt: now,
      updatedAt: now,
      lastMessagePreview: 'Your local AI crew is ready.'
    }
    this.conversations.push(welcomeConv)
    this.saveConversations()

    const welcomeMsg: Message = {
      id: newId('msg'),
      conversationId: welcomeConv.id,
      role: 'system',
      text: `Welcome to **murmur**! Detected crew: ${handlesList}.\n\nMention an agent with \`@handle\`, switch to **Council** to ask everyone in parallel, **Relay** to chain replies, or **Hand off** any run to another agent.`,
      tools: [],
      status: 'done',
      createdAt: now
    }
    this.messagesCache.set(welcomeConv.id, [welcomeMsg])
    this.flushMessages(welcomeConv.id)

    return { seededAgents, seededConversation: welcomeConv }
  }

  // ───────────────────────────── Agents ─────────────────────────────

  listAgents(): Agent[] {
    return [...this.agents]
  }

  getAgent(id: string): Agent | undefined {
    return this.agents.find((a) => a.id === id)
  }

  createAgent(draft: AgentDraft): Agent {
    const now = Date.now()
    const baseHandle =
      draft.handle
        .toLowerCase()
        .replace(/[^a-z0-9-_]/g, '')
        .slice(0, 32) || 'agent'
    let handle = baseHandle
    let suffix = 2
    while (this.agents.some((a) => a.handle === handle)) {
      handle = `${baseHandle}${suffix++}`
    }
    const agent: Agent = {
      ...draft,
      handle,
      id: newId('agent'),
      createdAt: now,
      updatedAt: now
    }
    this.agents.push(agent)
    this.saveAgents()
    return agent
  }

  updateAgent(id: string, patch: Partial<AgentDraft>): Agent {
    const idx = this.agents.findIndex((a) => a.id === id)
    if (idx < 0) throw new Error(`Agent not found: ${id}`)
    const nextHandle = patch.handle
      ? patch.handle.toLowerCase().replace(/[^a-z0-9-_]/g, '')
      : this.agents[idx].handle
    if (
      nextHandle !== this.agents[idx].handle &&
      this.agents.some((a) => a.handle === nextHandle && a.id !== id)
    ) {
      throw new Error(`Handle "@${nextHandle}" is already taken.`)
    }
    const prevName = this.agents[idx].name
    const updated: Agent = {
      ...this.agents[idx],
      ...patch,
      handle: nextHandle,
      updatedAt: Date.now()
    }
    this.agents[idx] = updated
    this.saveAgents()
    if (patch.name && patch.name !== prevName) {
      let convChanged = false
      for (const c of this.conversations) {
        if (c.kind === 'direct' && c.agentIds.length === 1 && c.agentIds[0] === id) {
          c.title = updated.name
          convChanged = true
        }
      }
      if (convChanged) this.saveConversations()
    }
    return updated
  }

  deleteAgent(id: string): void {
    this.agents = this.agents.filter((a) => a.id !== id)
    this.saveAgents()
  }

  private saveAgents(): void {
    writeJsonAtomic(this.agentsFile, this.agents)
  }

  // ───────────────────────────── Conversations ─────────────────────────────

  listConversations(): Conversation[] {
    return [...this.conversations].sort((a, b) => {
      if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1
      return b.updatedAt - a.updatedAt
    })
  }

  getConversation(id: string): Conversation | undefined {
    return this.conversations.find((c) => c.id === id)
  }

  createConversation(draft: ConversationDraft): Conversation {
    const now = Date.now()
    const conv: Conversation = {
      id: newId('conv'),
      title: draft.title.trim() || 'New Chat',
      kind: draft.kind,
      agentIds: [...draft.agentIds],
      strategy: draft.strategy,
      workspace: draft.workspace,
      createdAt: now,
      updatedAt: now
    }
    this.conversations.push(conv)
    this.saveConversations()
    return conv
  }

  updateConversation(id: string, patch: Partial<Conversation>): Conversation {
    const idx = this.conversations.findIndex((c) => c.id === id)
    if (idx < 0) throw new Error(`Conversation not found: ${id}`)
    const updated: Conversation = {
      ...this.conversations[idx],
      ...patch,
      id,
      updatedAt: patch.updatedAt ?? Date.now()
    }
    this.conversations[idx] = updated
    this.saveConversations()
    return updated
  }

  deleteConversation(id: string): void {
    this.conversations = this.conversations.filter((c) => c.id !== id)
    this.saveConversations()
    const timer = this.saveTimers.get(id)
    if (timer) {
      clearTimeout(timer)
      this.saveTimers.delete(id)
    }
    this.messagesCache.delete(id)
    const msgFile = this.messagesFile(id)
    if (fs.existsSync(msgFile)) {
      try {
        fs.unlinkSync(msgFile)
      } catch {
        // ignore
      }
    }
    // Clean up sessions for this conversation
    let changed = false
    for (const key of Object.keys(this.sessions)) {
      if (key.startsWith(`${id}:`)) {
        delete this.sessions[key]
        changed = true
      }
    }
    if (changed) this.saveSessions()
  }

  private saveConversations(): void {
    writeJsonAtomic(this.conversationsFile, this.conversations)
  }

  // ───────────────────────────── Messages ─────────────────────────────

  listMessages(conversationId: string): Message[] {
    let msgs = this.messagesCache.get(conversationId)
    if (!msgs) {
      msgs = readJsonSafe<Message[]>(this.messagesFile(conversationId), [])
      this.messagesCache.set(conversationId, msgs)
    }
    return msgs
  }

  getMessage(conversationId: string, messageId: string): Message | undefined {
    return this.listMessages(conversationId).find((m) => m.id === messageId)
  }

  findMessageById(messageId: string): { conversationId: string; message: Message } | undefined {
    for (const conv of this.conversations) {
      const msg = this.getMessage(conv.id, messageId)
      if (msg) return { conversationId: conv.id, message: msg }
    }
    return undefined
  }

  appendMessage(message: Message): void {
    const msgs = this.listMessages(message.conversationId)
    msgs.push(message)
    this.flushMessages(message.conversationId)
  }

  updateMessage(message: Message, immediate = false): void {
    const msgs = this.listMessages(message.conversationId)
    const idx = msgs.findIndex((m) => m.id === message.id)
    if (idx >= 0) {
      msgs[idx] = message
    } else {
      msgs.push(message)
    }
    if (immediate) {
      this.flushMessages(message.conversationId)
    } else {
      this.scheduleSaveMessages(message.conversationId)
    }
  }

  scheduleSaveMessages(conversationId: string): void {
    if (this.saveTimers.has(conversationId)) return
    const timer = setTimeout(() => {
      this.saveTimers.delete(conversationId)
      const msgs = this.messagesCache.get(conversationId)
      if (msgs) {
        writeJsonAtomic(this.messagesFile(conversationId), msgs)
      }
    }, 500)
    this.saveTimers.set(conversationId, timer)
  }

  flushMessages(conversationId: string): void {
    const timer = this.saveTimers.get(conversationId)
    if (timer) {
      clearTimeout(timer)
      this.saveTimers.delete(conversationId)
    }
    const msgs = this.messagesCache.get(conversationId)
    if (msgs) {
      writeJsonAtomic(this.messagesFile(conversationId), msgs)
    }
  }

  flushAll(): void {
    for (const convId of Array.from(this.saveTimers.keys())) {
      this.flushMessages(convId)
    }
  }

  // ───────────────────────────── Sessions ─────────────────────────────

  private sessionKey(conversationId: string, agentId: string): string {
    return `${conversationId}:${agentId}`
  }

  getSession(conversationId: string, agentId: string): SessionRecord | undefined {
    return this.sessions[this.sessionKey(conversationId, agentId)]
  }

  setSession(
    conversationId: string,
    agentId: string,
    sessionId: string,
    lastSeenMessageId?: string
  ): void {
    this.sessions[this.sessionKey(conversationId, agentId)] = {
      sessionId,
      lastSeenMessageId,
      updatedAt: Date.now()
    }
    this.saveSessions()
  }

  clearSession(conversationId: string, agentId: string): void {
    const key = this.sessionKey(conversationId, agentId)
    if (key in this.sessions) {
      delete this.sessions[key]
      this.saveSessions()
    }
  }

  private saveSessions(): void {
    writeJsonAtomic(this.sessionsFile, this.sessions)
  }

  // ───────────────────────────── Settings ─────────────────────────────

  getSettings(): Settings {
    return { ...this.settings }
  }

  updateSettings(patch: Partial<Settings>): Settings {
    this.settings = { ...this.settings, ...patch }
    writeJsonAtomic(this.settingsFile, this.settings)
    return { ...this.settings }
  }

  // ───────────────────────────── Run Logs ─────────────────────────────

  appendRunLog(messageId: string, line: string): void {
    try {
      fs.appendFileSync(this.logFile(messageId), line + '\n', 'utf8')
    } catch {
      // ignore log write errors
    }
  }

  getRunLog(messageId: string): string[] {
    const file = this.logFile(messageId)
    if (!fs.existsSync(file)) return []
    try {
      const content = fs.readFileSync(file, 'utf8')
      return content.split(/\r?\n/).filter((l, idx, arr) => !(idx === arr.length - 1 && l === ''))
    } catch {
      return []
    }
  }

  getRunLogTail(messageId: string, maxLines = 80): string[] {
    const lines = this.getRunLog(messageId)
    return lines.length > maxLines ? lines.slice(-maxLines) : lines
  }
}
