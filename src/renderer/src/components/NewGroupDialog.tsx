import { useEffect, useState } from 'react'
import { ArrowRightLeft, AtSign, Check, Columns3, Folder, Users, X } from 'lucide-react'
import type { GroupStrategy } from '../../../shared/types'
import { useMurmurStore } from '../store/useMurmurStore'
import { AgentAvatar } from './Avatar'
import { cn } from '../lib/utils'
import { getApi } from '../lib/api'

const STRATEGY_CARDS: { value: GroupStrategy; title: string; desc: string; icon: React.JSX.Element }[] = [
  {
    value: 'council',
    title: 'Council',
    desc: 'All agents reply in parallel, shown side-by-side.',
    icon: <Columns3 className="h-4 w-4 text-[var(--accent)]" />
  },
  {
    value: 'mention',
    title: 'Mention',
    desc: 'Only @mentioned agents respond to each message.',
    icon: <AtSign className="h-4 w-4 text-[var(--accent)]" />
  },
  {
    value: 'relay',
    title: 'Relay',
    desc: 'Agents reply one after another, building on prior turns.',
    icon: <ArrowRightLeft className="h-4 w-4 text-[var(--accent)]" />
  }
]

export function NewGroupDialog(): React.JSX.Element | null {
  const open = useMurmurStore((s) => s.newGroupOpen)
  const setOpen = useMurmurStore((s) => s.setNewGroupOpen)
  const agents = useMurmurStore((s) => s.agents)
  const settings = useMurmurStore((s) => s.settings)
  const createGroupChat = useMurmurStore((s) => s.createGroupChat)

  const [title, setTitle] = useState('')
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [strategy, setStrategy] = useState<GroupStrategy>('council')
  const [workspace, setWorkspace] = useState('')

  useEffect(() => {
    if (!open) return
    setTitle('')
    setSelectedIds(agents.slice(0, Math.min(3, agents.length)).map((a) => a.id))
    setStrategy('council')
    setWorkspace(settings.defaultWorkspace || '')
  }, [open, agents, settings.defaultWorkspace])

  if (!open) return null

  const toggleAgent = (id: string): void => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  const handleCreate = async (): Promise<void> => {
    if (selectedIds.length < 1) return
    const finalTitle =
      title.trim() ||
      (strategy === 'council' ? 'Design Council' : strategy === 'relay' ? 'Crew Relay' : 'Crew Room')
    await createGroupChat({
      title: finalTitle,
      kind: 'group',
      agentIds: selectedIds,
      strategy,
      workspace: workspace.trim() || undefined
    })
    setOpen(false)
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) setOpen(false)
      }}
    >
      <div className="w-full max-w-lg overflow-hidden rounded-2xl border border-[var(--border-default)] glass-modal shadow-2xl">
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-[var(--accent)]" />
            <h2 className="text-[15px] font-semibold text-[var(--text-primary)]">New Group Chat</h2>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Close"
            className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-5">
          <div>
            <label className="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]">
              Room Name
            </label>
            <input
              type="text"
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Architecture Council, PR Review…"
              className="h-9 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 text-[13px] text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-[12px] font-medium text-[var(--text-secondary)]">
              Select Crew Members ({selectedIds.length} selected)
            </label>
            <div className="grid grid-cols-2 gap-2">
              {agents.map((a) => {
                const checked = selectedIds.includes(a.id)
                return (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => toggleAgent(a.id)}
                    className={cn(
                      'flex items-center gap-2.5 rounded-xl border px-2.5 py-2 text-left transition-colors',
                      checked
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--border-default)]'
                    )}
                  >
                    <AgentAvatar agent={a} size="xs" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[12.5px] font-medium text-[var(--text-primary)]">
                        {a.name}
                      </div>
                      <div className="truncate font-mono text-[10.5px] text-[var(--text-muted)]">
                        @{a.handle}
                      </div>
                    </div>
                    {checked && <Check className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />}
                  </button>
                )
              })}
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-[12px] font-medium text-[var(--text-secondary)]">
              Routing Strategy
            </label>
            <div className="grid grid-cols-3 gap-2">
              {STRATEGY_CARDS.map((card) => (
                <button
                  key={card.value}
                  type="button"
                  onClick={() => setStrategy(card.value)}
                  className={cn(
                    'flex flex-col items-start rounded-xl border p-2.5 text-left transition-colors',
                    strategy === card.value
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--border-default)]'
                  )}
                >
                  {card.icon}
                  <div className="mt-1.5 text-[12.5px] font-semibold text-[var(--text-primary)]">
                    {card.title}
                  </div>
                  <div className="mt-0.5 text-[11px] leading-snug text-[var(--text-muted)]">
                    {card.desc}
                  </div>
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]">
              Workspace Override (optional)
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={workspace}
                onChange={(e) => setWorkspace(e.target.value)}
                placeholder="Default workspace"
                className="h-9 flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 font-mono text-[12px] text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
              />
              <button
                type="button"
                onClick={async () => {
                  const api = await getApi()
                  const picked = await api.pickDirectory(workspace || settings.defaultWorkspace)
                  if (picked) setWorkspace(picked)
                }}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 text-[12px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                <Folder className="h-3.5 w-3.5" />
                <span>Browse</span>
              </button>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-[var(--border-subtle)] px-5 py-3">
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="rounded-lg border border-[var(--border-subtle)] px-3.5 py-1.5 text-[12.5px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={selectedIds.length === 0}
            onClick={handleCreate}
            className="rounded-lg bg-[var(--accent-strong)] px-4 py-1.5 text-[12.5px] font-medium text-[var(--accent-fg)] shadow-sm hover:brightness-95 disabled:opacity-40"
          >
            Create group
          </button>
        </div>
      </div>
    </div>
  )
}
