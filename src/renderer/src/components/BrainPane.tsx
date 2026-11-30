import { useEffect, useMemo, useState } from 'react'
import {
  BookOpen,
  Brain,
  Check,
  FileText,
  Folder,
  FolderOpen,
  RefreshCw,
  Search,
  X
} from 'lucide-react'
import type { BrainNoteSummary } from '../../../shared/types'
import { useMurmurStore } from '../store/useMurmurStore'
import { getApi } from '../lib/api'
import { MarkdownContent } from './MarkdownContent'
import { cn, formatRelativeTime, shortPath } from '../lib/utils'

interface BrainPaneProps {
  resolvedTheme: 'dark' | 'light'
}

const CATEGORY_META: { key: BrainNoteSummary['category']; label: string }[] = [
  { key: 'core', label: 'Core' },
  { key: 'journal', label: 'Journals' },
  { key: 'handoff', label: 'Handoffs' },
  { key: 'note', label: 'Notes' }
]

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  return `${(bytes / 1024).toFixed(1)} KB`
}

function StatusBadge({ label, active }: { label: string; active: boolean }): React.JSX.Element {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-medium',
        active
          ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-300'
          : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-muted)]'
      )}
    >
      {active && <Check className="h-2.5 w-2.5" />}
      <span>{label}</span>
    </span>
  )
}

export function BrainPane({ resolvedTheme }: BrainPaneProps): React.JSX.Element {
  const brainSummary = useMurmurStore((s) => s.brainSummary)
  const settings = useMurmurStore((s) => s.settings)
  const updateSettings = useMurmurStore((s) => s.updateSettings)
  const refreshBrain = useMurmurStore((s) => s.refreshBrain)

  const [query, setQuery] = useState('')
  const [selectedPath, setSelectedPath] = useState<string | null>(null)
  const [noteContent, setNoteContent] = useState<string>('')
  const [loadingNote, setLoadingNote] = useState(false)
  const [refreshing, setRefreshing] = useState(false)

  useEffect(() => {
    refreshBrain().catch(() => {})
  }, [refreshBrain])

  const notes = brainSummary?.recentNotes ?? []

  const filteredNotes = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return notes
    return notes.filter(
      (n) =>
        n.title.toLowerCase().includes(q) ||
        n.relativePath.toLowerCase().includes(q) ||
        n.category.toLowerCase().includes(q)
    )
  }, [notes, query])

  const groupedNotes = useMemo(() => {
    return CATEGORY_META.map((cat) => ({
      ...cat,
      items: filteredNotes.filter((n) => n.category === cat.key)
    })).filter((g) => g.items.length > 0)
  }, [filteredNotes])

  // Auto-select first note if none selected
  useEffect(() => {
    if (!selectedPath && notes.length > 0) {
      setSelectedPath(notes[0].relativePath)
    } else if (selectedPath && notes.length > 0 && !notes.some((n) => n.relativePath === selectedPath)) {
      setSelectedPath(notes[0].relativePath)
    }
  }, [notes, selectedPath])

  // Load selected note markdown
  useEffect(() => {
    if (!selectedPath || !brainSummary?.accessible) {
      setNoteContent('')
      return
    }
    let cancelled = false
    setLoadingNote(true)
    getApi()
      .then((api) => api.readBrainNote(selectedPath))
      .then((res) => {
        if (!cancelled) setNoteContent(res.content)
      })
      .catch(() => {
        if (!cancelled) setNoteContent('_Unable to read note._')
      })
      .finally(() => {
        if (!cancelled) setLoadingNote(false)
      })
    return () => {
      cancelled = true
    }
  }, [selectedPath, brainSummary?.accessible])

  const handleChangeFolder = async (): Promise<void> => {
    const api = await getApi()
    const picked = await api.pickDirectory(brainSummary?.rootDir || settings.memoryDir || settings.defaultWorkspace)
    if (picked) {
      await updateSettings({ memoryDir: picked })
      await refreshBrain()
      setSelectedPath(null)
    }
  }

  const handleReveal = async (): Promise<void> => {
    const dir = brainSummary?.rootDir || settings.memoryDir
    if (!dir) return
    const api = await getApi()
    await api.revealPath(dir)
  }

  const handleRefresh = async (): Promise<void> => {
    setRefreshing(true)
    try {
      await refreshBrain()
    } finally {
      setRefreshing(false)
    }
  }

  const activeNote = notes.find((n) => n.relativePath === selectedPath)

  return (
    <main className="relative z-10 flex min-w-0 flex-1 flex-col">
      {/* Header */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] glass-surface px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] text-[var(--text-primary)]">
            <Brain className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-[14px] font-semibold text-[var(--text-primary)]">
                Shared Brain Vault
              </h1>
              {brainSummary?.accessible && (
                <div className="flex flex-wrap items-center gap-1">
                  <StatusBadge label="AGENTS.md" active={brainSummary.hasAgentsMd} />
                  <StatusBadge label="POLICY.md" active={brainSummary.hasPolicyMd} />
                  <StatusBadge label="Journal Tool" active={brainSummary.hasJournalTool} />
                </div>
              )}
            </div>
            <p className="truncate font-mono text-[11px] text-[var(--text-muted)]" title={brainSummary?.rootDir}>
              {brainSummary?.rootDir ? shortPath(brainSummary.rootDir) : 'No shared memory folder configured'}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={handleChangeFolder}
            className="inline-flex h-7.5 items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 text-[12px] font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-default)] hover:text-[var(--text-primary)]"
          >
            <Folder className="h-3.5 w-3.5" />
            <span>Change Folder</span>
          </button>
          {brainSummary?.rootDir && (
            <button
              type="button"
              onClick={handleReveal}
              title="Reveal folder in file explorer"
              className="inline-flex h-7.5 items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 text-[12px] font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-default)] hover:text-[var(--text-primary)]"
            >
              <FolderOpen className="h-3.5 w-3.5" />
              <span>Reveal</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleRefresh}
            disabled={refreshing}
            title="Refresh vault"
            aria-label="Refresh vault"
            className="flex h-7.5 w-7.5 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-default)] hover:text-[var(--text-primary)]"
          >
            <RefreshCw className={cn('h-3.5 w-3.5', refreshing && 'animate-spin')} />
          </button>
        </div>
      </div>

      {/* Body */}
      {!brainSummary?.configured || !brainSummary?.accessible ? (
        <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
          <div className="max-w-md rounded-2xl border border-[var(--border-default)] glass-surface p-7 shadow-xl">
            <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)]">
              <Brain className="h-5 w-5" />
            </div>
            <h2 className="text-[16px] font-semibold text-[var(--text-primary)]">
              {brainSummary?.configured ? 'Vault folder not accessible' : 'Connect your Shared Brain'}
            </h2>
            <p className="mt-1.5 text-[12.5px] text-[var(--text-secondary)]">
              Point murmur to a folder of Markdown notes (<code className="font-mono">AGENTS.md</code>,{' '}
              <code className="font-mono">POLICY.md</code>, journals, handoffs). Every CLI agent reads it automatically via{' '}
              <code className="font-mono">--add-dir</code>.
            </p>
            <button
              type="button"
              onClick={handleChangeFolder}
              className="mt-5 inline-flex items-center gap-2 rounded-xl bg-[var(--accent-strong)] px-4 py-2 text-[13px] font-semibold text-[var(--accent-fg)] shadow-sm hover:brightness-95"
            >
              <Folder className="h-4 w-4" />
              <span>Choose Brain Folder</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 overflow-hidden">
          {/* Left Note List */}
          <div className="flex w-68 shrink-0 flex-col border-r border-[var(--border-subtle)] glass-surface">
            <div className="p-2.5">
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search vault notes…"
                  className="h-8 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] pr-7 pl-8 text-[12.5px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => setQuery('')}
                    aria-label="Clear search"
                    className="absolute top-1/2 right-2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
            </div>

            <div className="murmur-scroll flex-1 space-y-3 overflow-y-auto px-2 pb-3">
              {groupedNotes.map((group) => (
                <section key={group.key}>
                  <div className="mb-1 px-2 text-[10.5px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    {group.label} ({group.items.length})
                  </div>
                  <div className="space-y-0.5">
                    {group.items.map((note) => {
                      const active = note.relativePath === selectedPath
                      return (
                        <button
                          key={note.relativePath}
                          type="button"
                          onClick={() => setSelectedPath(note.relativePath)}
                          className={cn(
                            'flex w-full items-start gap-2 rounded-xl px-2.5 py-2 text-left transition-colors',
                            active
                              ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                          )}
                        >
                          <FileText className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-[12.5px] font-medium text-[var(--text-primary)]">
                              {note.title}
                            </div>
                            <div className="mt-0.5 flex items-center justify-between gap-2 text-[10.5px] text-[var(--text-muted)]">
                              <span className="truncate font-mono">{note.relativePath}</span>
                              <span className="shrink-0">{formatRelativeTime(note.updatedAt)}</span>
                            </div>
                          </div>
                        </button>
                      )
                    })}
                  </div>
                </section>
              ))}

              {groupedNotes.length === 0 && (
                <div className="py-10 text-center text-[12px] text-[var(--text-muted)]">
                  {query ? 'No matching notes' : 'No markdown notes found in this folder'}
                </div>
              )}
            </div>
          </div>

          {/* Right Markdown Reader */}
          <div className="murmur-scroll flex-1 overflow-y-auto px-7 py-6">
            {activeNote ? (
              <div className="mx-auto max-w-3xl">
                <div className="mb-5 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3.5">
                  <div className="min-w-0">
                    <h2 className="text-[18px] font-semibold tracking-tight text-[var(--text-primary)]">
                      {activeNote.title}
                    </h2>
                    <p className="mt-0.5 font-mono text-[11.5px] text-[var(--text-muted)]">
                      {activeNote.relativePath}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 text-[11px] text-[var(--text-muted)]">
                    <span className="rounded-md bg-[var(--bg-active)] px-2 py-0.5 capitalize">
                      {activeNote.category}
                    </span>
                    <span>{formatBytes(activeNote.sizeBytes)}</span>
                    <span>·</span>
                    <span>Updated {formatRelativeTime(activeNote.updatedAt)}</span>
                  </div>
                </div>

                {loadingNote ? (
                  <div className="space-y-3 py-4">
                    <div className="skeleton-shimmer h-4 w-2/3 rounded" />
                    <div className="skeleton-shimmer h-3 w-full rounded" />
                    <div className="skeleton-shimmer h-3 w-5/6 rounded" />
                  </div>
                ) : (
                  <MarkdownContent content={noteContent} theme={resolvedTheme} />
                )}
              </div>
            ) : (
              <div className="flex h-full flex-col items-center justify-center text-center text-[var(--text-muted)]">
                <BookOpen className="mb-2 h-6 w-6 opacity-60" />
                <p className="text-[13px]">Select a note to read</p>
              </div>
            )}
          </div>
        </div>
      )}
    </main>
  )
}
