import type { Agent, Conversation, Message, RuntimeInfo, Settings } from '../../shared/types'
import { buildBrainContext } from '../brain/service'

const MAX_PROMPT_CHARS = 60_000

function formatToolSummary(msg: Message): string {
  if (!msg.tools || msg.tools.length === 0) return ''
  const parts = msg.tools.slice(0, 8).map((t) => `${t.kind}(${t.title})`)
  const extra = msg.tools.length > 8 ? ` +${msg.tools.length - 8} more` : ''
  return ` [tools: ${parts.join(', ')}${extra}]`
}

function formatMessageLine(msg: Message, agentsById: Map<string, Agent>): string {
  const speaker =
    msg.role === 'user'
      ? '@user'
      : msg.role === 'system'
        ? '@system'
        : `@${agentsById.get(msg.agentId ?? '')?.handle ?? 'agent'}`

  const body = (msg.text || '').trim() || (msg.error ? `[error: ${msg.error.message}]` : '[no text]')
  const tools = formatToolSummary(msg)
  return `[${speaker}]: ${body}${tools}`
}

export interface AssemblePromptOptions {
  agent: Agent
  conversation: Conversation
  participants: Agent[]
  runtimesById: Map<string, RuntimeInfo>
  messages: Message[]
  settings: Settings
  /** If resuming a native CLI session, pass the last message ID this agent already saw. */
  lastSeenMessageId?: string
  /** Current message ID being generated (excluded from transcript). */
  currentMessageId: string
  /** The triggering user request text (optional if already in messages). */
  latestUserText?: string
}

export function assemblePrompt(opts: AssemblePromptOptions): string {
  const {
    agent,
    conversation,
    participants,
    runtimesById,
    messages,
    settings,
    lastSeenMessageId,
    currentMessageId,
    latestUserText
  } = opts

  const agentsById = new Map<string, Agent>()
  for (const p of participants) agentsById.set(p.id, p)
  agentsById.set(agent.id, agent)

  const headerParts: string[] = []

  // Persona header (only on fresh sessions; resumed sessions already have the persona)
  if (!lastSeenMessageId) {
    headerParts.push(`You are ${agent.name} (@${agent.handle})${agent.tagline ? ` — ${agent.tagline}` : ''}.`)
    if (agent.instructions?.trim()) {
      headerParts.push(agent.instructions.trim())
    }

    const roster = participants
      .map((p) => {
        const rtName = runtimesById.get(p.runtimeId)?.name ?? p.runtimeId
        return `@${p.handle} (${p.name}, ${rtName})`
      })
      .join(', ')

    if (conversation.kind === 'group') {
      headerParts.push(
        `You are in Murmur, a group chat titled "${conversation.title}" with the user (@user) and agents: ${roster}.`
      )
    } else {
      headerParts.push(`You are in Murmur, a direct chat with the user (@user).`)
    }

    const brainContext = buildBrainContext(settings.memoryDir, agent.runtimeId)
    if (brainContext) {
      headerParts.push(brainContext)
    }
  }

  // Filter out the message currently being generated and any queued/empty placeholders
  const history = messages.filter(
    (m) =>
      m.id !== currentMessageId &&
      (m.role === 'user' || m.role === 'system' || m.status === 'done' || m.text.trim().length > 0)
  )

  let relevant: Message[]
  if (lastSeenMessageId) {
    const idx = history.findIndex((m) => m.id === lastSeenMessageId)
    relevant = idx >= 0 ? history.slice(idx + 1) : history.slice(-Math.max(1, settings.contextMessages))
  } else {
    relevant = history.slice(-Math.max(1, settings.contextMessages))
  }

  // Separate the last user message as the explicit "New request" if it's at the tail
  let requestText = latestUserText?.trim() ?? ''
  let transcriptMsgs = relevant
  if (relevant.length > 0 && relevant[relevant.length - 1].role === 'user') {
    requestText = relevant[relevant.length - 1].text.trim()
    transcriptMsgs = relevant.slice(0, -1)
  }

  const header = headerParts.join('\n\n')
  const requestSection = requestText ? `New request from @user:\n${requestText}` : 'Please respond to the conversation above.'

  // Build transcript lines and trim oldest to stay under MAX_PROMPT_CHARS
  const overhead = header.length + requestSection.length + 120
  const budget = Math.max(4000, MAX_PROMPT_CHARS - overhead)

  const lines = transcriptMsgs.map((m) => formatMessageLine(m, agentsById))
  const kept: string[] = []
  let used = 0
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i]
    if (used + line.length + 1 > budget) {
      if (kept.length === 0) {
        kept.unshift(line.slice(-(budget - 20)))
      }
      break
    }
    kept.unshift(line)
    used += line.length + 1
  }

  const sections: string[] = []
  if (header) sections.push(header)
  if (kept.length > 0) {
    const label = lastSeenMessageId ? 'Messages since your last turn:' : 'Recent conversation:'
    sections.push(`${label}\n${kept.join('\n')}`)
  }
  sections.push(requestSection)

  return sections.join('\n\n')
}

export interface AssembleHandoffPromptOptions {
  toAgent: Agent
  fromAgent?: Agent
  sourceMessage: Message
  originalUserRequest?: string
  logTail: string[]
  note?: string
  conversation: Conversation
  participants: Agent[]
  runtimesById: Map<string, RuntimeInfo>
  settings: Settings
}

export function assembleHandoffPrompt(opts: AssembleHandoffPromptOptions): string {
  const {
    toAgent,
    fromAgent,
    sourceMessage,
    originalUserRequest,
    logTail,
    note,
    conversation,
    participants,
    runtimesById,
    settings
  } = opts

  const roster = participants
    .map((p) => {
      const rtName = runtimesById.get(p.runtimeId)?.name ?? p.runtimeId
      return `@${p.handle} (${p.name}, ${rtName})`
    })
    .join(', ')

  const parts: string[] = [
    `You are ${toAgent.name} (@${toAgent.handle})${toAgent.tagline ? ` — ${toAgent.tagline}` : ''}.`
  ]
  if (toAgent.instructions?.trim()) {
    parts.push(toAgent.instructions.trim())
  }
  parts.push(
    `You are in Murmur (${conversation.title}, crew: ${roster}). Work has been handed off to you from @${fromAgent?.handle ?? 'previous-agent'}.`
  )
  const brainContext = buildBrainContext(settings.memoryDir, toAgent.runtimeId)
  if (brainContext) {
    parts.push(brainContext)
  }

  if (note?.trim()) {
    parts.push(`### Handoff Note from @user\n${note.trim()}`)
  }

  if (originalUserRequest?.trim()) {
    parts.push(`### Original User Request\n${originalUserRequest.trim()}`)
  }

  if (sourceMessage.text?.trim()) {
    parts.push(
      `### Previous Agent Output (@${fromAgent?.handle ?? 'agent'}, status: ${sourceMessage.status})\n${sourceMessage.text.trim()}`
    )
  }

  if (sourceMessage.error) {
    parts.push(
      `### Previous Agent Error\n${sourceMessage.error.kind}: ${sourceMessage.error.message}`
    )
  }

  if (sourceMessage.tools && sourceMessage.tools.length > 0) {
    const toolLines = sourceMessage.tools.map(
      (t) => `- [${t.status}] ${t.name} (${t.kind}): ${t.title}`
    )
    parts.push(`### Tools Already Run\n${toolLines.join('\n')}`)
  }

  if (logTail.length > 0) {
    const rawLog = logTail.slice(-80).join('\n')
    const trimmedLog = rawLog.length > 16_000 ? rawLog.slice(-16_000) : rawLog
    parts.push(`### Last Log Lines from Previous Run\n\`\`\`\n${trimmedLog}\n\`\`\``)
  }

  parts.push('Please pick up where the previous agent left off and complete the task.')

  const assembled = parts.join('\n\n')
  return assembled.length > MAX_PROMPT_CHARS ? assembled.slice(0, MAX_PROMPT_CHARS) : assembled
}
