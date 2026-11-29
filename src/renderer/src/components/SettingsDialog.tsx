import { useEffect, useState } from 'react'
import {
  Check,
  Cpu,
  Folder,
  Info,
  RefreshCw,
  Sliders,
  Sparkles,
  Terminal,
  Trash2,
  X
} from 'lucide-react'
import { parse as parseYaml } from 'yaml'
import type { RuntimeDefinition, ThemeMode } from '../../../shared/types'
import { useMurmurStore } from '../store/useMurmurStore'
import { cn } from '../lib/utils'
import { getApi } from '../lib/api'

const SAMPLE_CUSTOM_YAML = `id: aider
name: Aider
vendor: Custom
color: "#EC4899"
executables:
  - aider
args:
  - --yes
  - --no-auto-commits
promptMode: arg
promptArgs:
  - --message
  - "{prompt}"
parser: text`

export function SettingsDialog(): React.JSX.Element | null {
  const open = useMurmurStore((s) => s.settingsOpen)
  const initialTab = useMurmurStore((s) => s.settingsTab)
  const close = useMurmurStore((s) => s.closeSettings)
  const settings = useMurmurStore((s) => s.settings)
  const runtimes = useMurmurStore((s) => s.runtimes)
  const appInfo = useMurmurStore((s) => s.appInfo)

  const updateSettings = useMurmurStore((s) => s.updateSettings)
  const rescanRuntimes = useMurmurStore((s) => s.rescanRuntimes)
  const saveCustomRuntime = useMurmurStore((s) => s.saveCustomRuntime)
  const deleteCustomRuntime = useMurmurStore((s) => s.deleteCustomRuntime)

  const [tab, setTab] = useState<'general' | 'engine' | 'runtimes' | 'about'>(initialTab)
  const [scanning, setScanning] = useState(false)
  const [yamlText, setYamlText] = useState(SAMPLE_CUSTOM_YAML)
  const [yamlError, setYamlError] = useState<string | null>(null)
  const [yamlSaved, setYamlSaved] = useState(false)

  useEffect(() => {
    if (open) setTab(initialTab)
  }, [open, initialTab])

  if (!open) return null

  const pickFolder = async (field: 'defaultWorkspace' | 'memoryDir'): Promise<void> => {
    const api = await getApi()
    const picked = await api.pickDirectory(settings[field])
    if (picked) {
      await updateSettings({ [field]: picked })
    }
  }

  const handleRescan = async (): Promise<void> => {
    setScanning(true)
    try {
      await rescanRuntimes()
    } finally {
      setScanning(false)
    }
  }

  const handleSaveCustomYaml = async (): Promise<void> => {
    setYamlError(null)
    setYamlSaved(false)
    try {
      const parsed = parseYaml(yamlText) as Partial<RuntimeDefinition>
      if (!parsed || typeof parsed !== 'object' || !parsed.id || !parsed.name || !Array.isArray(parsed.executables)) {
        setYamlError('YAML must define at least `id`, `name`, and `executables: [...]`.')
        return
      }
      const def: RuntimeDefinition = {
        id: String(parsed.id),
        name: String(parsed.name),
        vendor: parsed.vendor ? String(parsed.vendor) : 'Custom',
        color: parsed.color ? String(parsed.color) : '#EC4899',
        executables: parsed.executables.map(String),
        args: Array.isArray(parsed.args) ? parsed.args.map(String) : [],
        promptMode: parsed.promptMode ?? 'stdin',
        promptArgs: Array.isArray(parsed.promptArgs) ? parsed.promptArgs.map(String) : undefined,
        parser: parsed.parser ?? 'text',
        modelArgs: parsed.modelArgs,
        permissionArgs: parsed.permissionArgs,
        resumeArgs: parsed.resumeArgs,
        extraDirArgs: parsed.extraDirArgs
      }
      await saveCustomRuntime(def)
      setYamlSaved(true)
      setTimeout(() => setYamlSaved(false), 2000)
    } catch (err) {
      setYamlError(err instanceof Error ? err.message : 'Invalid YAML')
    }
  }

  const TABS: { id: typeof tab; label: string; icon: React.JSX.Element }[] = [
    { id: 'general', label: 'General', icon: <Sliders className="h-3.5 w-3.5" /> },
    { id: 'engine', label: 'Engine', icon: <Cpu className="h-3.5 w-3.5" /> },
    { id: 'runtimes', label: 'Runtimes', icon: <Terminal className="h-3.5 w-3.5" /> },
    { id: 'about', label: 'About', icon: <Info className="h-3.5 w-3.5" /> }
  ]

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <div className="flex h-[560px] max-h-[88vh] w-full max-w-2xl overflow-hidden rounded-2xl border border-[var(--border-default)] glass-modal shadow-2xl">
        {/* Sidebar */}
        <div className="w-44 shrink-0 border-r border-[var(--border-subtle)] p-3">
          <div className="mb-3 px-2 text-[13px] font-semibold text-[var(--text-primary)]">
            Settings
          </div>
          <nav className="space-y-1">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={cn(
                  'flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-[12.5px] font-medium transition-colors',
                  tab === t.id
                    ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                )}
              >
                {t.icon}
                <span>{t.label}</span>
              </button>
            ))}
          </nav>
        </div>

        {/* Content */}
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-3">
            <h2 className="text-[14px] font-semibold capitalize text-[var(--text-primary)]">
              {tab}
            </h2>
            <button
              type="button"
              onClick={close}
              aria-label="Close settings"
              className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="murmur-scroll flex-1 space-y-5 overflow-y-auto p-5">
            {tab === 'general' && (
              <>
                <div>
                  <label className="mb-1.5 block text-[12px] font-medium text-[var(--text-secondary)]">
                    Appearance
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {(['dark', 'light', 'system'] as ThemeMode[]).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => updateSettings({ theme: mode })}
                        className={cn(
                          'rounded-xl border py-2 text-[12.5px] font-medium capitalize transition-colors',
                          settings.theme === mode
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text-primary)]'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:border-[var(--border-default)]'
                        )}
                      >
                        {mode}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="mb-1.5 flex items-center justify-between">
                    <label className="text-[12px] font-medium text-[var(--text-secondary)]">
                      Murmuration Flock Intensity
                    </label>
                    <span className="font-mono text-[11.5px] text-[var(--text-muted)]">
                      {settings.flockIntensity === 0
                        ? 'Off'
                        : `${Math.round(settings.flockIntensity * 100)}%`}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={settings.flockIntensity}
                    onChange={(e) => updateSettings({ flockIntensity: Number(e.target.value) })}
                    className="w-full accent-[var(--accent)]"
                  />
                </div>

                <label className="flex cursor-pointer items-center justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3.5 py-2.5">
                  <div>
                    <div className="text-[12.5px] font-medium text-[var(--text-primary)]">
                      Press Enter to send
                    </div>
                    <div className="text-[11.5px] text-[var(--text-muted)]">
                      Use Shift+Enter for a newline (or Ctrl/⌘+Enter when disabled)
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.sendOnEnter}
                    onChange={(e) => updateSettings({ sendOnEnter: e.target.checked })}
                    className="h-4 w-4 accent-[var(--accent)]"
                  />
                </label>

                <div>
                  <label className="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]">
                    Default Workspace Folder
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={settings.defaultWorkspace}
                      onChange={(e) => updateSettings({ defaultWorkspace: e.target.value })}
                      className="h-9 flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 font-mono text-[12px] text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => pickFolder('defaultWorkspace')}
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 text-[12px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    >
                      <Folder className="h-3.5 w-3.5" />
                      <span>Browse</span>
                    </button>
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]">
                    Shared Memory Folder (optional)
                  </label>
                  <p className="mb-1.5 text-[11.5px] text-[var(--text-muted)]">
                    Passed via <code className="font-mono">--add-dir</code> so every agent can read shared markdown notes.
                  </p>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={settings.memoryDir ?? ''}
                      onChange={(e) => updateSettings({ memoryDir: e.target.value || undefined })}
                      placeholder="None"
                      className="h-9 flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 font-mono text-[12px] text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => pickFolder('memoryDir')}
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 text-[12px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    >
                      <Folder className="h-3.5 w-3.5" />
                      <span>Browse</span>
                    </button>
                  </div>
                </div>
              </>
            )}

            {tab === 'engine' && (
              <div className="space-y-4">
                <div>
                  <label className="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]">
                    Context Replay Window (messages)
                  </label>
                  <p className="mb-1.5 text-[11.5px] text-[var(--text-muted)]">
                    Recent conversation messages replayed when starting a fresh CLI session without resume.
                  </p>
                  <input
                    type="number"
                    min={4}
                    max={100}
                    value={settings.contextMessages}
                    onChange={(e) => updateSettings({ contextMessages: Math.max(4, Number(e.target.value) || 20) })}
                    className="h-9 w-32 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 font-mono text-[13px] text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]">
                    Run Timeout (minutes)
                  </label>
                  <p className="mb-1.5 text-[11.5px] text-[var(--text-muted)]">
                    Maximum duration before Murmur terminates a stalled agent process tree.
                  </p>
                  <input
                    type="number"
                    min={1}
                    max={180}
                    value={settings.timeoutMinutes}
                    onChange={(e) => updateSettings({ timeoutMinutes: Math.max(1, Number(e.target.value) || 30) })}
                    className="h-9 w-32 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-3 font-mono text-[13px] text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                  />
                </div>
              </div>
            )}

            {tab === 'runtimes' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <span className="text-[12px] font-medium text-[var(--text-secondary)]">
                    Detected Agent CLIs
                  </span>
                  <button
                    type="button"
                    onClick={handleRescan}
                    disabled={scanning}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 text-[12px] text-[var(--text-primary)] hover:border-[var(--border-default)]"
                  >
                    <RefreshCw className={cn('h-3.5 w-3.5', scanning && 'animate-spin')} />
                    <span>{scanning ? 'Scanning…' : 'Rescan'}</span>
                  </button>
                </div>

                <div className="space-y-2">
                  {runtimes.map((rt) => (
                    <div
                      key={rt.id}
                      className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2.5"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: rt.color }} />
                          <span className="text-[13px] font-semibold text-[var(--text-primary)]">
                            {rt.name}
                          </span>
                          {rt.status.detected ? (
                            <span className="rounded-full bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] text-emerald-400">
                              {rt.status.version || 'ready'}
                            </span>
                          ) : (
                            <span className="rounded-full bg-[var(--bg-active)] px-1.5 py-0.5 text-[10px] text-[var(--text-muted)]">
                              not installed
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 truncate font-mono text-[11px] text-[var(--text-muted)]">
                          {rt.status.detected
                            ? rt.status.executablePath
                            : rt.installHint || rt.status.error}
                        </div>
                      </div>

                      {!rt.builtin && (
                        <button
                          type="button"
                          onClick={() => deleteCustomRuntime(rt.id)}
                          title="Delete custom runtime"
                          className="rounded p-1.5 text-[var(--text-muted)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>

                {/* Custom Runtime YAML Editor */}
                <div className="border-t border-[var(--border-subtle)] pt-4">
                  <div className="mb-1.5 flex items-center justify-between">
                    <span className="text-[12px] font-semibold text-[var(--text-primary)]">
                      Add / Update Custom Runtime (YAML)
                    </span>
                    <button
                      type="button"
                      onClick={handleSaveCustomYaml}
                      className="inline-flex items-center gap-1 rounded-lg bg-[var(--accent-strong)] px-3 py-1 text-[12px] font-medium text-[var(--accent-fg)] hover:brightness-95"
                    >
                      {yamlSaved ? <Check className="h-3.5 w-3.5" /> : null}
                      <span>{yamlSaved ? 'Saved' : 'Save Runtime'}</span>
                    </button>
                  </div>
                  <textarea
                    rows={8}
                    value={yamlText}
                    onChange={(e) => setYamlText(e.target.value)}
                    spellCheck={false}
                    className="murmur-scroll w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-code)] p-3 font-mono text-[11.5px] leading-relaxed text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none select-text"
                  />
                  {yamlError && (
                    <p className="mt-1.5 text-[11.5px] text-[var(--danger)]">{yamlError}</p>
                  )}
                </div>
              </div>
            )}

            {tab === 'about' && (
              <div className="space-y-4">
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-4">
                  <div className="flex items-center gap-2.5">
                    <span
                      className="h-3 w-3 rounded-full"
                      style={{ background: 'linear-gradient(135deg, #D97757, #7C8CF8)' }}
                    />
                    <span className="text-[15px] font-semibold text-[var(--text-primary)]">
                      Murmur
                    </span>
                    <span className="font-mono text-[12px] text-[var(--text-muted)]">
                      v{appInfo?.version ?? '1.0.0'}
                    </span>
                  </div>
                  <p className="mt-2 text-[12.5px] text-[var(--text-secondary)]">
                    Open-source desktop messenger for your locally installed AI agent CLIs. No API keys — drives the tools you already signed into.
                  </p>
                  <div className="mt-3 space-y-1 font-mono text-[11.5px] text-[var(--text-muted)]">
                    <div>Platform: {appInfo?.platform ?? 'unknown'}</div>
                    <div className="truncate">Data dir: {appInfo?.userDataDir ?? '—'}</div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    updateSettings({ onboarded: false })
                    close()
                  }}
                  className="inline-flex items-center gap-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] px-3.5 py-2 text-[12.5px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-active)]"
                >
                  <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" />
                  <span>Replay Welcome & CLI Scan</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
