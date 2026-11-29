import { memo, useState } from 'react'
import {
  AlertTriangle,
  ArrowRightLeft,
  Brain,
  Check,
  ChevronRight,
  Copy,
  GitBranch,
  GitMerge,
  KeyRound,
  Loader2,
  RefreshCw,
  Square,
  TerminalSquare,
  Trash2
} from 'lucide-react'
import { motion } from 'motion/react'
import type { Agent, AgentPresence, Message, RuntimeInfo } from '../../../shared/types'
import { AgentAvatar } from './Avatar'
import { MarkdownContent } from './MarkdownContent'
import { cn, formatCost, formatDuration } from '../lib/utils'
import { getApi } from '../lib/api'

interface MessageItemProps {
  message: Message
  agent?: Agent
  runtime?: RuntimeInfo
  presence?: AgentPresence
  allAgents: Agent[]
  theme: 'dark' | 'light'
  compact?: boolean
  onRetry: (messageId: string) => void
  onCancel: (messageId: string) => void
  onHandoff: (fromMessageId: string, toAgentId: string, note?: string) => void
  onInspectLog: (messageId: string) => void
}

function renderUserTextWithMentions(text: string): React.ReactNode {
  const parts = text.split(/(@[a-z0-9-_]+)/gi)
  return parts.map((part, idx) =>
    /^@[a-z0-9-_]+$/i.test(part) ? (
      <span
        key={idx}
        className="rounded-md bg-[var(--accent-soft)] px-1.5 py-0.5 font-medium text-[var(--accent)]"
      >
        {part}
      </span>
    ) : (
      <span key={idx}>{part}</span>
    )
  )
}

export const MessageItem = memo(function MessageItem({
  message,
  agent,
  runtime,
  presence,
  allAgents,
  theme,
  compact = false,
  onRetry,
  onCancel,
  onHandoff,
  onInspectLog
}: MessageItemProps) {
  const [thinkingOpen, setThinkingOpen] = useState(false)
  const [copied, setCopied] = useState(false)
  const [handoffOpen, setHandoffOpen] = useState(false)
  const [handoffNote, setHandoffNote] = useState('')
  const [wtBusy, setWtBusy] = useState(false)
  const [wtDiff, setWtDiff] = useState<{ files: string[]; diff: string } | null>(null)
  const [wtNotice, setWtNotice] = useState<string | null>(null)

  // System banner (e.g. handoff)
  if (message.role === 'system') {
    return (
      <div className="my-1 flex justify-center">
        <div className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1 text-[11.5px] text-[var(--text-secondary)]">
          <ArrowRightLeft className="h-3 w-3 text-[var(--accent)]" />
          <span>{message.text}</span>
        </div>
      </div>
    )
  }

  // User message bubble — right-aligned soft frosted card
  if (message.role === 'user') {
    return (
      <motion.div
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.16, ease: 'easeOut' }}
        className="flex justify-end"
      >
        <div
          className="max-w-[78%] rounded-2xl border px-4 py-2.5 text-[13.5px] leading-relaxed text-[var(--text-primary)] shadow-sm select-text"
          style={{
            background: 'var(--bg-bubble-user)',
            borderColor: 'var(--border-user-bubble)'
          }}
        >
          <div className="whitespace-pre-wrap break-words">
            {renderUserTextWithMentions(message.text)}
          </div>
        </div>
      </motion.div>
    )
  }

  // Agent card (spacious frosted glass card for both council & direct views)
  const isRunning = message.status === 'queued' || message.status === 'streaming'
  const otherAgents = allAgents.filter((a) => a.id !== message.agentId)
  const handoffSource = message.handoffFrom
    ? allAgents.find((a) => a.id === message.handoffFrom?.agentId)
    : undefined
  const costLabel = formatCost(message.usage)
  const latestTool = message.tools[message.tools.length - 1]
  const runtimeColor = runtime?.color ?? agent?.color ?? '#818cf8'

  const handleCopy = (): void => {
    navigator.clipboard.writeText(message.text || message.error?.message || '').catch(() => {})
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2, ease: 'easeOut' }}
      className={cn(
        'group relative flex min-w-0 flex-col rounded-2xl border border-[var(--border-default)] glass-card transition-colors',
        compact ? 'p-5' : 'p-5'
      )}
    >
      {/* Single-row card header */}
      <div className="mb-3.5 flex items-center gap-2.5 border-b border-[var(--border-subtle)] pb-3">
        <AgentAvatar
          agent={agent}
          presence={isRunning ? (presence ?? 'working') : 'idle'}
          size="sm"
          glowRing
        />

        <span className="truncate text-[13.5px] font-semibold text-[var(--text-primary)]">
          {agent?.name ?? 'Agent'}
        </span>

        {runtime && (
          <span
            className="shrink-0 rounded-md px-2 py-0.5 text-[11px] font-medium"
            style={{
              backgroundColor: `${runtimeColor}20`,
              color: runtimeColor
            }}
          >
            {runtime.name}
          </span>
        )}

        {handoffSource && (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-[var(--accent-soft)] px-1.5 py-0.5 text-[10.5px] text-[var(--accent)]">
            <ArrowRightLeft className="h-2.5 w-2.5" />
            @{handoffSource.handle}
          </span>
        )}

        {/* Right-aligned latest tool pill (clicks to inspect in Live Activity) */}
        <div className="ml-auto flex shrink-0 items-center gap-2">
          {latestTool ? (
            <button
              type="button"
              onClick={() => onInspectLog(message.id)}
              title="Inspect tool calls in Live Activity"
              className="inline-flex max-w-[180px] items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1 text-[11.5px] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-default)] hover:text-[var(--text-primary)]"
            >
              <span className="truncate">{latestTool.title}</span>
              {latestTool.status === 'running' ? (
                <Loader2 className="h-3 w-3 shrink-0 animate-spin text-[var(--accent)]" />
              ) : latestTool.status === 'error' ? (
                <AlertTriangle className="h-3 w-3 shrink-0 text-[var(--danger)]" />
              ) : (
                <Check className="h-3 w-3 shrink-0 text-[var(--success)]" />
              )}
            </button>
          ) : isRunning ? (
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--accent)]">
              <Loader2 className="h-3 w-3 animate-spin" />
              {message.status === 'queued' ? 'Queued' : 'Streaming'}
            </span>
          ) : (
            <span className="font-mono text-[11px] text-[var(--text-muted)]">
              {message.startedAt && message.finishedAt
                ? formatDuration(message.startedAt, message.finishedAt)
                : ''}
              {costLabel ? ` · ${costLabel}` : ''}
            </span>
          )}
        </div>
      </div>

      {/* Collapsible Thinking block */}
      {message.thinking && (
        <div className="mb-3">
          <button
            type="button"
            onClick={() => setThinkingOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-md px-1.5 py-0.5 text-[11.5px] text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-secondary)]"
          >
            <ChevronRight
              className={cn(
                'h-3 w-3 transition-transform duration-150',
                thinkingOpen && 'rotate-90'
              )}
            />
            <Brain className={cn('h-3.5 w-3.5', isRunning && 'animate-pulse text-[var(--accent)]')} />
            <span>{isRunning ? 'Thinking…' : 'Thought process'}</span>
          </button>
          {thinkingOpen && (
            <div className="mt-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-hover)] px-3 py-2 text-[12px] leading-relaxed text-[var(--text-secondary)] italic select-text">
              {message.thinking}
            </div>
          )}
        </div>
      )}

      {/* Queued / Thinking Skeleton when no text yet */}
      {isRunning && !message.text && (
        <div className="my-2 max-w-md space-y-2.5">
          <div className="skeleton-shimmer h-3 w-4/5 rounded-full" />
          <div className="skeleton-shimmer h-3 w-3/5 rounded-full" />
        </div>
      )}

      {/* Markdown body */}
      {message.text && <MarkdownContent content={message.text} theme={theme} />}

      {/* Cancelled badge */}
      {message.status === 'cancelled' && (
        <div className="mt-3 inline-flex w-fit items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-hover)] px-2.5 py-1 text-[11.5px] text-[var(--text-muted)]">
          <Square className="h-3 w-3" />
          <span>Generation stopped</span>
        </div>
      )}

      {/* Friendly Error Card */}
      {message.status === 'error' && message.error && (
        <div className="mt-2 overflow-hidden rounded-xl border border-[var(--danger)]/30 bg-[var(--danger-soft)] p-3.5">
          <div className="flex items-start gap-2.5">
            {message.error.kind === 'auth' ? (
              <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-[var(--danger)]" />
            ) : (
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--danger)]" />
            )}
            <div className="min-w-0 flex-1">
              <div className="text-[12.5px] font-semibold text-[var(--text-primary)]">
                {message.error.kind === 'auth'
                  ? 'Authentication required'
                  : message.error.kind === 'rate-limit'
                    ? 'Rate limit reached'
                    : message.error.kind === 'not-found'
                      ? 'CLI not found'
                      : message.error.kind === 'timeout'
                        ? 'Run timed out'
                        : 'Agent run failed'}
              </div>
              <p className="mt-1 text-[12.5px] text-[var(--text-secondary)] select-text">
                {message.error.message}
              </p>
              {message.error.hint && (
                <p className="mt-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-code)] px-2.5 py-1.5 font-mono text-[11.5px] text-[var(--text-primary)] select-text">
                  {message.error.hint}
                </p>
              )}
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => onRetry(message.id)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-elevated-solid)] px-2.5 py-1.5 text-[12px] font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-active)]"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Retry</span>
                </button>
                {otherAgents.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setHandoffOpen((v) => !v)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-soft)] px-2.5 py-1.5 text-[12px] font-medium text-[var(--accent)] transition-colors hover:brightness-110"
                  >
                    <ArrowRightLeft className="h-3.5 w-3.5" />
                    <span>Hand off to…</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onInspectLog(message.id)}
                  className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-[12px] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                >
                  <TerminalSquare className="h-3.5 w-3.5" />
                  <span>View log</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Isolated Git Worktree Bar (Council parallel edits) */}
      {message.worktree && (
        <div className="mt-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 py-2 text-[11.5px]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-[var(--text-secondary)]">
              <GitBranch className="h-3.5 w-3.5 text-[var(--success)]" />
              <span className="font-mono text-[11px]">{message.worktree.branch}</span>
              {message.worktree.merged ? (
                <span className="rounded-md bg-[var(--success)]/15 px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--success)]">
                  Merged
                </span>
              ) : message.worktree.cleaned ? (
                <span className="text-[10.5px] text-[var(--text-muted)]">No file changes (cleaned)</span>
              ) : (
                <span className="rounded-md bg-[var(--accent-soft)] px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--accent)]">
                  {message.worktree.changedFiles ?? 0} file{(message.worktree.changedFiles ?? 0) === 1 ? '' : 's'} changed
                </span>
              )}
            </div>

            {!message.worktree.cleaned && !message.worktree.merged && (message.worktree.changedFiles ?? 0) > 0 && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={wtBusy}
                  onClick={async () => {
                    if (wtDiff) {
                      setWtDiff(null)
                      return
                    }
                    setWtBusy(true)
                    try {
                      const api = await getApi()
                      setWtDiff(await api.worktreeDiff(message.worktree!.path))
                    } finally {
                      setWtBusy(false)
                    }
                  }}
                  className="rounded-lg border border-[var(--border-subtle)] px-2 py-1 text-[11px] text-[var(--text-secondary)] hover:border-[var(--border-default)] hover:text-[var(--text-primary)]"
                >
                  {wtDiff ? 'Hide diff' : 'Diff'}
                </button>
                <button
                  type="button"
                  disabled={wtBusy}
                  onClick={async () => {
                    setWtBusy(true)
                    setWtNotice(null)
                    try {
                      const api = await getApi()
                      const res = await api.worktreeMerge(message.conversationId, message.id)
                      setWtNotice(res.message)
                      if (res.ok) setWtDiff(null)
                    } finally {
                      setWtBusy(false)
                    }
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-[var(--success)]/15 px-2 py-1 text-[11px] font-medium text-[var(--success)] hover:bg-[var(--success)]/25"
                >
                  <GitMerge className="h-3 w-3" />
                  <span>Merge</span>
                </button>
                <button
                  type="button"
                  disabled={wtBusy}
                  onClick={async () => {
                    setWtBusy(true)
                    try {
                      const api = await getApi()
                      await api.worktreeDiscard(message.conversationId, message.id)
                      setWtDiff(null)
                    } finally {
                      setWtBusy(false)
                    }
                  }}
                  title="Discard temporary worktree"
                  className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] text-[var(--text-muted)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            )}
          </div>

          {wtNotice && (
            <div className="mt-1.5 text-[11px] text-[var(--text-secondary)]">{wtNotice}</div>
          )}

          {wtDiff && (
            <pre className="murmur-scroll mt-2 max-h-56 overflow-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-code)] p-2.5 font-mono text-[11px] leading-relaxed text-[var(--text-secondary)]">
              {wtDiff.diff || wtDiff.files.join('\n') || 'No diff available.'}
            </pre>
          )}
        </div>
      )}

      {/* Subtle hover action bar */}
      <div
        className={cn(
          'mt-3 flex items-center gap-1 pt-1 transition-opacity duration-150',
          isRunning || handoffOpen ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 focus-within:opacity-100'
        )}
      >
        {isRunning ? (
          <button
            type="button"
            onClick={() => onCancel(message.id)}
            className="inline-flex items-center gap-1 rounded-lg border border-[var(--danger)]/35 bg-[var(--danger-soft)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--danger)] hover:brightness-110"
          >
            <Square className="h-3 w-3 fill-current" />
            <span>Stop</span>
          </button>
        ) : (
          <>
            <button
              type="button"
              onClick={handleCopy}
              title="Copy message"
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11.5px] text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              {copied ? <Check className="h-3 w-3 text-[var(--success)]" /> : <Copy className="h-3 w-3" />}
              <span>{copied ? 'Copied' : 'Copy'}</span>
            </button>

            <button
              type="button"
              onClick={() => onRetry(message.id)}
              title="Retry this response"
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11.5px] text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <RefreshCw className="h-3 w-3" />
              <span>Retry</span>
            </button>

            {otherAgents.length > 0 && (
              <button
                type="button"
                onClick={() => setHandoffOpen((v) => !v)}
                title="Hand off to another agent"
                className={cn(
                  'inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11.5px] transition-colors',
                  handoffOpen
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                )}
              >
                <ArrowRightLeft className="h-3 w-3" />
                <span>Hand off</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => onInspectLog(message.id)}
              title="Inspect tool timeline & raw CLI log"
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11.5px] text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <TerminalSquare className="h-3 w-3" />
              <span>Activity</span>
            </button>
          </>
        )}
      </div>

      {/* Inline Handoff Agent Picker Popover */}
      {handoffOpen && otherAgents.length > 0 && (
        <div className="mt-2 max-w-sm rounded-xl border border-[var(--border-default)] glass-elevated p-2.5 shadow-md">
          <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            Hand off context & logs to
          </div>
          <input
            type="text"
            value={handoffNote}
            onChange={(e) => setHandoffNote(e.target.value)}
            placeholder="Optional note…"
            className="mb-2 h-7 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
          />
          <div className="grid grid-cols-1 gap-1">
            {otherAgents.map((target) => (
              <button
                key={target.id}
                type="button"
                onClick={() => {
                  onHandoff(message.id, target.id, handoffNote.trim() || undefined)
                  setHandoffOpen(false)
                  setHandoffNote('')
                }}
                className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-[var(--bg-active)]"
              >
                <AgentAvatar agent={target} size="xs" glowRing={false} />
                <div className="min-w-0 flex-1 text-[12.5px] font-medium text-[var(--text-primary)]">
                  {target.name}{' '}
                  <span className="font-mono text-[11px] text-[var(--text-muted)]">
                    @{target.handle}
                  </span>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}
    </motion.div>
  )
})
