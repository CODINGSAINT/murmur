import { memo, useState } from 'react'
import {
  AlertCircle,
  Check,
  ChevronRight,
  FileCode2,
  FilePenLine,
  FilePlus2,
  Globe,
  ListChecks,
  Loader2,
  Search,
  Terminal,
  Wrench
} from 'lucide-react'
import type { ToolCall, ToolKind } from '../../../shared/types'
import { cn, formatDuration } from '../lib/utils'

function ToolIcon({ kind }: { kind: ToolKind }): React.JSX.Element {
  const cls = 'h-3.5 w-3.5 shrink-0'
  switch (kind) {
    case 'shell':
      return <Terminal className={cls} />
    case 'read':
      return <FileCode2 className={cls} />
    case 'edit':
      return <FilePenLine className={cls} />
    case 'write':
      return <FilePlus2 className={cls} />
    case 'search':
      return <Search className={cls} />
    case 'web':
      return <Globe className={cls} />
    case 'task':
      return <ListChecks className={cls} />
    default:
      return <Wrench className={cls} />
  }
}

function DiffOutput({ text }: { text: string }): React.JSX.Element {
  const lines = text.split('\n')
  return (
    <pre className="murmur-scroll m-0 max-h-60 overflow-auto rounded-md bg-[var(--bg-code)] p-2.5 font-mono text-[11.5px] leading-[1.5] select-text">
      {lines.map((line, i) => {
        const isAdd = line.startsWith('+') && !line.startsWith('+++')
        const isDel = line.startsWith('-') && !line.startsWith('---')
        const isHunk = line.startsWith('@@')
        return (
          <div
            key={i}
            className={cn(
              'px-1 -mx-1 rounded-sm',
              isAdd && 'bg-emerald-500/12 text-emerald-400',
              isDel && 'bg-rose-500/12 text-rose-400',
              isHunk && 'text-[var(--accent)] opacity-80'
            )}
          >
            {line || ' '}
          </div>
        )
      })}
    </pre>
  )
}

export const ToolCard = memo(function ToolCard({
  tool,
  defaultExpanded = false
}: {
  tool: ToolCall
  defaultExpanded?: boolean
}) {
  const [expanded, setExpanded] = useState(defaultExpanded)
  const hasDetails = Boolean(tool.input || tool.output)

  return (
    <div className="overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] transition-colors hover:border-[var(--border-default)]">
      <button
        type="button"
        onClick={() => hasDetails && setExpanded((v) => !v)}
        disabled={!hasDetails}
        className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-[12px]"
      >
        <ChevronRight
          className={cn(
            'h-3 w-3 shrink-0 text-[var(--text-muted)] transition-transform duration-150',
            expanded && 'rotate-90',
            !hasDetails && 'opacity-30'
          )}
        />
        <span className="text-[var(--text-secondary)]">
          <ToolIcon kind={tool.kind} />
        </span>
        <span className="shrink-0 font-mono text-[11px] font-medium text-[var(--text-muted)]">
          {tool.name}
        </span>
        <span className="min-w-0 flex-1 truncate font-mono text-[12px] text-[var(--text-primary)]">
          {tool.title}
        </span>

        <span className="shrink-0 font-mono text-[10.5px] text-[var(--text-muted)]">
          {formatDuration(tool.startedAt, tool.finishedAt)}
        </span>

        {tool.status === 'running' && (
          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[var(--accent)]" />
        )}
        {tool.status === 'done' && (
          <Check className="h-3.5 w-3.5 shrink-0 text-[var(--success)]" />
        )}
        {tool.status === 'error' && (
          <AlertCircle className="h-3.5 w-3.5 shrink-0 text-[var(--danger)]" />
        )}
      </button>

      {expanded && hasDetails && (
        <div className="space-y-2 border-t border-[var(--border-subtle)] px-3 py-2.5">
          {tool.input && (
            <div>
              <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Input
              </div>
              <pre className="murmur-scroll m-0 max-h-40 overflow-auto rounded-md bg-[var(--bg-code)] p-2 font-mono text-[11.5px] leading-[1.45] text-[var(--text-secondary)] select-text">
                {tool.input}
              </pre>
            </div>
          )}
          {tool.output && (
            <div>
              <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Output
              </div>
              {tool.kind === 'edit' ? (
                <DiffOutput text={tool.output} />
              ) : (
                <pre className="murmur-scroll m-0 max-h-56 overflow-auto rounded-md bg-[var(--bg-code)] p-2 font-mono text-[11.5px] leading-[1.45] text-[var(--text-secondary)] select-text">
                  {tool.output}
                </pre>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
})
