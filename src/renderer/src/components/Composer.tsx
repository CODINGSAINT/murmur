import { useEffect, useMemo, useRef, useState } from 'react'
import { Slash, Square } from 'lucide-react'
import type { Agent, Conversation, Message } from '../../../shared/types'
import { useMurmurStore } from '../store/useMurmurStore'
import { AgentAvatar } from './Avatar'
import { ChatVoiceControls } from './ChatVoiceControls'
import { cn } from '../lib/utils'

interface ComposerProps {
  conversation: Conversation
  participants: Agent[]
  messages: Message[]
}

interface SlashCommand {
  cmd: string
  usage: string
  description: string
}

const SLASH_COMMANDS: SlashCommand[] = [
  {
    cmd: '/mascot',
    usage: '/mascot muri | pip | fold | gif',
    description: 'Ask murmur to change your companion'
  },
  { cmd: '/council', usage: '/council', description: 'Switch group to Council (parallel answers)' },
  { cmd: '/relay', usage: '/relay', description: 'Switch group to Relay (sequential handoff)' },
  { cmd: '/mention', usage: '/mention', description: 'Switch group to @Mention routing' },
  {
    cmd: '/handoff',
    usage: '/handoff @handle [note]',
    description: 'Hand off last agent reply to another agent'
  },
  { cmd: '/new', usage: '/new', description: 'Create a new group conversation' },
  { cmd: '/clear', usage: '/clear', description: 'Clear draft input' }
]

export function Composer({
  conversation,
  participants,
  messages
}: ComposerProps): React.JSX.Element {
  const allAgents = useMurmurStore((s) => s.agents)
  const settings = useMurmurStore((s) => s.settings)
  const sendMessage = useMurmurStore((s) => s.sendMessage)
  const cancelRun = useMurmurStore((s) => s.cancelRun)
  const handoffMessage = useMurmurStore((s) => s.handoffMessage)
  const setConversationStrategy = useMurmurStore((s) => s.setConversationStrategy)
  const setNewGroupOpen = useMurmurStore((s) => s.setNewGroupOpen)

  const [text, setText] = useState('')
  const [cursorPos, setCursorPos] = useState(0)
  const [selectedIdx, setSelectedIdx] = useState(0)
  const [pinnedTargets, setPinnedTargets] = useState<string[]>([])
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)

  // Reset pinned targets when switching conversations
  useEffect(() => {
    setPinnedTargets([])
  }, [conversation.id])

  const runningMessages = useMemo(
    () => messages.filter((m) => m.status === 'queued' || m.status === 'streaming'),
    [messages]
  )
  const isRunning = runningMessages.length > 0

  // Auto-resize textarea
  useEffect(() => {
    const el = textareaRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`
  }, [text])

  // Detect @mention or /command trigger at cursor
  const trigger = useMemo(() => {
    const before = text.slice(0, cursorPos)
    const slashMatch = /^\/([a-z]*)$/i.exec(before)
    if (slashMatch) {
      const q = slashMatch[1].toLowerCase()
      const items = SLASH_COMMANDS.filter((c) => c.cmd.slice(1).startsWith(q))
      if (items.length > 0) return { kind: 'slash' as const, start: 0, items }
    }

    const mentionMatch = /(^|\s)@([a-z0-9-_]*)$/i.exec(before)
    if (mentionMatch) {
      const q = mentionMatch[2].toLowerCase()
      const pool = conversation.kind === 'group' ? participants : allAgents
      const items = (pool.length ? pool : allAgents).filter(
        (a) => a.handle.toLowerCase().includes(q) || a.name.toLowerCase().includes(q)
      )
      if (items.length > 0) {
        const start = before.length - mentionMatch[2].length - 1
        return { kind: 'mention' as const, start, items }
      }
    }
    return null
  }, [text, cursorPos, conversation.kind, participants, allAgents])

  useEffect(() => {
    setSelectedIdx(0)
  }, [trigger?.kind, trigger?.items.length])

  const insertCompletion = (idx: number): void => {
    if (!trigger) return
    const before = text.slice(0, trigger.start)
    const after = text.slice(cursorPos)
    let insertion = ''
    if (trigger.kind === 'mention') {
      const agent = trigger.items[idx]
      if (!agent) return
      insertion = `@${agent.handle} `
    } else {
      const cmd = trigger.items[idx]
      if (!cmd) return
      insertion = cmd.cmd === '/handoff' ? '/handoff @' : `${cmd.cmd}`
    }
    const next = before + insertion + after
    setText(next)
    const nextPos = before.length + insertion.length
    setCursorPos(nextPos)
    requestAnimationFrame(() => {
      if (textareaRef.current) {
        textareaRef.current.focus()
        textareaRef.current.setSelectionRange(nextPos, nextPos)
      }
    })
  }

  const toggleTargetPill = (agentId: string): void => {
    setPinnedTargets((prev) =>
      prev.includes(agentId) ? prev.filter((id) => id !== agentId) : [...prev, agentId]
    )
    textareaRef.current?.focus()
  }

  const handleSubmit = async (): Promise<void> => {
    const trimmed = text.trim()
    if (!trimmed) return

    if (trimmed.startsWith('/')) {
      const [cmd, ...rest] = trimmed.split(/\s+/)
      const lower = cmd.toLowerCase()
      if (lower === '/clear') {
        setText('')
        return
      }
      if (lower === '/new') {
        setText('')
        setNewGroupOpen(true)
        return
      }
      if (lower === '/council' || lower === '/relay' || lower === '/mention') {
        if (conversation.kind === 'group') {
          await setConversationStrategy(
            conversation.id,
            lower.slice(1) as 'council' | 'relay' | 'mention'
          )
        }
        setText('')
        return
      }
      if (lower === '/handoff') {
        const handleArg = rest[0]?.replace(/^@/, '').toLowerCase()
        const note = rest.slice(1).join(' ').trim() || undefined
        const target = allAgents.find((a) => a.handle.toLowerCase() === handleArg)
        const lastAgentMsg = [...messages].reverse().find((m) => m.role === 'agent')
        if (target && lastAgentMsg) {
          await handoffMessage(lastAgentMsg.id, target.id, note)
          setText('')
          return
        }
      }
    }

    const explicitTargets = pinnedTargets.length > 0 ? pinnedTargets : undefined
    setText('')
    await sendMessage(trimmed, explicitTargets)
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>): void => {
    if (trigger) {
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        setSelectedIdx((i) => (i + 1) % trigger.items.length)
        return
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault()
        setSelectedIdx((i) => (i - 1 + trigger.items.length) % trigger.items.length)
        return
      }
      if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) {
        e.preventDefault()
        insertCompletion(selectedIdx)
        return
      }
      if (e.key === 'Escape') {
        e.preventDefault()
        setCursorPos(0)
        return
      }
    }

    if (e.key === 'Enter' && !e.shiftKey && settings.sendOnEnter) {
      e.preventDefault()
      handleSubmit()
    } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault()
      handleSubmit()
    }
  }

  const handleStopAll = async (): Promise<void> => {
    await Promise.all(runningMessages.map((m) => cancelRun(m.id)))
  }

  const inlinePills = conversation.kind === 'group' ? participants.slice(0, 3) : []

  return (
    <div className="relative z-10 px-5 pt-2 pb-5">
      <div className="mx-auto max-w-5xl">
        {/* Autocomplete Popover */}
        {trigger && (
          <div className="mb-2 overflow-hidden rounded-xl border border-[var(--border-default)] glass-modal p-1.5 shadow-lg">
            {trigger.kind === 'mention' ? (
              <div className="space-y-0.5">
                {trigger.items.map((agent, idx) => (
                  <button
                    key={agent.id}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault()
                      insertCompletion(idx)
                    }}
                    className={cn(
                      'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left transition-colors',
                      idx === selectedIdx
                        ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                    )}
                  >
                    <AgentAvatar agent={agent} size="xs" glowRing={false} />
                    <span className="text-[13px] font-medium text-[var(--text-primary)]">
                      {agent.name}
                    </span>
                    <span className="font-mono text-[11.5px] text-[var(--accent)]">
                      @{agent.handle}
                    </span>
                    {agent.tagline && (
                      <span className="ml-auto truncate text-[11.5px] text-[var(--text-muted)]">
                        {agent.tagline}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            ) : (
              <div className="space-y-0.5">
                {trigger.items.map((cmd, idx) => (
                  <button
                    key={cmd.cmd}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault()
                      insertCompletion(idx)
                    }}
                    className={cn(
                      'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left transition-colors',
                      idx === selectedIdx
                        ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                    )}
                  >
                    <Slash className="h-3.5 w-3.5 text-[var(--accent)]" />
                    <span className="font-mono text-[12.5px] font-medium text-[var(--text-primary)]">
                      {cmd.usage}
                    </span>
                    <span className="ml-auto text-[11.5px] text-[var(--text-muted)]">
                      {cmd.description}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Single-Bar Floating Composer */}
        <div className="flex items-center gap-2 rounded-2xl border border-[var(--border-default)] glass-card px-2.5 py-2 transition-colors focus-within:border-[var(--border-strong)]">
          {/* Colored @mention pills on the left */}
          {inlinePills.length > 0 && (
            <div className="hidden shrink-0 items-center gap-1.5 sm:flex">
              {inlinePills.map((agent) => {
                const isPinned = pinnedTargets.includes(agent.id)
                const dimmed = pinnedTargets.length > 0 && !isPinned
                return (
                  <button
                    key={agent.id}
                    type="button"
                    onClick={() => toggleTargetPill(agent.id)}
                    title={
                      isPinned
                        ? `Targeted @${agent.handle} (click to untarget)`
                        : `Target @${agent.handle}`
                    }
                    className="rounded-xl px-2.5 py-1 font-mono text-[12px] font-medium transition-all"
                    style={{
                      backgroundColor: `${agent.color}${isPinned ? '34' : '1f'}`,
                      color: agent.color,
                      border: `1px solid ${agent.color}${isPinned ? '88' : '38'}`,
                      opacity: dimmed ? 0.45 : 1
                    }}
                  >
                    @{agent.handle}
                  </button>
                )
              })}
            </div>
          )}

          {/* Auto-expanding input */}
          <textarea
            ref={textareaRef}
            rows={1}
            value={text}
            onChange={(e) => {
              setText(e.target.value)
              setCursorPos(e.target.selectionStart ?? e.target.value.length)
            }}
            onClick={(e) => setCursorPos((e.target as HTMLTextAreaElement).selectionStart ?? 0)}
            onKeyUp={(e) => setCursorPos((e.target as HTMLTextAreaElement).selectionStart ?? 0)}
            onKeyDown={handleKeyDown}
            placeholder={
              conversation.kind === 'group'
                ? conversation.strategy === 'council'
                  ? 'Reply to council…'
                  : conversation.strategy === 'relay'
                    ? 'Start a relay…'
                    : `Message ${conversation.title}…`
                : `Message ${participants[0]?.name ?? conversation.title}…`
            }
            aria-label="Message composer"
            className="murmur-scroll max-h-[140px] min-h-[24px] flex-1 resize-none bg-transparent px-1.5 py-1 text-[13.5px] leading-snug text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none select-text"
          />

          {/* Right controls: Stop + Send */}
          <div className="flex shrink-0 items-center gap-1.5">
            <ChatVoiceControls
              key={conversation.id}
              conversationId={conversation.id}
              messages={messages}
              onTranscript={(transcript) => {
                setText((draft) => `${draft.trim()}${draft.trim() ? ' ' : ''}${transcript}`)
                textareaRef.current?.focus()
              }}
            />
            {isRunning && (
              <button
                type="button"
                onClick={handleStopAll}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[var(--danger)]/40 bg-[var(--danger-soft)] px-3 text-[12.5px] font-medium text-[var(--danger)] transition-colors hover:brightness-110"
              >
                <Square className="h-3 w-3 fill-current" />
                <span>Stop</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleSubmit}
              disabled={!text.trim()}
              aria-label="Send message"
              style={
                text.trim()
                  ? { background: 'var(--send-bg)', boxShadow: 'var(--send-shadow)' }
                  : undefined
              }
              className={cn(
                'inline-flex h-9 items-center justify-center rounded-xl px-4 text-[13px] font-semibold transition-all',
                text.trim()
                  ? 'text-white hover:brightness-110'
                  : 'cursor-not-allowed bg-[var(--bg-hover)] text-[var(--text-faint)]'
              )}
            >
              Send
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
