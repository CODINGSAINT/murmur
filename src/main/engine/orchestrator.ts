import type {
  Agent,
  AgentPresence,
  Conversation,
  Message,
  MurmurEvent,
  RuntimeInfo,
  ToolCall
} from '../../shared/types'
import type { HandoffInput, SendMessageInput } from '../../shared/ipc'
import type { RuntimeRegistry } from '../runtimes'
import { MurmurStore, newId } from '../store'
import { classifyError, isSessionResumeError } from './errors'
import { assembleHandoffPrompt, assemblePrompt } from './prompt'
import { buildInvocation, startCliRun, type ActiveRunHandle } from './runner'
import {
  cleanupWorktree,
  createAgentWorktree,
  inspectWorktreeChanges,
  type WorktreeInfo
} from './worktree'

export interface OrchestratorOptions {
  store: MurmurStore
  runtimes: RuntimeRegistry
  emit: (event: MurmurEvent) => void
  onAgentFinished?: (info: {
    conversation: Conversation
    message: Message
    agent: Agent
  }) => void
}

export function parseMentions(text: string, agents: Agent[]): string[] {
  const handles = new Map<string, string>()
  for (const a of agents) {
    handles.set(a.handle.toLowerCase(), a.id)
  }
  const found: string[] = []
  const seen = new Set<string>()
  const regex = /(?:^|[\s([{"'])@([a-zA-Z0-9_-]+)/g
  let match: RegExpExecArray | null
  while ((match = regex.exec(text)) !== null) {
    const id = handles.get(match[1].toLowerCase())
    if (id && !seen.has(id)) {
      seen.add(id)
      found.push(id)
    }
  }
  return found
}

export class MurmurOrchestrator {
  private readonly store: MurmurStore
  private readonly runtimes: RuntimeRegistry
  private readonly emit: (event: MurmurEvent) => void
  private readonly onAgentFinished?: OrchestratorOptions['onAgentFinished']

  private readonly activeRuns = new Map<string, ActiveRunHandle>()
  private readonly runPromises = new Map<string, Promise<Message>>()
  private readonly presence = new Map<string, AgentPresence>()
  private readonly errorTimers = new Map<string, NodeJS.Timeout>()

  constructor(opts: OrchestratorOptions) {
    this.store = opts.store
    this.runtimes = opts.runtimes
    this.emit = opts.emit
    this.onAgentFinished = opts.onAgentFinished
  }

  getPresence(): Record<string, AgentPresence> {
    const out: Record<string, AgentPresence> = {}
    for (const a of this.store.listAgents()) {
      out[a.id] = this.presence.get(a.id) ?? 'idle'
    }
    return out
  }

  private setPresence(agentId: string, next: AgentPresence, conversationId?: string): void {
    const prevTimer = this.errorTimers.get(agentId)
    if (prevTimer) {
      clearTimeout(prevTimer)
      this.errorTimers.delete(agentId)
    }

    if (this.presence.get(agentId) !== next) {
      this.presence.set(agentId, next)
      this.emit({ type: 'agent.presence', agentId, presence: next, conversationId })
    }

    if (next === 'error') {
      const timer = setTimeout(() => {
        this.errorTimers.delete(agentId)
        if (this.presence.get(agentId) === 'error') {
          this.presence.set(agentId, 'idle')
          this.emit({ type: 'agent.presence', agentId, presence: 'idle', conversationId })
        }
      }, 8000)
      this.errorTimers.set(agentId, timer)
    }
  }

  async sendMessage(
    input: SendMessageInput
  ): Promise<{ userMessage: Message; agentMessages: Message[] }> {
    const conv = this.store.getConversation(input.conversationId)
    if (!conv) throw new Error(`Conversation not found: ${input.conversationId}`)

    const allAgents = this.store.listAgents()
    const convAgents = conv.agentIds
      .map((id) => allAgents.find((a) => a.id === id))
      .filter((a): a is Agent => Boolean(a))

    const mentions = parseMentions(input.text, convAgents.length > 0 ? convAgents : allAgents)
    const now = Date.now()

    const userMessage: Message = {
      id: newId('msg'),
      conversationId: conv.id,
      role: 'user',
      text: input.text,
      tools: [],
      status: 'done',
      createdAt: now,
      mentions: mentions.length > 0 ? mentions : undefined
    }
    this.store.appendMessage(userMessage)
    this.emit({ type: 'message.upserted', message: userMessage })

    // Determine target agents
    let targetAgentIds: string[]
    if (input.targetAgentIds && input.targetAgentIds.length > 0) {
      targetAgentIds = input.targetAgentIds
    } else if (conv.kind === 'direct') {
      targetAgentIds = conv.agentIds.slice(0, 1)
    } else if (conv.strategy === 'council' || conv.strategy === 'relay') {
      targetAgentIds = [...conv.agentIds]
    } else {
      // 'mention' strategy: mentioned agents, or first agent if none mentioned
      targetAgentIds = mentions.length > 0 ? mentions : conv.agentIds.slice(0, 1)
    }

    // Filter to valid existing agents
    targetAgentIds = targetAgentIds.filter((id) => Boolean(this.store.getAgent(id)))

    // Create queued agent messages immediately
    const agentMessages: Message[] = targetAgentIds.map((agentId, idx) => {
      const msg: Message = {
        id: newId('msg'),
        conversationId: conv.id,
        role: 'agent',
        agentId,
        text: '',
        tools: [],
        status: 'queued',
        createdAt: now + idx + 1
      }
      this.store.appendMessage(msg)
      this.emit({ type: 'message.upserted', message: msg })
      return msg
    })

    const updatedConv = this.store.updateConversation(conv.id, {
      updatedAt: now,
      lastMessagePreview: input.text.trim().slice(0, 120)
    })
    this.emit({ type: 'conversation.upserted', conversation: updatedConv })

    // Kick off execution asynchronously
    if (conv.kind === 'group' && conv.strategy === 'relay' && agentMessages.length > 1) {
      void this.runRelaySequence(conv.id, agentMessages, input.text)
    } else {
      const useWorktree =
        conv.kind === 'group' &&
        conv.strategy === 'council' &&
        agentMessages.length > 1 &&
        conv.worktreeIsolation !== false
      for (const msg of agentMessages) {
        const p = this.executeAgentMessage(conv.id, msg, { latestUserText: input.text, useWorktree })
        this.runPromises.set(msg.id, p)
        p.finally(() => this.runPromises.delete(msg.id))
      }
    }

    return { userMessage, agentMessages }
  }

  private async runRelaySequence(
    conversationId: string,
    agentMessages: Message[],
    latestUserText: string
  ): Promise<void> {
    for (const msg of agentMessages) {
      // Skip if user cancelled this queued message before its turn
      const current = this.store.getMessage(conversationId, msg.id)
      if (!current || current.status === 'cancelled') continue
      const p = this.executeAgentMessage(conversationId, current, { latestUserText })
      this.runPromises.set(msg.id, p)
      try {
        await p
      } finally {
        this.runPromises.delete(msg.id)
      }
    }
  }

  async handoff(input: HandoffInput): Promise<Message> {
    const conv = this.store.getConversation(input.conversationId)
    if (!conv) throw new Error(`Conversation not found: ${input.conversationId}`)

    const source = this.store.getMessage(conv.id, input.fromMessageId)
    if (!source) throw new Error(`Source message not found: ${input.fromMessageId}`)

    const toAgent = this.store.getAgent(input.toAgentId)
    if (!toAgent) throw new Error(`Target agent not found: ${input.toAgentId}`)

    const fromAgent = source.agentId ? this.store.getAgent(source.agentId) : undefined

    // Ensure target agent is in the conversation's participant list
    if (!conv.agentIds.includes(toAgent.id)) {
      const updated = this.store.updateConversation(conv.id, {
        agentIds: [...conv.agentIds, toAgent.id],
        kind: 'group'
      })
      this.emit({ type: 'conversation.upserted', conversation: updated })
    }

    const now = Date.now()
    const sysMsg: Message = {
      id: newId('msg'),
      conversationId: conv.id,
      role: 'system',
      text: `Handed off from @${fromAgent?.handle ?? 'agent'} to @${toAgent.handle}${input.note?.trim() ? ` — "${input.note.trim()}"` : ''}`,
      tools: [],
      status: 'done',
      createdAt: now
    }
    this.store.appendMessage(sysMsg)
    this.emit({ type: 'message.upserted', message: sysMsg })

    // Find original user request preceding the source message
    const allMsgs = this.store.listMessages(conv.id)
    const srcIdx = allMsgs.findIndex((m) => m.id === source.id)
    let originalUserRequest: string | undefined
    for (let i = srcIdx - 1; i >= 0; i--) {
      if (allMsgs[i].role === 'user') {
        originalUserRequest = allMsgs[i].text
        break
      }
    }

    const logTail = this.store.getRunLogTail(source.id, 80)

    const targetMsg: Message = {
      id: newId('msg'),
      conversationId: conv.id,
      role: 'agent',
      agentId: toAgent.id,
      text: '',
      tools: [],
      status: 'queued',
      createdAt: now + 1,
      handoffFrom: {
        agentId: source.agentId ?? '',
        messageId: source.id
      }
    }
    this.store.appendMessage(targetMsg)
    this.emit({ type: 'message.upserted', message: targetMsg })

    const p = this.executeAgentMessage(conv.id, targetMsg, {
      handoff: {
        fromAgent,
        sourceMessage: source,
        originalUserRequest,
        logTail,
        note: input.note
      }
    })
    this.runPromises.set(targetMsg.id, p)
    p.finally(() => this.runPromises.delete(targetMsg.id))

    return targetMsg
  }

  async retry(messageId: string): Promise<Message> {
    const found = this.store.findMessageById(messageId)
    if (!found) throw new Error(`Message not found: ${messageId}`)
    const { conversationId, message } = found
    if (message.role !== 'agent' || !message.agentId) {
      throw new Error('Only agent messages can be retried.')
    }

    const allMsgs = this.store.listMessages(conversationId)
    const idx = allMsgs.findIndex((m) => m.id === messageId)
    let latestUserText: string | undefined
    for (let i = idx - 1; i >= 0; i--) {
      if (allMsgs[i].role === 'user') {
        latestUserText = allMsgs[i].text
        break
      }
    }

    const now = Date.now()
    const retryMsg: Message = {
      id: newId('msg'),
      conversationId,
      role: 'agent',
      agentId: message.agentId,
      text: '',
      tools: [],
      status: 'queued',
      createdAt: now,
      handoffFrom: message.handoffFrom
    }
    this.store.appendMessage(retryMsg)
    this.emit({ type: 'message.upserted', message: retryMsg })

    const p = this.executeAgentMessage(conversationId, retryMsg, {
      latestUserText,
      forceFresh: true
    })
    this.runPromises.set(retryMsg.id, p)
    p.finally(() => this.runPromises.delete(retryMsg.id))

    return retryMsg
  }

  async cancelRun(messageId: string): Promise<void> {
    const handle = this.activeRuns.get(messageId)
    if (handle) {
      handle.cancel()
      return
    }
    // If the message is still queued (e.g. waiting in a relay), mark it cancelled directly
    const found = this.store.findMessageById(messageId)
    if (found && (found.message.status === 'queued' || found.message.status === 'streaming')) {
      const updated: Message = {
        ...found.message,
        status: 'cancelled',
        finishedAt: Date.now()
      }
      this.store.updateMessage(updated, true)
      this.emit({ type: 'message.upserted', message: updated })
      if (updated.agentId) {
        this.setPresence(updated.agentId, 'idle', found.conversationId)
      }
    }
  }

  /** Wait for an active message run to complete (used in tests and smoke tests). */
  async waitForMessage(messageId: string): Promise<Message | undefined> {
    const p = this.runPromises.get(messageId)
    if (p) return p
    return this.store.findMessageById(messageId)?.message
  }

  dispose(): void {
    for (const handle of this.activeRuns.values()) {
      handle.cancel()
    }
    this.activeRuns.clear()
    for (const timer of this.errorTimers.values()) {
      clearTimeout(timer)
    }
    this.errorTimers.clear()
  }

  // ───────────────────────────── Execution core ─────────────────────────────

  private async executeAgentMessage(
    conversationId: string,
    message: Message,
    opts: {
      latestUserText?: string
      forceFresh?: boolean
      useWorktree?: boolean
      handoff?: {
        fromAgent?: Agent
        sourceMessage: Message
        originalUserRequest?: string
        logTail: string[]
        note?: string
      }
    }
  ): Promise<Message> {
    const conv = this.store.getConversation(conversationId)
    const agent = message.agentId ? this.store.getAgent(message.agentId) : undefined
    if (!conv || !agent) {
      const failed: Message = {
        ...message,
        status: 'error',
        finishedAt: Date.now(),
        error: { kind: 'other', message: 'Conversation or agent no longer exists.' }
      }
      this.store.updateMessage(failed, true)
      this.emit({ type: 'message.upserted', message: failed })
      return failed
    }

    const runtime = this.runtimes.getById(agent.runtimeId)
    if (!runtime || !runtime.status.detected || !runtime.status.executablePath) {
      const failed: Message = {
        ...message,
        status: 'error',
        startedAt: Date.now(),
        finishedAt: Date.now(),
        error: {
          kind: 'not-found',
          message: runtime
            ? `${runtime.name} CLI is not detected on this machine.`
            : `Unknown runtime "${agent.runtimeId}".`,
          hint: runtime?.installHint ? `Install with: ${runtime.installHint}` : undefined
        }
      }
      this.store.updateMessage(failed, true)
      this.emit({ type: 'message.upserted', message: failed })
      this.setPresence(agent.id, 'error', conversationId)
      return failed
    }

    const settings = this.store.getSettings()
    const baseCwd = conv.workspace || agent.workspace || settings.defaultWorkspace || process.cwd()
    let worktree: WorktreeInfo | null = null
    if (opts.useWorktree) {
      worktree = await createAgentWorktree(baseCwd, agent.handle, message.id)
      if (worktree) {
        message = {
          ...message,
          worktree: {
            path: worktree.path,
            repoPath: worktree.repoPath,
            branch: worktree.branch,
            baseBranch: worktree.baseBranch,
            changedFiles: 0
          }
        }
        this.store.updateMessage(message, true)
        this.emit({ type: 'message.upserted', message })
      }
    }
    const cwd = worktree ? worktree.path : baseCwd
    const allAgents = this.store.listAgents()
    const participants = conv.agentIds
      .map((id) => allAgents.find((a) => a.id === id))
      .filter((a): a is Agent => Boolean(a))
    const runtimesById = new Map<string, RuntimeInfo>(this.runtimes.list().map((r) => [r.id, r]))

    const existingSession =
      !opts.forceFresh && !opts.handoff && runtime.resumeArgs
        ? this.store.getSession(conversationId, agent.id)
        : undefined

    const runAttempt = async (sessionId?: string, lastSeenMessageId?: string): Promise<{
      shouldRetryFresh: boolean
      finalMessage: Message
    }> => {
      const prompt = opts.handoff
        ? assembleHandoffPrompt({
            toAgent: agent,
            fromAgent: opts.handoff.fromAgent,
            sourceMessage: opts.handoff.sourceMessage,
            originalUserRequest: opts.handoff.originalUserRequest,
            logTail: opts.handoff.logTail,
            note: opts.handoff.note,
            conversation: conv,
            participants,
            runtimesById,
            settings
          })
        : assemblePrompt({
            agent,
            conversation: conv,
            participants,
            runtimesById,
            messages: this.store.listMessages(conversationId),
            settings,
            lastSeenMessageId,
            currentMessageId: message.id,
            latestUserText: opts.latestUserText
          })

      const extraDirs = settings.memoryDir ? [settings.memoryDir] : []
      const invocation = buildInvocation({
        runtime,
        executablePath: runtime.status.executablePath!,
        prompt,
        promptFilePath: this.store.promptFile(message.id),
        cwd,
        model: agent.model,
        permission: agent.permission ?? runtime.defaultPermission,
        sessionId,
        extraDirs
      })

      const live: Message = {
        ...message,
        text: '',
        thinking: undefined,
        tools: [],
        error: undefined,
        usage: undefined,
        status: 'streaming',
        startedAt: Date.now(),
        finishedAt: undefined,
        command: invocation.displayCommand
      }
      this.store.updateMessage(live, true)
      this.emit({ type: 'message.upserted', message: live })
      this.setPresence(agent.id, 'thinking', conversationId)

      let sawActivity = false
      let capturedSessionId: string | undefined = sessionId
      let parserResultError: string | undefined
      let parserResultText: string | undefined

      const handle = startCliRun({
        invocation,
        runtime,
        cwd,
        timeoutMs: Math.max(1, settings.timeoutMinutes) * 60_000,
        onLog: (line, stream) => {
          this.store.appendRunLog(live.id, `[${stream}] ${line}`)
          this.emit({ type: 'run.log', messageId: live.id, line, stream })
        },
        onParsedEvent: (ev) => {
          if (ev.type === 'session') {
            capturedSessionId = ev.id
            return
          }
          if (ev.type === 'text') {
            if (!sawActivity) {
              sawActivity = true
              this.setPresence(agent.id, 'working', conversationId)
            }
            live.text += ev.delta
            this.store.updateMessage(live, false)
            this.emit({
              type: 'message.delta',
              conversationId,
              messageId: live.id,
              text: ev.delta
            })
            return
          }
          if (ev.type === 'thinking') {
            live.thinking = (live.thinking ?? '') + ev.delta
            this.store.updateMessage(live, false)
            this.emit({
              type: 'message.delta',
              conversationId,
              messageId: live.id,
              thinking: ev.delta
            })
            return
          }
          if (ev.type === 'tool') {
            if (!sawActivity) {
              sawActivity = true
              this.setPresence(agent.id, 'working', conversationId)
            }
            const idx = live.tools.findIndex((t) => t.id === ev.tool.id)
            const tool: ToolCall = ev.tool
            if (idx >= 0) {
              live.tools[idx] = tool
            } else {
              live.tools.push(tool)
            }
            this.store.updateMessage(live, false)
            this.emit({ type: 'message.tool', conversationId, messageId: live.id, tool })
            return
          }
          if (ev.type === 'usage') {
            live.usage = { ...live.usage, ...ev.usage }
            this.store.updateMessage(live, false)
            return
          }
          if (ev.type === 'result') {
            if (ev.isError) {
              parserResultError = ev.errorText || 'CLI returned an error.'
            } else if (ev.text && !live.text.trim()) {
              parserResultText = ev.text
            }
          }
        }
      })

      this.activeRuns.set(live.id, handle)
      const res = await handle.promise
      this.activeRuns.delete(live.id)

      // Check if we should transparently retry fresh when a session resume fails
      const failed = Boolean(
        !res.cancelled &&
          (res.timedOut || res.spawnError || parserResultError || (res.exitCode !== null && res.exitCode !== 0))
      )
      if (
        sessionId &&
        failed &&
        !res.timedOut &&
        !res.spawnError &&
        (isSessionResumeError(res.rawOutput + '\n' + (parserResultError ?? '')) ||
          (!live.text.trim() && res.durationMs < 15_000))
      ) {
        this.store.clearSession(conversationId, agent.id)
        this.store.appendRunLog(
          live.id,
          '[murmur] Native session resume failed — retrying once with a fresh session and transcript.'
        )
        return { shouldRetryFresh: true, finalMessage: live }
      }

      if (parserResultText && !live.text.trim()) {
        live.text = parserResultText
      }

      live.finishedAt = Date.now()

      if (res.cancelled) {
        live.status = 'cancelled'
        this.setPresence(agent.id, 'idle', conversationId)
      } else if (failed) {
        live.status = 'error'
        live.error = classifyError({
          output: [parserResultError, res.rawOutput].filter(Boolean).join('\n'),
          exitCode: res.exitCode,
          runtime,
          timedOut: res.timedOut,
          timeoutMinutes: settings.timeoutMinutes,
          spawnError: res.spawnError
        })
        this.setPresence(agent.id, 'error', conversationId)
      } else {
        live.status = 'done'
        this.setPresence(agent.id, 'idle', conversationId)
        if (capturedSessionId) {
          this.store.setSession(conversationId, agent.id, capturedSessionId, live.id)
        }
      }

      if (worktree) {
        const inspected = await inspectWorktreeChanges(worktree.path)
        if (inspected.files.length === 0) {
          await cleanupWorktree(worktree.path, worktree.repoPath, worktree.branch)
          live.worktree = {
            path: worktree.path,
            repoPath: worktree.repoPath,
            branch: worktree.branch,
            baseBranch: worktree.baseBranch,
            changedFiles: 0,
            cleaned: true
          }
        } else {
          live.worktree = {
            path: worktree.path,
            repoPath: worktree.repoPath,
            branch: worktree.branch,
            baseBranch: worktree.baseBranch,
            changedFiles: inspected.files.length
          }
        }
      }

      this.store.updateMessage(live, true)
      this.emit({ type: 'message.upserted', message: live })

      const preview =
        live.text.trim().slice(0, 120) ||
        (live.error ? `Error: ${live.error.message}`.slice(0, 120) : undefined)
      if (preview) {
        const updatedConv = this.store.updateConversation(conversationId, {
          updatedAt: live.finishedAt,
          lastMessagePreview: `@${agent.handle}: ${preview}`
        })
        this.emit({ type: 'conversation.upserted', conversation: updatedConv })
      }

      if (this.onAgentFinished && (live.status === 'done' || live.status === 'error')) {
        const latestConv = this.store.getConversation(conversationId) ?? conv
        this.onAgentFinished({ conversation: latestConv, message: live, agent })
      }

      return { shouldRetryFresh: false, finalMessage: live }
    }

    if (existingSession) {
      const first = await runAttempt(existingSession.sessionId, existingSession.lastSeenMessageId)
      if (!first.shouldRetryFresh) {
        return first.finalMessage
      }
      const retryFresh = await runAttempt(undefined, undefined)
      return retryFresh.finalMessage
    }

    const res = await runAttempt(undefined, undefined)
    return res.finalMessage
  }
}
