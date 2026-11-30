import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, Folder, GitBranch, MessageSquarePlus, SlidersHorizontal } from 'lucide-react'
import type { GroupStrategy, Message } from '../../../shared/types'
import { useMurmurStore } from '../store/useMurmurStore'
import { AgentAvatar, StackedAvatars } from './Avatar'
import { MessageItem } from './MessageItem'
import { Composer } from './Composer'
import { Mascot } from './Mascot'
import { cn, shortPath } from '../lib/utils'
import { getApi } from '../lib/api'

interface ChatPaneProps {
  resolvedTheme: 'dark' | 'light'
}

type RenderBlock =
  { kind: 'single'; message: Message } | { kind: 'council'; id: string; messages: Message[] }

function groupMessagesForDisplay(messages: Message[], isCouncil: boolean): RenderBlock[] {
  if (!isCouncil) {
    return messages.map((m) => ({ kind: 'single', message: m }))
  }
  const blocks: RenderBlock[] = []
  let i = 0
  while (i < messages.length) {
    const cur = messages[i]
    if (cur.role === 'agent') {
      const run: Message[] = [cur]
      let j = i + 1
      while (j < messages.length && messages[j].role === 'agent' && !messages[j].handoffFrom) {
        run.push(messages[j])
        j++
      }
      if (run.length >= 2) {
        blocks.push({ kind: 'council', id: `council-${cur.id}`, messages: run })
      } else {
        blocks.push({ kind: 'single', message: cur })
      }
      i = j
    } else {
      blocks.push({ kind: 'single', message: cur })
      i++
    }
  }
  return blocks
}

const STRATEGIES: { value: GroupStrategy; label: string; tip: string }[] = [
  { value: 'mention', label: 'Mention', tip: 'Only @mentioned agents reply' },
  { value: 'council', label: 'Council', tip: 'All agents reply in parallel, side-by-side' },
  { value: 'relay', label: 'Relay', tip: 'Agents reply sequentially, each seeing prior replies' }
]

const EMPTY_MESSAGES: Message[] = []

export function ChatPane({ resolvedTheme }: ChatPaneProps): React.JSX.Element {
  const activeId = useMurmurStore((s) => s.activeConversationId)
  const conversations = useMurmurStore((s) => s.conversations)
  const agents = useMurmurStore((s) => s.agents)
  const runtimes = useMurmurStore((s) => s.runtimes)
  const presence = useMurmurStore((s) => s.presence)
  const settings = useMurmurStore((s) => s.settings)
  const messages = useMurmurStore(
    (s) => (activeId ? s.messagesByConv[activeId] : undefined) ?? EMPTY_MESSAGES
  )

  const setConversationStrategy = useMurmurStore((s) => s.setConversationStrategy)
  const updateConversation = useMurmurStore((s) => s.updateConversation)
  const retryMessage = useMurmurStore((s) => s.retryMessage)
  const cancelRun = useMurmurStore((s) => s.cancelRun)
  const handoffMessage = useMurmurStore((s) => s.handoffMessage)
  const setSelectedRunMessageId = useMurmurStore((s) => s.setSelectedRunMessageId)
  const setActivityOpen = useMurmurStore((s) => s.setActivityOpen)
  const loadRunLog = useMurmurStore((s) => s.loadRunLog)
  const openOrCreateDirectChat = useMurmurStore((s) => s.openOrCreateDirectChat)
  const openAgentStudio = useMurmurStore((s) => s.openAgentStudio)
  const setNewGroupOpen = useMurmurStore((s) => s.setNewGroupOpen)

  const conversation = useMemo(
    () => conversations.find((c) => c.id === activeId) ?? null,
    [conversations, activeId]
  )

  const agentMap = useMemo(() => new Map(agents.map((a) => [a.id, a])), [agents])
  const runtimeMap = useMemo(() => new Map(runtimes.map((r) => [r.id, r])), [runtimes])

  const participants = useMemo(
    () =>
      (conversation?.agentIds ?? [])
        .map((id) => agentMap.get(id))
        .filter((a): a is NonNullable<typeof a> => Boolean(a)),
    [conversation, agentMap]
  )

  const blocks = useMemo(
    () =>
      groupMessagesForDisplay(
        messages,
        conversation?.kind === 'group' && conversation.strategy === 'council'
      ),
    [messages, conversation]
  )

  const scrollRef = useRef<HTMLDivElement | null>(null)
  const stickToBottomRef = useRef(true)
  const [showJumpButton, setShowJumpButton] = useState(false)

  const handleScroll = useCallback(() => {
    const el = scrollRef.current
    if (!el) return
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight
    const nearBottom = distance < 72
    stickToBottomRef.current = nearBottom
    setShowJumpButton(!nearBottom)
  }, [])

  const scrollToBottom = useCallback((smooth = false) => {
    const el = scrollRef.current
    if (!el) return
    el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' })
    stickToBottomRef.current = true
    setShowJumpButton(false)
  }, [])

  useEffect(() => {
    stickToBottomRef.current = true
    setShowJumpButton(false)
    requestAnimationFrame(() => scrollToBottom(false))
  }, [activeId, scrollToBottom])

  const lastMsg = messages[messages.length - 1]
  useEffect(() => {
    if (stickToBottomRef.current) {
      scrollToBottom(false)
    }
  }, [messages.length, lastMsg?.text.length, lastMsg?.tools.length, scrollToBottom])

  const handleInspectLog = useCallback(
    (messageId: string) => {
      setSelectedRunMessageId(messageId)
      setActivityOpen(true)
      loadRunLog(messageId)
    },
    [setSelectedRunMessageId, setActivityOpen, loadRunLog]
  )

  // Welcome / Empty state when no conversation is selected
  if (!conversation) {
    return (
      <main className="relative z-10 flex flex-1 flex-col items-center justify-center px-6 text-center">
        <div className="max-w-md rounded-2xl border border-[var(--border-default)] glass-card p-7">
          <div className="mx-auto mb-3 flex justify-center">
            <Mascot size={140} />
          </div>
          <h1 className="text-[18px] font-semibold tracking-tight text-[var(--text-primary)]">
            A little help for everything on your plate.
          </h1>
          <p className="mt-1.5 text-[13px] text-[var(--text-secondary)]">
            Your crew is ready. Pick someone to think, create, or get things done with.
          </p>

          <p className="mt-3 text-[11px] text-[var(--text-muted)]">
            Want a new companion? Click my face beside murmur and ask.
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
            {agents.slice(0, 4).map((a) => (
              <button
                key={a.id}
                type="button"
                onClick={() => openOrCreateDirectChat(a.id)}
                className="inline-flex items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5 text-[12.5px] font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-default)] hover:bg-[var(--bg-active)]"
              >
                <AgentAvatar agent={a} presence={presence[a.id]} size="xs" glowRing={false} />
                <span>{a.name}</span>
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setNewGroupOpen(true)}
            style={{ background: 'var(--send-bg)', boxShadow: 'var(--send-shadow)' }}
            className="mt-5 inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-[13px] font-medium text-white transition-all hover:brightness-110"
          >
            <MessageSquarePlus className="h-4 w-4" />
            <span>New Council or Group</span>
          </button>
        </div>
      </main>
    )
  }

  const workspace = conversation.workspace || settings.defaultWorkspace

  return (
    <main className="relative z-10 flex min-w-0 flex-1 flex-col">
      {/* Clean Chat Header */}
      <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--border-subtle)] glass-surface px-5 py-3">
        <div className="min-w-0">
          <h1 className="truncate text-[15px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
            {conversation.title}
          </h1>
          <div className="mt-1 flex items-center gap-2">
            {conversation.kind === 'direct' && participants[0] ? (
              <>
                <AgentAvatar
                  agent={participants[0]}
                  presence={presence[participants[0].id]}
                  size="xs"
                  glowRing={false}
                />
                <span className="truncate text-[11.5px] text-[var(--text-muted)]">
                  {runtimeMap.get(participants[0].runtimeId)?.name ?? participants[0].runtimeId}
                  {participants[0].tagline ? ` · ${participants[0].tagline}` : ''}
                </span>
              </>
            ) : (
              <StackedAvatars agents={participants} presence={presence} max={5} size="xs" />
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {/* Group Strategy Segmented Pill */}
          {conversation.kind === 'group' && (
            <div
              role="group"
              aria-label="Group routing strategy"
              className="flex items-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-0.5"
            >
              {STRATEGIES.map((s) => {
                const active = conversation.strategy === s.value
                return (
                  <button
                    key={s.value}
                    type="button"
                    title={s.tip}
                    onClick={() => setConversationStrategy(conversation.id, s.value)}
                    className={cn(
                      'rounded-lg px-3 py-1 text-[12px] font-medium transition-all',
                      active
                        ? 'bg-[var(--bg-active)] text-[var(--text-primary)] shadow-xs'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
                    )}
                  >
                    {s.label}
                  </button>
                )
              })}
            </div>
          )}

          {/* Worktree Isolation toggle for Council groups */}
          {conversation.kind === 'group' && conversation.strategy === 'council' && (
            <button
              type="button"
              onClick={() =>
                updateConversation(conversation.id, {
                  worktreeIsolation: conversation.worktreeIsolation === false ? true : false
                })
              }
              title={
                conversation.worktreeIsolation !== false
                  ? 'Git worktree isolation ON — each parallel Council agent gets its own branch & checkout so edits never collide'
                  : 'Git worktree isolation OFF — click to isolate parallel Council edits in separate git worktrees'
              }
              className={cn(
                'inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11.5px] font-medium transition-colors',
                conversation.worktreeIsolation !== false
                  ? 'border-[var(--success)]/35 bg-[var(--success)]/10 text-[var(--success)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-input)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              )}
            >
              <GitBranch className="h-3.5 w-3.5" />
              <span className="hidden lg:inline">
                {conversation.worktreeIsolation !== false ? 'Worktrees' : 'Shared CWD'}
              </span>
            </button>
          )}

          {/* Workspace chip */}
          {workspace && (
            <button
              type="button"
              onClick={async () => {
                const api = await getApi()
                const picked = await api.pickDirectory(workspace)
                if (picked) updateConversation(conversation.id, { workspace: picked })
              }}
              title={`Workspace: ${workspace} (click to change)`}
              className="hidden max-w-[180px] items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 py-1.5 text-[12px] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-default)] hover:text-[var(--text-primary)] xl:inline-flex"
            >
              <Folder className="h-3 w-3 shrink-0 text-[var(--text-muted)]" />
              <span className="truncate font-mono">{shortPath(workspace)}</span>
            </button>
          )}

          {/* Direct Agent Profile button */}
          {conversation.kind === 'direct' && participants[0] && (
            <button
              type="button"
              onClick={() => openAgentStudio(participants[0])}
              title={`Edit ${participants[0].name}'s profile, model, and permissions`}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 py-1.5 text-[12px] font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-default)] hover:text-[var(--text-primary)]"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span>Profile</span>
            </button>
          )}
        </div>
      </div>

      {/* Messages Scroll Area */}
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="murmur-scroll relative flex-1 overflow-y-auto px-5 py-6"
      >
        <div
          className={cn(
            'mx-auto flex w-full flex-col gap-5',
            conversation.kind === 'group' && conversation.strategy === 'council'
              ? 'max-w-5xl'
              : 'max-w-4xl'
          )}
        >
          {messages.length === 0 ? (
            <div className="my-14 flex flex-col items-center text-center">
              <div className="mb-3">
                {conversation.kind === 'direct' && participants[0] ? (
                  <AgentAvatar
                    agent={participants[0]}
                    presence={presence[participants[0].id]}
                    size="lg"
                  />
                ) : (
                  <StackedAvatars agents={participants} presence={presence} max={4} size="sm" />
                )}
              </div>
              <h2 className="text-[15px] font-semibold text-[var(--text-primary)]">
                {conversation.kind === 'group'
                  ? `${conversation.title} is ready`
                  : `Say hello to ${participants[0]?.name ?? conversation.title}`}
              </h2>
              <p className="mt-1 max-w-sm text-[12.5px] text-[var(--text-muted)]">
                {conversation.kind === 'group'
                  ? conversation.strategy === 'council'
                    ? 'Every message triggers participants in parallel and displays their answers side-by-side.'
                    : conversation.strategy === 'relay'
                      ? 'Agents will respond in sequence, each reading the previous agent’s output.'
                      : 'Mention any agent with @handle to bring them into the thread.'
                  : participants[0]?.tagline ||
                    'Powered by your local CLI session — zero API keys.'}
              </p>
            </div>
          ) : (
            blocks.map((block) => {
              if (block.kind === 'council') {
                return (
                  <div
                    key={block.id}
                    className={cn(
                      'grid gap-4',
                      block.messages.length === 2
                        ? 'grid-cols-1 lg:grid-cols-2'
                        : 'grid-cols-1 xl:grid-cols-2 2xl:grid-cols-3'
                    )}
                  >
                    {block.messages.map((m) => {
                      const ag = m.agentId ? agentMap.get(m.agentId) : undefined
                      const rt = ag ? runtimeMap.get(ag.runtimeId) : undefined
                      return (
                        <MessageItem
                          key={m.id}
                          message={m}
                          agent={ag}
                          runtime={rt}
                          presence={ag ? presence[ag.id] : undefined}
                          allAgents={agents}
                          theme={resolvedTheme}
                          compact
                          onRetry={retryMessage}
                          onCancel={cancelRun}
                          onHandoff={handoffMessage}
                          onInspectLog={handleInspectLog}
                        />
                      )
                    })}
                  </div>
                )
              }

              const m = block.message
              const ag = m.agentId ? agentMap.get(m.agentId) : undefined
              const rt = ag ? runtimeMap.get(ag.runtimeId) : undefined
              return (
                <MessageItem
                  key={m.id}
                  message={m}
                  agent={ag}
                  runtime={rt}
                  presence={ag ? presence[ag.id] : undefined}
                  allAgents={agents}
                  theme={resolvedTheme}
                  onRetry={retryMessage}
                  onCancel={cancelRun}
                  onHandoff={handoffMessage}
                  onInspectLog={handleInspectLog}
                />
              )
            })
          )}
        </div>

        {/* Floating Jump to Latest button */}
        {showJumpButton && (
          <button
            type="button"
            onClick={() => scrollToBottom(true)}
            className="fixed bottom-24 left-1/2 z-20 inline-flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-[var(--border-default)] glass-modal px-3.5 py-1.5 text-[12px] font-medium text-[var(--text-primary)] shadow-md transition-transform hover:scale-105"
          >
            <ArrowDown className="h-3.5 w-3.5 text-[var(--accent)]" />
            <span>Jump to latest</span>
          </button>
        )}
      </div>

      {/* Single-bar Floating Composer */}
      <Composer conversation={conversation} participants={participants} messages={messages} />
    </main>
  )
}
