import { useEffect, useState } from 'react'
import { Check, Folder, Sparkles, Trash2, X } from 'lucide-react'
import type { AgentDraft } from '../../../shared/types'
import { useMurmurStore } from '../store/useMurmurStore'
import { AgentAvatar } from './Avatar'
import {
  AGENT_COLOR_PALETTE,
  AGENT_EMOJIS,
  cn,
  PERSONA_TEMPLATES,
  sanitizeHandle
} from '../lib/utils'
import { getApi } from '../lib/api'

export function AgentStudioDialog(): React.JSX.Element | null {
  const { open, agent } = useMurmurStore((s) => s.agentStudio)
  const close = useMurmurStore((s) => s.closeAgentStudio)
  const runtimes = useMurmurStore((s) => s.runtimes)
  const settings = useMurmurStore((s) => s.settings)
  const saveAgent = useMurmurStore((s) => s.saveAgent)
  const deleteAgent = useMurmurStore((s) => s.deleteAgent)

  const [runtimeId, setRuntimeId] = useState('')
  const [name, setName] = useState('')
  const [handle, setHandle] = useState('')
  const [avatar, setAvatar] = useState('◆')
  const [color, setColor] = useState('#7C8CF8')
  const [model, setModel] = useState('')
  const [permission, setPermission] = useState('')
  const [workspace, setWorkspace] = useState('')
  const [tagline, setTagline] = useState('')
  const [instructions, setInstructions] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    if (agent) {
      setRuntimeId(agent.runtimeId)
      setName(agent.name)
      setHandle(agent.handle)
      setAvatar(agent.avatar)
      setColor(agent.color)
      setModel(agent.model ?? '')
      setPermission(agent.permission ?? '')
      setWorkspace(agent.workspace ?? '')
      setTagline(agent.tagline ?? '')
      setInstructions(agent.instructions ?? '')
    } else {
      const firstDetected = runtimes.find((r) => r.status.detected) ?? runtimes[0]
      setRuntimeId(firstDetected?.id ?? 'claude')
      setName('')
      setHandle('')
      setAvatar('✦')
      setColor(firstDetected?.color ?? '#7C8CF8')
      setModel(firstDetected?.suggestedModels?.[0] ?? '')
      setPermission(firstDetected?.defaultPermission ?? '')
      setWorkspace(settings.defaultWorkspace ?? '')
      setTagline('')
      setInstructions('')
    }
  }, [open, agent, runtimes, settings.defaultWorkspace])

  if (!open) return null

  const selectedRuntime = runtimes.find((r) => r.id === runtimeId)

  const handleSelectRuntime = (id: string): void => {
    setRuntimeId(id)
    const rt = runtimes.find((r) => r.id === id)
    if (rt && !agent) {
      setColor(rt.color)
      setModel(rt.suggestedModels?.[0] ?? '')
      setPermission(rt.defaultPermission ?? '')
    }
  }

  const handleApplyTemplate = (tplId: string): void => {
    const tpl = PERSONA_TEMPLATES.find((t) => t.id === tplId)
    if (!tpl) return
    setAvatar(tpl.emoji)
    setTagline(tpl.tagline)
    setInstructions(tpl.instructions)
    if (!name.trim()) {
      setName(tpl.label)
      setHandle(sanitizeHandle(tpl.label))
    }
  }

  const handlePickDir = async (): Promise<void> => {
    const api = await getApi()
    const picked = await api.pickDirectory(workspace || settings.defaultWorkspace)
    if (picked) setWorkspace(picked)
  }

  const canSave = name.trim().length > 0 && sanitizeHandle(handle || name).length > 0 && Boolean(runtimeId)

  const handleSubmit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    if (!canSave || saving) return
    setSaving(true)
    try {
      const draft: AgentDraft = {
        name: name.trim(),
        handle: sanitizeHandle(handle || name),
        avatar: avatar.trim() || name.trim().slice(0, 2).toUpperCase(),
        color,
        runtimeId,
        model: model.trim() || undefined,
        permission: permission.trim() || undefined,
        workspace: workspace.trim() || undefined,
        tagline: tagline.trim() || undefined,
        instructions: instructions.trim() || undefined
      }
      await saveAgent(draft, agent?.id)
      close()
    } finally {
      setSaving(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <div className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[var(--border-default)] glass-modal shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-3.5">
          <div className="flex items-center gap-3">
            <AgentAvatar agent={{ name: name || 'New', avatar, color }} size="sm" />
            <div>
              <h2 className="text-[15px] font-semibold text-[var(--text-primary)]">
                {agent ? `Edit ${agent.name}` : 'Agent Studio'}
              </h2>
              <p className="text-[12px] text-[var(--text-muted)]">
                Bind a local CLI runtime to a reusable crew contact
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={close}
            aria-label="Close"
            className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="murmur-scroll flex-1 space-y-5 overflow-y-auto p-5">
          {/* Runtime Picker Cards */}
          <div>
            <label className="mb-2 block text-[11.5px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Local CLI Runtime
            </label>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {runtimes.map((rt) => {
                const selected = rt.id === runtimeId
                return (
                  <button
                    key={rt.id}
                    type="button"
                    onClick={() => handleSelectRuntime(rt.id)}
                    className={cn(
                      'flex flex-col items-start rounded-xl border p-2.5 text-left transition-all',
                      selected
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--border-default)]'
                    )}
                  >
                    <div className="flex w-full items-center justify-between gap-1">
                      <span className="flex items-center gap-1.5 text-[12.5px] font-semibold text-[var(--text-primary)]">
                        <span className="h-2 w-2 rounded-full" style={{ backgroundColor: rt.color }} />
                        {rt.name}
                      </span>
                      {rt.status.detected ? (
                        <span className="inline-flex items-center gap-0.5 text-[10.5px] font-medium text-[var(--success)]">
                          <Check className="h-3 w-3" />
                        </span>
                      ) : (
                        <span className="text-[10px] text-[var(--text-muted)]">Missing</span>
                      )}
                    </div>
                    <span className="mt-1 truncate font-mono text-[10.5px] text-[var(--text-muted)]">
                      {rt.status.detected
                        ? rt.status.version || 'Detected'
                        : rt.installHint || 'Not installed'}
                    </span>
                  </button>
                )
              })}
            </div>
            {selectedRuntime && !selectedRuntime.status.detected && selectedRuntime.installHint && (
              <p className="mt-2 rounded-lg border border-[var(--warning)]/30 bg-[var(--warning)]/10 px-3 py-1.5 font-mono text-[11.5px] text-[var(--text-secondary)] select-text">
                Not detected on PATH. Install: {selectedRuntime.installHint}
              </p>
            )}
          </div>

          {/* Identity */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]">
                Name
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => {
                  setName(e.target.value)
                  if (!agent) setHandle(sanitizeHandle(e.target.value))
                }}
                placeholder="e.g. Ada"
                className="h-9 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 text-[13px] text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]">
                @Handle
              </label>
              <div className="relative">
                <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 font-mono text-[13px] text-[var(--text-muted)]">
                  @
                </span>
                <input
                  type="text"
                  required
                  value={handle}
                  onChange={(e) => setHandle(sanitizeHandle(e.target.value))}
                  placeholder="ada"
                  className="h-9 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] pr-3 pl-7 font-mono text-[13px] text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                />
              </div>
            </div>
          </div>

          {/* Avatar & Brand Color */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-[12px] font-medium text-[var(--text-secondary)]">
                Avatar glyph / emoji
              </label>
              <div className="flex flex-wrap gap-1.5">
                {AGENT_EMOJIS.map((em) => (
                  <button
                    key={em}
                    type="button"
                    onClick={() => setAvatar(em)}
                    className={cn(
                      'flex h-7 w-7 items-center justify-center rounded-lg border text-[13px] transition-colors',
                      avatar === em
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--border-default)]'
                    )}
                  >
                    {em}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-[12px] font-medium text-[var(--text-secondary)]">
                Sub-flock & Accent Color
              </label>
              <div className="flex flex-wrap gap-2">
                {AGENT_COLOR_PALETTE.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => setColor(hex)}
                    aria-label={`Select color ${hex}`}
                    className={cn(
                      'h-7 w-7 rounded-full border-2 transition-transform hover:scale-110',
                      color.toLowerCase() === hex.toLowerCase()
                        ? 'scale-110 border-white shadow-sm'
                        : 'border-transparent'
                    )}
                    style={{ backgroundColor: hex }}
                  />
                ))}
              </div>
            </div>
          </div>

          {/* Model & Permission */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]">
                Model (optional)
              </label>
              <input
                type="text"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                placeholder="Default CLI model"
                className="h-9 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 font-mono text-[12.5px] text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
              />
              {selectedRuntime?.suggestedModels && selectedRuntime.suggestedModels.length > 0 && (
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {selectedRuntime.suggestedModels.map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setModel(m)}
                      className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-hover)] px-1.5 py-0.5 font-mono text-[10.5px] text-[var(--text-secondary)] hover:border-[var(--accent)] hover:text-[var(--text-primary)]"
                    >
                      {m}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div>
              <label className="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]">
                Permission Mode
              </label>
              {selectedRuntime?.permissionModes && selectedRuntime.permissionModes.length > 0 ? (
                <select
                  value={permission}
                  onChange={(e) => setPermission(e.target.value)}
                  className="h-9 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 text-[12.5px] text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                >
                  {selectedRuntime.permissionModes.map((pm) => (
                    <option key={pm.value} value={pm.value}>
                      {pm.label} — {pm.description ?? pm.value}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  value={permission}
                  onChange={(e) => setPermission(e.target.value)}
                  placeholder="Default"
                  className="h-9 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 text-[12.5px] text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                />
              )}
            </div>
          </div>

          {/* Default Workspace */}
          <div>
            <label className="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]">
              Default Workspace
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={workspace}
                onChange={(e) => setWorkspace(e.target.value)}
                placeholder="Inherit app default workspace"
                className="h-9 flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 font-mono text-[12.5px] text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
              />
              <button
                type="button"
                onClick={handlePickDir}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 text-[12.5px] text-[var(--text-secondary)] hover:border-[var(--border-default)] hover:text-[var(--text-primary)]"
              >
                <Folder className="h-3.5 w-3.5" />
                <span>Browse</span>
              </button>
            </div>
          </div>

          {/* Persona Templates & Instructions */}
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label className="text-[12px] font-medium text-[var(--text-secondary)]">
                Persona & Instructions
              </label>
              <span className="inline-flex items-center gap-1 text-[11px] text-[var(--text-muted)]">
                <Sparkles className="h-3 w-3 text-[var(--accent)]" />
                Quick templates
              </span>
            </div>
            <div className="mb-2 flex flex-wrap gap-1.5">
              {PERSONA_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => handleApplyTemplate(tpl.id)}
                  className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 text-[11.5px] text-[var(--text-secondary)] transition-colors hover:border-[var(--accent)] hover:text-[var(--text-primary)]"
                >
                  {tpl.emoji} {tpl.label}
                </button>
              ))}
            </div>
            <input
              type="text"
              value={tagline}
              onChange={(e) => setTagline(e.target.value)}
              placeholder="Short tagline (e.g. Architect · systems & contracts)"
              className="mb-2 h-8 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 text-[12.5px] text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
            />
            <textarea
              rows={3}
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              placeholder="Role instructions prepended to every turn…"
              className="murmur-scroll w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3 text-[12.5px] leading-relaxed text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none select-text"
            />
          </div>
        </form>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-[var(--border-subtle)] px-5 py-3">
          {agent ? (
            <button
              type="button"
              onClick={async () => {
                await deleteAgent(agent.id)
                close()
              }}
              className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[12.5px] text-[var(--danger)] transition-colors hover:bg-[var(--danger-soft)]"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Delete agent</span>
            </button>
          ) : (
            <div />
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={close}
              className="rounded-lg border border-[var(--border-subtle)] px-3.5 py-1.5 text-[12.5px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!canSave || saving}
              onClick={(e) => handleSubmit(e as unknown as React.FormEvent)}
              className="rounded-lg bg-[var(--accent-strong)] px-4 py-1.5 text-[12.5px] font-medium text-[var(--accent-fg)] shadow-sm hover:brightness-95 disabled:opacity-40"
            >
              {saving ? 'Saving…' : agent ? 'Save changes' : 'Create agent'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
