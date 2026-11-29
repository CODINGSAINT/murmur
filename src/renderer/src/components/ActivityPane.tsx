import { useEffect, useMemo, useRef, useState } from 'react'
import { AlertCircle, Check, Copy, Loader2, Terminal, X } from 'lucide-react'
import type { Message, ToolCall } from '../../../shared/types'
import { useMurmurStore, type LogEntry } from '../store/useMurmurStore'
import { cn, formatDuration } from '../lib/utils'

const EMPTY_MESSAGES: Message[] = []
const EMPTY_LOGS: LogEntry[] = []

function TimelineItem({
  tool,
  isLast
}: {
  tool: ToolCall
  isLast: boolean
}): React.JSX.Element {
  const [expanded, setExpanded] = useState(false)
  const duration = formatDuration(tool.startedAt, tool.finishedAt)

  return (
    <div className="relative flex gap-3">
      {/* Vertical connecting line */}
      {!isLast && (
        <span
          aria-hidden="true"
          className="absolute top-6 bottom-0 left-[11px] w-px bg-[var(--border-default)]"
        />
      )}

      {/* Status circle */}
      <div className="relative z-10 mt-0.5 flex h-[22px] w-[22px] shrink-0 items-center justify-center">
        {tool.status === 'running' ? (
          <span className="flex h-[22px] w-[22px] items-center justify-center rounded-full bg-[var(--accent-soft)] text-[var(--accent)]">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          </span>
        ) : tool.status === 'error' ? (
          <span className="flex h-[22px] w-[22px] items-center justify-center rounded-full bg-[var(--danger-soft)] text-[var(--danger)]">
            <AlertCircle className="h-3.5 w-3.5" />
          </span>
        ) : (
          <span className="flex h-[22px] w-[22px] items-center justify-center rounded-full bg-[var(--success)] text-[#062418] shadow-xs">
            <Check className="h-3.5 w-3.5 stroke-[2.8]" />
          </span>
        )}
      </div>

      {/* Content */}
      <div className={cn('min-w-0 flex-1', !isLast && 'pb-5')}>
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="group w-full text-left"
        >
          <div className="truncate text-[13px] font-medium text-[var(--text-primary)] transition-colors group-hover:text-[var(--accent)]">
            {tool.title}
          </div>
          <div className="mt-0.5 font-mono text-[11.5px] text-[var(--text-muted)]">
            {tool.status === 'running' ? 'running…' : duration}
          </div>
        </button>

        {expanded && (tool.input || tool.output) && (
          <div className="mt-2 space-y-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-code)] p-2.5 font-mono text-[11px] leading-relaxed select-text">
            {tool.input && (
              <div>
                <div className="mb-0.5 text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                  Input
                </div>
                <pre className="murmur-scroll m-0 max-h-28 overflow-auto whitespace-pre-wrap break-all text-[var(--text-secondary)]">
                  {tool.input}
                </pre>
              </div>
            )}
            {tool.output && (
              <div>
                <div className="mb-0.5 text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                  Output
                </div>
                <pre className="murmur-scroll m-0 max-h-36 overflow-auto whitespace-pre-wrap break-all text-[var(--text-primary)]">
                  {tool.output}
                </pre>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

export function ActivityPane(): React.JSX.Element | null {
  const activityOpen = useMurmurStore((s) => s.activityOpen)
  const activityWidth = useMurmurStore((s) => s.activityWidth)
  const setActivityOpen = useMurmurStore((s) => s.setActivityOpen)
  const activeConvId = useMurmurStore((s) => s.activeConversationId)
  const selectedRunId = useMurmurStore((s) => s.selectedRunMessageId)
  const setSelectedRunId = useMurmurStore((s) => s.setSelectedRunMessageId)
  const agents = useMurmurStore((s) => s.agents)
  const messages = useMurmurStore(
    (s) => (activeConvId ? s.messagesByConv[activeConvId] : undefined) ?? EMPTY_MESSAGES
  )
  const logsByMessage = useMurmurStore((s) => s.logsByMessage)
  const loadRunLog = useMurmurStore((s) => s.loadRunLog)

  const [copiedLog, setCopiedLog] = useState(false)
  const logEndRef = useRef<HTMLDivElement | null>(null)

  const agentMessages = useMemo(
    () => messages.filter((m) => m.role === 'agent').reverse(),
    [messages]
  )

  const selectedMessage = useMemo(() => {
    if (selectedRunId) {
      const found = agentMessages.find((m) => m.id === selectedRunId)
      if (found) return found
    }
    // Prefer the latest agent message that has tools, or fallback to newest
    return agentMessages.find((m) => m.tools.length > 0) ?? agentMessages[0] ?? null
  }, [agentMessages, selectedRunId])

  const logs = selectedMessage ? (logsByMessage[selectedMessage.id] ?? EMPTY_LOGS) : EMPTY_LOGS

  useEffect(() => {
    if (activityOpen && selectedMessage && !logsByMessage[selectedMessage.id]) {
      loadRunLog(selectedMessage.id)
    }
  }, [activityOpen, selectedMessage?.id, logsByMessage, loadRunLog])

  useEffect(() => {
    logEndRef.current?.scrollIntoView({ block: 'end' })
  }, [logs.length])

  if (!activityOpen) return null

  const totalDuration = selectedMessage
    ? formatDuration(selectedMessage.startedAt, selectedMessage.finishedAt)
    : null

  const handleCopyLog = (): void => {
    const raw = logs.map((l) => l.line).join('\n')
    navigator.clipboard.writeText(raw).catch(() => {})
    setCopiedLog(true)
    setTimeout(() => setCopiedLog(false), 1500)
  }

  return (
    <aside
      aria-label="Live Activity"
      style={{ width: activityWidth }}
      className="relative z-10 flex shrink-0 flex-col border-l border-[var(--border-subtle)] glass-surface"
    >
      {/* Header */}
      <div className="flex shrink-0 items-center justify-between gap-2 px-4 pt-4 pb-3">
        <span className="text-[14px] font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
          Live Activity
        </span>

        <div className="flex items-center gap-2">
          {totalDuration && totalDuration !== '—' && (
            <span className="rounded-lg bg-[var(--success-soft)] px-2.5 py-0.5 font-mono text-[11.5px] font-medium text-[var(--success)]">
              {totalDuration}
            </span>
          )}
          <button
            type="button"
            onClick={() => setActivityOpen(false)}
            aria-label="Close Live Activity"
            className="flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Compact run picker when multiple runs exist */}
      {agentMessages.length > 1 && selectedMessage && (
        <div className="px-4 pb-3">
          <select
            aria-label="Select agent run"
            value={selectedMessage.id}
            onChange={(e) => setSelectedRunId(e.target.value)}
            className="h-8 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 text-[12px] text-[var(--text-secondary)] focus:border-[var(--border-strong)] focus:outline-none"
          >
            {agentMessages.map((m, idx) => {
              const ag = agents.find((a) => a.id === m.agentId)
              return (
                <option key={m.id} value={m.id}>
                  {ag?.name ?? 'Agent'} · Run #{agentMessages.length - idx} ({m.tools.length} steps)
                </option>
              )
            })}
          </select>
        </div>
      )}

      {!selectedMessage ? (
        <div className="flex flex-1 flex-col items-center justify-center px-6 text-center text-[12.5px] text-[var(--text-muted)]">
          <Terminal className="mb-2 h-5 w-5 opacity-60" />
          <p>Tool executions and raw CLI output will stream here as your crew works.</p>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col justify-between gap-4 px-4 pb-4">
          {/* Vertical Tool Timeline */}
          <div className="murmur-scroll min-h-0 flex-1 overflow-y-auto pt-1 pr-1">
            {selectedMessage.tools.length === 0 ? (
              <div className="py-8 text-center text-[12px] text-[var(--text-muted)]">
                No tool calls recorded for this run.
              </div>
            ) : (
              <div>
                {selectedMessage.tools.map((tool, idx) => (
                  <TimelineItem
                    key={tool.id}
                    tool={tool}
                    isLast={idx === selectedMessage.tools.length - 1}
                  />
                ))}
              </div>
            )}
          </div>

          {/* Bottom Recessed Monospace Terminal Box */}
          <div className="group relative flex max-h-[210px] min-h-[120px] shrink-0 flex-col overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-code)]">
            {logs.length > 0 && (
              <button
                type="button"
                onClick={handleCopyLog}
                title="Copy terminal log"
                className="absolute top-2 right-2 z-10 inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated-solid)] px-1.5 py-0.5 text-[10.5px] text-[var(--text-muted)] opacity-0 transition-opacity group-hover:opacity-100 hover:text-[var(--text-primary)]"
              >
                {copiedLog ? (
                  <Check className="h-3 w-3 text-[var(--success)]" />
                ) : (
                  <Copy className="h-3 w-3" />
                )}
                <span>{copiedLog ? 'Copied' : 'Copy'}</span>
              </button>
            )}

            <div className="murmur-scroll flex-1 overflow-y-auto p-3.5 font-mono text-[11.5px] leading-[1.6] select-text">
              {selectedMessage.command && logs.length === 0 && (
                <div className="text-[var(--text-primary)]">$ {selectedMessage.command}</div>
              )}
              {logs.length === 0 ? (
                <div className="mt-1 text-[var(--text-muted)]">Waiting for output…</div>
              ) : (
                logs.map((entry, idx) => (
                  <div
                    key={idx}
                    className={cn(
                      'break-all',
                      entry.stream === 'stderr' && 'text-[var(--danger)]',
                      entry.stream === 'system' && 'text-[var(--text-primary)] font-medium',
                      entry.stream === 'stdout' &&
                        (entry.line.trim().startsWith('✓')
                          ? 'text-[var(--success)]'
                          : 'text-[var(--text-secondary)]')
                    )}
                  >
                    {entry.line}
                  </div>
                ))
              )}
              <div ref={logEndRef} />
            </div>
          </div>
        </div>
      )}
    </aside>
  )
}
