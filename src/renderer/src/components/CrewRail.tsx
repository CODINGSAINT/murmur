import { useMemo, useState } from 'react'
import {
  ArrowRightLeft,
  AtSign,
  Brain,
  CalendarClock,
  Clapperboard,
  Columns3,
  Mic,
  Pencil,
  Pin,
  Plug,
  Plus,
  Search,
  Trash2,
  Users,
  X
} from 'lucide-react'
import type { Conversation, GroupStrategy } from '../../../shared/types'
import { useMurmurStore, type ActiveView } from '../store/useMurmurStore'
import { AgentAvatar } from './Avatar'
import { cn } from '../lib/utils'

function StrategyIcon({ strategy }: { strategy: GroupStrategy }): React.JSX.Element {
  switch (strategy) {
    case 'council':
      return <Columns3 className="h-3 w-3 text-[var(--text-faint)]" />
    case 'relay':
      return <ArrowRightLeft className="h-3 w-3 text-[var(--text-faint)]" />
    default:
      return <AtSign className="h-3 w-3 text-[var(--text-faint)]" />
  }
}

export function CrewRail(): React.JSX.Element {
  const appInfo = useMurmurStore((s) => s.appInfo)
  const agents = useMurmurStore((s) => s.agents)
  const runtimes = useMurmurStore((s) => s.runtimes)
  const presence = useMurmurStore((s) => s.presence)
  const conversations = useMurmurStore((s) => s.conversations)
  const activeId = useMurmurStore((s) => s.activeConversationId)
  const activeView = useMurmurStore((s) => s.activeView)
  const mcpServer = useMurmurStore((s) => s.mcpServer)
  const brainSummary = useMurmurStore((s) => s.brainSummary)
  const railCollapsed = useMurmurStore((s) => s.railCollapsed)
  const railWidth = useMurmurStore((s) => s.railWidth)
  const searchQuery = useMurmurStore((s) => s.searchQuery)

  const selectConversation = useMurmurStore((s) => s.selectConversation)
  const setActiveView = useMurmurStore((s) => s.setActiveView)
  const setSearchQuery = useMurmurStore((s) => s.setSearchQuery)
  const setCommandPaletteOpen = useMurmurStore((s) => s.setCommandPaletteOpen)
  const openOrCreateDirectChat = useMurmurStore((s) => s.openOrCreateDirectChat)
  const openAgentStudio = useMurmurStore((s) => s.openAgentStudio)
  const setNewGroupOpen = useMurmurStore((s) => s.setNewGroupOpen)
  const updateConversation = useMurmurStore((s) => s.updateConversation)
  const deleteConversation = useMurmurStore((s) => s.deleteConversation)

  const [hoveredConvId, setHoveredConvId] = useState<string | null>(null)
  const isMac = appInfo?.platform === 'darwin'

  const agentMap = useMemo(() => new Map(agents.map((a) => [a.id, a])), [agents])
  const runtimeMap = useMemo(() => new Map(runtimes.map((r) => [r.id, r])), [runtimes])

  const filteredAgents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    if (!q) return agents
    return agents.filter((a) => {
      const rt = runtimeMap.get(a.runtimeId)?.name ?? a.runtimeId
      return (
        a.name.toLowerCase().includes(q) ||
        a.handle.toLowerCase().includes(q) ||
        rt.toLowerCase().includes(q)
      )
    })
  }, [agents, searchQuery, runtimeMap])

  const filteredConversations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    const list = conversations.filter((c) => {
      if (!q) return true
      if (c.title.toLowerCase().includes(q)) return true
      if (c.lastMessagePreview?.toLowerCase().includes(q)) return true
      return c.agentIds.some((id) => {
        const a = agentMap.get(id)
        return a?.name.toLowerCase().includes(q) || a?.handle.toLowerCase().includes(q)
      })
    })
    return list.sort((a, b) => {
      if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1
      return b.updatedAt - a.updatedAt
    })
  }, [conversations, searchQuery, agentMap])

  const studioItems: {
    kind: Exclude<ActiveView['kind'], 'chat'>
    label: string
    icon: React.JSX.Element
    badge?: React.JSX.Element
    dot?: boolean
  }[] = [
    {
      kind: 'postpilot',
      label: 'PostPilot',
      icon: <CalendarClock className="h-3.5 w-3.5" />
    },
    {
      kind: 'production',
      label: 'Production Desk',
      icon: <Clapperboard className="h-3.5 w-3.5" />
    },
    {
      kind: 'narration',
      label: 'Narration Studio',
      icon: <Mic className="h-3.5 w-3.5" />
    },
    {
      kind: 'mcp',
      label: 'MCP Hub',
      icon: <Plug className="h-3.5 w-3.5" />,
      dot: Boolean(mcpServer?.running)
    },
    {
      kind: 'brain',
      label: 'Shared Brain',
      icon: <Brain className="h-3.5 w-3.5" />,
      dot: Boolean(brainSummary?.accessible),
      badge: brainSummary?.accessible ? (
        <span className="rounded-md bg-[var(--bg-hover)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-muted)]">
          {brainSummary.noteCount}
        </span>
      ) : undefined
    }
  ]

  if (railCollapsed) {
    return (
      <aside
        aria-label="Crew sidebar"
        className="relative z-10 flex w-[68px] shrink-0 flex-col items-center gap-3 border-r border-[var(--border-subtle)] glass-surface py-3"
      >
        {/* Agents */}
        <div className="flex flex-col items-center gap-2.5">
          {agents.map((agent) => (
            <button
              key={agent.id}
              type="button"
              onClick={() => openOrCreateDirectChat(agent.id)}
              onContextMenu={(e) => {
                e.preventDefault()
                openAgentStudio(agent)
              }}
              title={`${agent.name} (${runtimeMap.get(agent.runtimeId)?.name ?? agent.runtimeId}) — Click to chat, right-click to edit`}
              className="rounded-full transition-transform hover:scale-105"
            >
              <AgentAvatar agent={agent} presence={presence[agent.id]} size="md" />
            </button>
          ))}
          <button
            type="button"
            onClick={() => openAgentStudio()}
            title="New agent"
            aria-label="Create agent"
            className="flex h-9 w-9 items-center justify-center rounded-full border border-dashed border-[var(--border-default)] text-[var(--text-muted)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
          >
            <Plus className="h-4 w-4" />
          </button>
        </div>

        <div className="h-px w-8 bg-[var(--border-subtle)]" />

        {/* Chats quick icons */}
        <div className="murmur-scroll flex flex-1 flex-col items-center gap-2 overflow-y-auto py-1">
          {conversations.slice(0, 6).map((conv) => {
            const isSelected = activeView.kind === 'chat' && conv.id === activeId
            return (
              <button
                key={conv.id}
                type="button"
                onClick={() => selectConversation(conv.id)}
                title={conv.title}
                className={cn(
                  'relative flex h-9 w-9 items-center justify-center rounded-xl border text-[11.5px] font-semibold transition-all',
                  isSelected
                    ? 'border-[var(--border-strong)] bg-[var(--bg-active)] text-[var(--text-primary)]'
                    : 'border-transparent bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:border-[var(--border-default)]'
                )}
              >
                {conv.title.slice(0, 2).toUpperCase()}
                {Boolean(conv.unread) && (
                  <span className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--accent-strong)] px-1 text-[9px] font-semibold text-white">
                    {conv.unread}
                  </span>
                )}
              </button>
            )
          })}
          <button
            type="button"
            onClick={() => setNewGroupOpen(true)}
            title="New group chat"
            aria-label="New group chat"
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-dashed border-[var(--border-default)] text-[var(--text-muted)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
          >
            <Users className="h-4 w-4" />
          </button>
        </div>

        <div className="h-px w-8 bg-[var(--border-subtle)]" />

        {/* Studio compact icons */}
        <div className="flex flex-col items-center gap-1.5">
          {studioItems.map((item) => {
            const selected = activeView.kind === item.kind
            return (
              <button
                key={item.kind}
                type="button"
                onClick={() => setActiveView({ kind: item.kind })}
                title={item.label}
                aria-label={item.label}
                className={cn(
                  'relative flex h-9 w-9 items-center justify-center rounded-xl border transition-all',
                  selected
                    ? 'border-[var(--border-strong)] bg-[var(--bg-active)] text-[var(--text-primary)]'
                    : 'border-transparent text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                )}
              >
                {item.icon}
                {item.dot && (
                  <span className="absolute top-1 right-1 h-1.5 w-1.5 rounded-full bg-[var(--success)]" />
                )}
              </button>
            )
          })}
        </div>
      </aside>
    )
  }

  const renderConversationRow = (conv: Conversation): React.JSX.Element => {
    const isSelected = activeView.kind === 'chat' && conv.id === activeId
    const isHovered = hoveredConvId === conv.id

    return (
      <div
        key={conv.id}
        onMouseEnter={() => setHoveredConvId(conv.id)}
        onMouseLeave={() => setHoveredConvId(null)}
        className="group relative"
      >
        <button
          type="button"
          onClick={() => selectConversation(conv.id)}
          className={cn(
            'flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition-all',
            isSelected
              ? 'border-[var(--border-strong)] bg-[var(--bg-active)] text-[var(--text-primary)] shadow-xs'
              : 'border-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
          )}
        >
          <span className="truncate text-[13px] font-medium">{conv.title}</span>

          {!isHovered && (
            <div className="flex shrink-0 items-center gap-1.5">
              {conv.unread ? (
                <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-md bg-[var(--bg-active)] px-1.5 text-[11px] font-medium text-[var(--text-secondary)]">
                  {conv.unread}
                </span>
              ) : conv.kind === 'group' ? (
                <StrategyIcon strategy={conv.strategy} />
              ) : null}
            </div>
          )}
        </button>

        {isHovered && (
          <div className="absolute top-1/2 right-1.5 flex -translate-y-1/2 items-center gap-0.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated-solid)] p-0.5 shadow-sm">
            <button
              type="button"
              title={conv.pinned ? 'Unpin' : 'Pin conversation'}
              onClick={(e) => {
                e.stopPropagation()
                updateConversation(conv.id, { pinned: !conv.pinned })
              }}
              className={cn(
                'rounded-md p-1 transition-colors hover:bg-[var(--bg-hover)]',
                conv.pinned ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'
              )}
            >
              <Pin className="h-3 w-3" />
            </button>
            <button
              type="button"
              title="Delete conversation"
              onClick={(e) => {
                e.stopPropagation()
                deleteConversation(conv.id)
              }}
              className="rounded-md p-1 text-[var(--text-muted)] transition-colors hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
            >
              <Trash2 className="h-3 w-3" />
            </button>
          </div>
        )}
      </div>
    )
  }

  return (
    <aside
      aria-label="Crew sidebar"
      style={{ width: railWidth }}
      className="relative z-10 flex shrink-0 flex-col border-r border-[var(--border-subtle)] glass-surface"
    >
      {/* Top Search Input with Ctrl+K pill */}
      <div className="px-3 pt-3 pb-2">
        <div className="relative flex items-center">
          <Search className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-[var(--text-muted)]" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search..."
            aria-label="Search crew and chats"
            className="h-9 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] pr-14 pl-8.5 text-[12.5px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] transition-colors focus:border-[var(--border-strong)] focus:outline-none"
          />
          {searchQuery ? (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              className="absolute right-2.5 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setCommandPaletteOpen(true)}
              title="Open Command Palette"
              className="absolute right-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-hover)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-muted)] transition-colors hover:border-[var(--border-default)] hover:text-[var(--text-primary)]"
            >
              {isMac ? '⌘K' : 'Ctrl+K'}
            </button>
          )}
        </div>
      </div>

      {/* Scrollable Sections: CREW, CHATS, STUDIO */}
      <div className="murmur-scroll flex-1 space-y-5 overflow-y-auto px-3 py-2">
        {/* CREW Section — Vertical List */}
        <section>
          <div className="mb-2 flex items-center justify-between px-1">
            <span className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[var(--text-muted)]">
              CREW
            </span>
            <button
              type="button"
              onClick={() => openAgentStudio()}
              title="Add new agent"
              aria-label="Add new agent"
              className="flex h-5 w-5 items-center justify-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="space-y-1">
            {filteredAgents.map((agent) => {
              const p = presence[agent.id] ?? 'idle'
              const runtimeName = runtimeMap.get(agent.runtimeId)?.name ?? agent.runtimeId
              const isDirectActive =
                activeView.kind === 'chat' &&
                conversations.some(
                  (c) => c.id === activeId && c.kind === 'direct' && c.agentIds[0] === agent.id
                )

              return (
                <div key={agent.id} className="group relative">
                  <button
                    type="button"
                    onClick={() => openOrCreateDirectChat(agent.id)}
                    onContextMenu={(e) => {
                      e.preventDefault()
                      openAgentStudio(agent)
                    }}
                    className={cn(
                      'flex w-full items-center gap-3 rounded-xl border px-2 py-1.5 text-left transition-all',
                      isDirectActive
                        ? 'border-[var(--border-strong)] bg-[var(--bg-active)]'
                        : 'border-transparent hover:bg-[var(--bg-hover)]'
                    )}
                  >
                    <AgentAvatar agent={agent} presence={p} size="md" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13px] font-semibold leading-tight text-[var(--text-primary)]">
                        {agent.name}
                      </div>
                      <div className="mt-0.5 truncate text-[11.5px] leading-tight text-[var(--text-muted)]">
                        {runtimeName}
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation()
                      openAgentStudio(agent)
                    }}
                    title={`Edit ${agent.name}'s profile`}
                    aria-label={`Edit ${agent.name}`}
                    className="absolute top-1/2 right-2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated-solid)] text-[var(--text-muted)] opacity-0 shadow-xs transition-opacity group-hover:opacity-100 hover:border-[var(--border-default)] hover:text-[var(--text-primary)]"
                  >
                    <Pencil className="h-3 w-3" />
                  </button>
                </div>
              )
            })}
          </div>
        </section>

        {/* CHATS Section */}
        <section>
          <div className="mb-1.5 flex items-center justify-between px-1">
            <span className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[var(--text-muted)]">
              CHATS
            </span>
            <button
              type="button"
              onClick={() => setNewGroupOpen(true)}
              title="New group chat"
              aria-label="New group chat"
              className="flex h-5 w-5 items-center justify-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="space-y-0.5">
            {filteredConversations.map(renderConversationRow)}
            {filteredConversations.length === 0 && (
              <div className="px-2 py-4 text-center text-[12px] text-[var(--text-muted)]">
                {searchQuery ? 'No matching chats' : 'No chats yet'}
              </div>
            )}
          </div>
        </section>

        {/* STUDIO Section */}
        <section className="pb-2">
          <div className="mb-1.5 flex items-center justify-between px-1">
            <span className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[var(--text-muted)]">
              STUDIO
            </span>
          </div>

          <div className="space-y-0.5">
            {studioItems.map((item) => {
              const isSelected = activeView.kind === item.kind
              return (
                <button
                  key={item.kind}
                  type="button"
                  onClick={() => setActiveView({ kind: item.kind })}
                  className={cn(
                    'flex w-full items-center gap-2.5 rounded-xl border px-3 py-2 text-left transition-all',
                    isSelected
                      ? 'border-[var(--border-strong)] bg-[var(--bg-active)] text-[var(--text-primary)] shadow-xs'
                      : 'border-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                  )}
                >
                  <span className={cn('shrink-0', isSelected ? 'text-[var(--text-primary)]' : 'text-[var(--text-muted)]')}>
                    {item.icon}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-[13px] font-medium">{item.label}</span>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {item.badge}
                    {item.dot && (
                      <span className="h-2 w-2 rounded-full bg-[var(--success)]" />
                    )}
                  </div>
                </button>
              )
            })}
          </div>
        </section>
      </div>
    </aside>
  )
}
