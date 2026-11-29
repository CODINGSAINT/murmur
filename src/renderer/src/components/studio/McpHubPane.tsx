import React, { useEffect, useMemo, useState } from 'react'
import {
  AlertCircle,
  ChevronDown,
  ChevronRight,
  Globe,
  Loader2,
  Plug,
  Plus,
  Power,
  RefreshCw,
  Server,
  Settings2,
  Terminal,
  Trash2,
  Wrench
} from 'lucide-react'
import type {
  McpConnection,
  McpConnectionDraft,
  McpHubServerStatus,
  McpTransport
} from '../../../../shared/types'
import { getApi } from '../../lib/api'
import { cn, formatRelativeTime } from '../../lib/utils'
import {
  CopyButton,
  FieldLabel,
  INPUT_STYLE,
  PRIMARY_BTN_STYLE,
  SECONDARY_BTN_STYLE,
  StatusPill,
  StudioModal
} from './StudioUi'

type CliClientTab = 'claude' | 'codex' | 'antigravity'

interface EditorState {
  open: boolean
  editingId?: string
  preset: 'aiawaaz' | 'canva' | 'custom'
  name: string
  description: string
  icon: string
  color: string
  transport: McpTransport
  url: string
  bearerToken: string
  extraHeadersText: string
  command: string
  argsText: string
  envText: string
  enabled: boolean
}

const DEFAULT_EDITOR: EditorState = {
  open: false,
  preset: 'custom',
  name: '',
  description: '',
  icon: '🔌',
  color: '#7C8CF8',
  transport: 'http',
  url: '',
  bearerToken: '',
  extraHeadersText: '',
  command: '',
  argsText: '',
  envText: '',
  enabled: true
}

const COLOR_SWATCHES = ['#7C8CF8', '#10A37F', '#D97757', '#06B6D4', '#EC4899', '#F59E0B', '#A855F7']

function parseKeyValueLines(raw: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed) continue
    const sep = trimmed.includes(':') ? ':' : '='
    const idx = trimmed.indexOf(sep)
    if (idx <= 0) continue
    const key = trimmed.slice(0, idx).trim()
    const val = trimmed.slice(idx + 1).trim()
    if (key) out[key] = val
  }
  return out
}

function serializeKeyValue(obj?: Record<string, string>, skipKey?: string): string {
  if (!obj) return ''
  return Object.entries(obj)
    .filter(([k]) => !skipKey || k.toLowerCase() !== skipKey.toLowerCase())
    .map(([k, v]) => `${k}: ${v}`)
    .join('\n')
}

export function McpHubPane(): React.JSX.Element {
  const [server, setServer] = useState<McpHubServerStatus | null>(null)
  const [connections, setConnections] = useState<McpConnection[]>([])
  const [loading, setLoading] = useState(true)
  const [togglingServer, setTogglingServer] = useState(false)
  const [testingIds, setTestingIds] = useState<Record<string, boolean>>({})
  const [expandedTools, setExpandedTools] = useState<Record<string, boolean>>({})
  const [clientTab, setClientTab] = useState<CliClientTab>('claude')
  const [editor, setEditor] = useState<EditorState>(DEFAULT_EDITOR)
  const [saving, setSaving] = useState(false)
  const [errorBanner, setErrorBanner] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    let unsub: (() => void) | undefined

    void (async () => {
      try {
        const api = await getApi()
        const state = await api.mcpGetState()
        if (!active) return
        setServer(state.server)
        setConnections(state.connections)
        setLoading(false)

        unsub = api.onEvent((evt) => {
          if (evt.type === 'mcp.changed') {
            setServer(evt.server)
            setConnections(evt.connections)
          }
        })
      } catch (err) {
        if (!active) return
        setErrorBanner(err instanceof Error ? err.message : 'Failed to load MCP Hub state')
        setLoading(false)
      }
    })()

    return () => {
      active = false
      unsub?.()
    }
  }, [])

  const endpoint = server?.endpoint ?? 'http://127.0.0.1:8787/mcp'

  const connectCommands = useMemo<Record<CliClientTab, { label: string; cmd: string; hint: string }>>(
    () => ({
      claude: {
        label: 'Claude Code',
        cmd: `claude mcp add --transport http murmur ${endpoint}`,
        hint: 'Adds Murmur as a local HTTP MCP server in Claude Code.'
      },
      codex: {
        label: 'Codex',
        cmd: `codex mcp add murmur --url ${endpoint}`,
        hint: 'Registers Murmur in Codex CLI MCP config.'
      },
      antigravity: {
        label: 'Antigravity',
        cmd: `agy mcp add murmur --transport http --url ${endpoint}`,
        hint: 'Connects Antigravity to Murmur tools (PostPilot, Production Desk, Narration, Brain).'
      }
    }),
    [endpoint]
  )

  const handleToggleServer = async (): Promise<void> => {
    if (!server) return
    setTogglingServer(true)
    setErrorBanner(null)
    try {
      const api = await getApi()
      const next = await api.mcpToggleServer(!server.running, server.port)
      setServer(next)
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to toggle MCP server')
    } finally {
      setTogglingServer(false)
    }
  }

  const handleTestConnection = async (id: string): Promise<void> => {
    setTestingIds((prev) => ({ ...prev, [id]: true }))
    setErrorBanner(null)
    try {
      const api = await getApi()
      const updated = await api.mcpTestConnection(id)
      setConnections((prev) => prev.map((c) => (c.id === updated.id ? updated : c)))
      if (updated.tools.length > 0) {
        setExpandedTools((prev) => ({ ...prev, [id]: true }))
      }
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Connection test failed')
    } finally {
      setTestingIds((prev) => ({ ...prev, [id]: false }))
    }
  }

  const handleDeleteConnection = async (id: string): Promise<void> => {
    setErrorBanner(null)
    try {
      const api = await getApi()
      await api.mcpDeleteConnection(id)
      setConnections((prev) => prev.filter((c) => c.id !== id))
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to delete MCP connection')
    }
  }

  const openConfigure = (conn: McpConnection): void => {
    const authHeader =
      Object.entries(conn.headers ?? {}).find(([k]) => k.toLowerCase() === 'authorization')?.[1] ?? ''
    const bearer = authHeader.replace(/^Bearer\s+/i, '')
    setEditor({
      open: true,
      editingId: conn.id,
      preset: conn.preset ?? 'custom',
      name: conn.name,
      description: conn.description ?? '',
      icon: conn.icon || '🔌',
      color: conn.color || '#7C8CF8',
      transport: conn.transport,
      url: conn.url ?? '',
      bearerToken: bearer,
      extraHeadersText: serializeKeyValue(conn.headers, 'authorization'),
      command: conn.command ?? '',
      argsText: (conn.args ?? []).join(' '),
      envText: serializeKeyValue(conn.env),
      enabled: conn.enabled
    })
  }

  const openNewCustom = (): void => {
    setEditor({ ...DEFAULT_EDITOR, open: true })
  }

  const handleSaveEditor = async (): Promise<void> => {
    if (!editor.name.trim()) return
    setSaving(true)
    setErrorBanner(null)
    try {
      const headers = parseKeyValueLines(editor.extraHeadersText)
      if (editor.bearerToken.trim()) {
        headers['Authorization'] = editor.bearerToken.trim().startsWith('Bearer ')
          ? editor.bearerToken.trim()
          : `Bearer ${editor.bearerToken.trim()}`
      }
      const env = parseKeyValueLines(editor.envText)
      const args = editor.argsText
        .trim()
        .split(/\s+/)
        .filter(Boolean)

      const draft: McpConnectionDraft = {
        id: editor.editingId,
        name: editor.name.trim(),
        preset: editor.preset,
        description: editor.description.trim() || undefined,
        icon: editor.icon.trim() || '🔌',
        color: editor.color,
        transport: editor.transport,
        url: editor.transport === 'http' ? editor.url.trim() || undefined : undefined,
        headers:
          editor.transport === 'http' && Object.keys(headers).length > 0 ? headers : undefined,
        command: editor.transport === 'stdio' ? editor.command.trim() || undefined : undefined,
        args: editor.transport === 'stdio' && args.length > 0 ? args : undefined,
        env: editor.transport === 'stdio' && Object.keys(env).length > 0 ? env : undefined,
        enabled: editor.enabled
      }

      const api = await getApi()
      const saved = await api.mcpSaveConnection(draft)
      setConnections((prev) => {
        const exists = prev.some((c) => c.id === saved.id)
        return exists ? prev.map((c) => (c.id === saved.id ? saved : c)) : [...prev, saved]
      })
      setEditor(DEFAULT_EDITOR)
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to save MCP connection')
    } finally {
      setSaving(false)
    }
  }

  const connectedCount = connections.filter((c) => c.status === 'connected').length

  return (
    <div className="h-full w-full flex flex-col overflow-hidden">
      {/* Header */}
      <div
        className="flex items-center justify-between gap-4 px-6 py-4 shrink-0"
        style={{ borderBottom: '1px solid var(--border-subtle)' }}
      >
        <div className="flex items-center gap-3 min-w-0">
          <div
            className="h-9 w-9 rounded-xl flex items-center justify-center shrink-0"
            style={{
              background: 'var(--bg-elevated)',
              border: '1px solid var(--border-default)'
            }}
          >
            <Plug className="h-4 w-4" style={{ color: 'var(--text-primary)' }} />
          </div>
          <div className="min-w-0">
            <h1 className="text-[16px] font-semibold tracking-tight" style={{ color: 'var(--text-primary)' }}>
              MCP Hub
            </h1>
            <p className="text-[12px] truncate" style={{ color: 'var(--text-muted)' }}>
              Unified local MCP server & external tool bridges ({connectedCount}/{connections.length} connected)
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={openNewCustom}
          className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-[12.5px] font-medium transition-opacity hover:opacity-90 cursor-pointer shrink-0"
          style={PRIMARY_BTN_STYLE}
        >
          <Plus className="h-3.5 w-3.5" />
          Add Custom MCP
        </button>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto murmur-scroll px-6 py-5 space-y-6">
        {errorBanner && (
          <div
            className="flex items-center gap-2.5 rounded-xl px-4 py-3 text-[12.5px]"
            style={{
              background: 'var(--danger-soft)',
              color: 'var(--danger)',
              border: '1px solid color-mix(in srgb, var(--danger) 30%, transparent)'
            }}
          >
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span className="flex-1">{errorBanner}</span>
            <button
              type="button"
              onClick={() => setErrorBanner(null)}
              className="text-[11px] underline cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Top Hero Glass Card: Murmur Unified MCP Server */}
        <section
          className="glass-elevated rounded-2xl p-5 space-y-4"
          style={{
            border: '1px solid var(--border-default)',
            boxShadow: 'var(--shadow-sm)'
          }}
        >
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1.5 min-w-0">
              <div className="flex items-center gap-2.5 flex-wrap">
                <Server className="h-4 w-4 shrink-0" style={{ color: 'var(--text-primary)' }} />
                <h2 className="text-[15px] font-semibold tracking-tight" style={{ color: 'var(--text-primary)' }}>
                  Murmur Unified MCP Server
                </h2>
                <StatusPill
                  tone={server?.running ? 'success' : 'neutral'}
                  dot
                  pulse={Boolean(server?.running)}
                >
                  {loading ? 'Loading…' : server?.running ? 'Running' : 'Stopped'}
                </StatusPill>
              </div>
              <p className="text-[12.5px]" style={{ color: 'var(--text-secondary)' }}>
                Exposes PostPilot, Production Desk, Narration Studio, and Shared Brain Vault to any MCP-compatible CLI agent.
              </p>
            </div>

            <button
              type="button"
              onClick={() => void handleToggleServer()}
              disabled={togglingServer || !server}
              className="inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-[12.5px] font-medium transition-all cursor-pointer disabled:opacity-50"
              style={
                server?.running
                  ? {
                      background: 'var(--danger-soft)',
                      color: 'var(--danger)',
                      border: '1px solid color-mix(in srgb, var(--danger) 28%, transparent)'
                    }
                  : PRIMARY_BTN_STYLE
              }
            >
              {togglingServer ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Power className="h-3.5 w-3.5" />
              )}
              {server?.running ? 'Stop Server' : 'Start Server'}
            </button>
          </div>

          {/* Endpoint + CLI one-liners */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5">
            <div
              className="lg:col-span-5 rounded-xl p-3.5 flex flex-col justify-between gap-2"
              style={{
                background: 'var(--bg-code)',
                border: '1px solid var(--border-subtle)'
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                  HTTP Endpoint
                </span>
                <CopyButton text={endpoint} label="Copy URL" />
              </div>
              <code
                className="font-mono text-[12.5px] select-text break-all"
                style={{ color: 'var(--text-primary)' }}
              >
                {endpoint}
              </code>
              <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                Port {server?.port ?? 8787} · Localhost only (127.0.0.1)
              </span>
            </div>

            <div
              className="lg:col-span-7 rounded-xl p-3.5 space-y-2.5"
              style={{
                background: 'var(--bg-code)',
                border: '1px solid var(--border-subtle)'
              }}
            >
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="inline-flex items-center gap-1 rounded-lg p-0.5" style={{ background: 'var(--bg-hover)' }}>
                  {(['claude', 'codex', 'antigravity'] as const).map((tab) => (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => setClientTab(tab)}
                      className="rounded-md px-2.5 py-1 text-[11.5px] font-medium transition-colors cursor-pointer"
                      style={
                        clientTab === tab
                          ? { background: 'var(--bg-elevated)', color: 'var(--text-primary)' }
                          : { color: 'var(--text-muted)' }
                      }
                    >
                      {connectCommands[tab].label}
                    </button>
                  ))}
                </div>
                <CopyButton text={connectCommands[clientTab].cmd} label="Copy Command" />
              </div>

              <div className="flex items-center gap-2 overflow-x-auto murmur-scroll py-0.5">
                <Terminal className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
                <code
                  className="font-mono text-[12px] whitespace-nowrap select-text"
                  style={{ color: 'var(--text-primary)' }}
                >
                  {connectCommands[clientTab].cmd}
                </code>
              </div>
              <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {connectCommands[clientTab].hint}
              </p>
            </div>
          </div>

          {/* Exposed Tools */}
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-[11.5px] font-medium" style={{ color: 'var(--text-secondary)' }}>
              <Wrench className="h-3.5 w-3.5" style={{ color: 'var(--text-muted)' }} />
              <span>Exposed Tools ({server?.exposedTools.length ?? 0})</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(server?.exposedTools ?? []).map((tool) => (
                <span
                  key={tool.name}
                  title={tool.description ?? tool.name}
                  className="inline-flex items-center rounded-lg px-2.5 py-1 font-mono text-[11.5px]"
                  style={{
                    background: 'var(--bg-surface)',
                    color: 'var(--text-secondary)',
                    border: '1px solid var(--border-subtle)'
                  }}
                >
                  {tool.name}
                </span>
              ))}
              {!loading && (server?.exposedTools.length ?? 0) === 0 && (
                <span className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                  Start the server to publish Murmur tools.
                </span>
              )}
            </div>
          </div>
        </section>

        {/* Connected MCP Services Grid */}
        <section className="space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[13.5px] font-semibold tracking-tight" style={{ color: 'var(--text-primary)' }}>
              Connected MCP Services
            </h2>
            <span className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
              {connections.length} configured
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {connections.map((conn) => {
              const isTesting = Boolean(testingIds[conn.id])
              const isExpanded = Boolean(expandedTools[conn.id])
              const isCustom = !conn.preset || conn.preset === 'custom'
              const statusTone =
                conn.status === 'connected'
                  ? 'success'
                  : conn.status === 'error'
                    ? 'danger'
                    : 'neutral'
              const statusLabel =
                conn.status === 'connected'
                  ? 'Connected'
                  : conn.status === 'error'
                    ? 'Error'
                    : 'Disconnected'

              return (
                <div
                  key={conn.id}
                  className="glass-surface rounded-2xl p-4 flex flex-col gap-3.5 transition-colors"
                  style={{ border: '1px solid var(--border-default)' }}
                >
                  {/* Top row */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <div
                        className="h-10 w-10 rounded-xl flex items-center justify-center text-[18px] shrink-0"
                        style={{
                          background: `color-mix(in srgb, ${conn.color || '#7C8CF8'} 16%, transparent)`,
                          border: `1px solid color-mix(in srgb, ${conn.color || '#7C8CF8'} 32%, transparent)`
                        }}
                      >
                        {conn.icon || '🔌'}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="text-[14px] font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
                            {conn.name}
                          </h3>
                          <span
                            className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-mono text-[10.5px] uppercase"
                            style={{
                              background: 'var(--bg-hover)',
                              color: 'var(--text-muted)',
                              border: '1px solid var(--border-subtle)'
                            }}
                          >
                            {conn.transport === 'http' ? (
                              <Globe className="h-2.5 w-2.5" />
                            ) : (
                              <Terminal className="h-2.5 w-2.5" />
                            )}
                            {conn.transport}
                          </span>
                        </div>
                        {conn.description && (
                          <p className="text-[12px] mt-0.5 line-clamp-2" style={{ color: 'var(--text-muted)' }}>
                            {conn.description}
                          </p>
                        )}
                      </div>
                    </div>

                    <StatusPill tone={statusTone} dot>
                      {statusLabel}
                    </StatusPill>
                  </div>

                  {/* Endpoint / Command preview */}
                  <div
                    className="rounded-lg px-3 py-2 font-mono text-[11.5px] truncate select-text"
                    style={{
                      background: 'var(--bg-code)',
                      color: 'var(--text-secondary)',
                      border: '1px solid var(--border-subtle)'
                    }}
                    title={
                      conn.transport === 'http'
                        ? conn.url || 'Not configured'
                        : `${conn.command ?? ''} ${(conn.args ?? []).join(' ')}`.trim() || 'Not configured'
                    }
                  >
                    {conn.transport === 'http'
                      ? conn.url || 'URL not configured'
                      : `${conn.command ?? ''} ${(conn.args ?? []).join(' ')}`.trim() || 'Command not configured'}
                  </div>

                  {conn.lastError && (
                    <div
                      className="rounded-lg px-3 py-2 text-[11.5px] flex items-start gap-2"
                      style={{
                        background: 'var(--danger-soft)',
                        color: 'var(--danger)'
                      }}
                    >
                      <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                      <span className="break-words">{conn.lastError}</span>
                    </div>
                  )}

                  {/* Actions */}
                  <div className="flex items-center justify-between gap-2 flex-wrap pt-0.5">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleTestConnection(conn.id)}
                        disabled={isTesting}
                        className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[12px] font-medium transition-colors cursor-pointer disabled:opacity-60"
                        style={SECONDARY_BTN_STYLE}
                      >
                        {isTesting ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <RefreshCw className="h-3.5 w-3.5" />
                        )}
                        Test Connection
                      </button>

                      <button
                        type="button"
                        onClick={() => openConfigure(conn)}
                        className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[12px] font-medium transition-colors cursor-pointer"
                        style={SECONDARY_BTN_STYLE}
                      >
                        <Settings2 className="h-3.5 w-3.5" />
                        Configure
                      </button>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="text-[11px]" style={{ color: 'var(--text-faint)' }}>
                        {formatRelativeTime(conn.updatedAt)}
                      </span>
                      {isCustom && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteConnection(conn.id)}
                          className="rounded-lg p-1.5 transition-colors cursor-pointer"
                          style={{ color: 'var(--danger)', background: 'var(--danger-soft)' }}
                          title="Delete custom MCP"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Discovered Tools expandable */}
                  <div style={{ borderTop: '1px solid var(--border-subtle)' }} className="pt-2.5">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedTools((prev) => ({ ...prev, [conn.id]: !prev[conn.id] }))
                      }
                      className="w-full flex items-center justify-between text-[11.5px] font-medium cursor-pointer"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      <span className="inline-flex items-center gap-1.5">
                        {isExpanded ? (
                          <ChevronDown className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronRight className="h-3.5 w-3.5" />
                        )}
                        Discovered Tools ({conn.tools.length})
                      </span>
                      <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                        {isExpanded ? 'Hide' : 'Show'}
                      </span>
                    </button>

                    {isExpanded && (
                      <div className="mt-2.5 space-y-1.5 max-h-44 overflow-y-auto murmur-scroll pr-1">
                        {conn.tools.length === 0 ? (
                          <p className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                            No tools discovered yet. Configure credentials and click Test Connection.
                          </p>
                        ) : (
                          conn.tools.map((t) => (
                            <div
                              key={t.name}
                              className="rounded-lg px-2.5 py-1.5"
                              style={{
                                background: 'var(--bg-code)',
                                border: '1px solid var(--border-subtle)'
                              }}
                            >
                              <div className="font-mono text-[11.5px] font-medium" style={{ color: 'var(--text-primary)' }}>
                                {t.name}
                              </div>
                              {t.description && (
                                <div className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                                  {t.description}
                                </div>
                              )}
                            </div>
                          ))
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        </section>
      </div>

      {/* Configure / Add Custom MCP Modal */}
      <StudioModal
        open={editor.open}
        onClose={() => setEditor(DEFAULT_EDITOR)}
        title={editor.editingId ? `Configure ${editor.name}` : 'Add Custom MCP Server'}
        subtitle="Connect any remote HTTP MCP server or local stdio command."
        footer={
          <>
            <button
              type="button"
              onClick={() => setEditor(DEFAULT_EDITOR)}
              className="rounded-xl px-3.5 py-2 text-[12.5px] font-medium cursor-pointer"
              style={SECONDARY_BTN_STYLE}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void handleSaveEditor()}
              disabled={saving || !editor.name.trim()}
              className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-[12.5px] font-medium cursor-pointer disabled:opacity-50"
              style={PRIMARY_BTN_STYLE}
            >
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Save Connection
            </button>
          </>
        }
      >
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5">
          <div className="sm:col-span-2">
            <FieldLabel>Icon</FieldLabel>
            <input
              type="text"
              value={editor.icon}
              onChange={(e) => setEditor((s) => ({ ...s, icon: e.target.value }))}
              className="w-full rounded-xl px-3 py-2 text-center text-[15px]"
              style={INPUT_STYLE}
              maxLength={4}
            />
          </div>
          <div className="sm:col-span-6">
            <FieldLabel>Service Name</FieldLabel>
            <input
              type="text"
              value={editor.name}
              onChange={(e) => setEditor((s) => ({ ...s, name: e.target.value }))}
              placeholder="e.g. Notion MCP"
              className="w-full rounded-xl px-3 py-2 text-[13px]"
              style={INPUT_STYLE}
            />
          </div>
          <div className="sm:col-span-4">
            <FieldLabel>Transport</FieldLabel>
            <div
              className="grid grid-cols-2 rounded-xl p-1"
              style={{ background: 'var(--bg-input)', border: '1px solid var(--border-default)' }}
            >
              {(['http', 'stdio'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setEditor((s) => ({ ...s, transport: t }))}
                  className={cn('rounded-lg py-1 text-[12px] font-medium uppercase cursor-pointer')}
                  style={
                    editor.transport === t
                      ? { background: 'var(--bg-elevated)', color: 'var(--text-primary)' }
                      : { color: 'var(--text-muted)' }
                  }
                >
                  {t}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div>
          <FieldLabel>Description</FieldLabel>
          <input
            type="text"
            value={editor.description}
            onChange={(e) => setEditor((s) => ({ ...s, description: e.target.value }))}
            placeholder="Short summary of what this MCP server provides"
            className="w-full rounded-xl px-3 py-2 text-[13px]"
            style={INPUT_STYLE}
          />
        </div>

        <div>
          <FieldLabel>Accent Color</FieldLabel>
          <div className="flex items-center gap-2">
            {COLOR_SWATCHES.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setEditor((s) => ({ ...s, color: c }))}
                className="h-6 w-6 rounded-full cursor-pointer transition-transform"
                style={{
                  background: c,
                  transform: editor.color === c ? 'scale(1.15)' : 'scale(1)',
                  outline: editor.color === c ? '2px solid var(--text-primary)' : 'none',
                  outlineOffset: 2
                }}
              />
            ))}
          </div>
        </div>

        {editor.transport === 'http' ? (
          <>
            <div>
              <FieldLabel hint="Streamable HTTP / SSE endpoint">Server URL</FieldLabel>
              <input
                type="url"
                value={editor.url}
                onChange={(e) => setEditor((s) => ({ ...s, url: e.target.value }))}
                placeholder="https://mcp.example.com/mcp"
                className="w-full rounded-xl px-3 py-2 font-mono text-[12.5px]"
                style={INPUT_STYLE}
              />
            </div>

            <div>
              <FieldLabel hint="Sent as Authorization: Bearer ...">Bearer Token / API Key</FieldLabel>
              <input
                type="password"
                value={editor.bearerToken}
                onChange={(e) => setEditor((s) => ({ ...s, bearerToken: e.target.value }))}
                placeholder="sk_live_..."
                className="w-full rounded-xl px-3 py-2 font-mono text-[12.5px]"
                style={INPUT_STYLE}
              />
            </div>

            <div>
              <FieldLabel hint="One per line: Header-Name: value">Additional Headers (Optional)</FieldLabel>
              <textarea
                rows={2}
                value={editor.extraHeadersText}
                onChange={(e) => setEditor((s) => ({ ...s, extraHeadersText: e.target.value }))}
                placeholder="X-Workspace-Id: ws_123"
                className="w-full rounded-xl px-3 py-2 font-mono text-[12px] resize-none"
                style={INPUT_STYLE}
              />
            </div>
          </>
        ) : (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5">
              <div className="sm:col-span-5">
                <FieldLabel>Command</FieldLabel>
                <input
                  type="text"
                  value={editor.command}
                  onChange={(e) => setEditor((s) => ({ ...s, command: e.target.value }))}
                  placeholder="npx"
                  className="w-full rounded-xl px-3 py-2 font-mono text-[12.5px]"
                  style={INPUT_STYLE}
                />
              </div>
              <div className="sm:col-span-7">
                <FieldLabel hint="Space-separated">Arguments</FieldLabel>
                <input
                  type="text"
                  value={editor.argsText}
                  onChange={(e) => setEditor((s) => ({ ...s, argsText: e.target.value }))}
                  placeholder="-y @modelcontextprotocol/server-filesystem C:\Notes"
                  className="w-full rounded-xl px-3 py-2 font-mono text-[12.5px]"
                  style={INPUT_STYLE}
                />
              </div>
            </div>

            <div>
              <FieldLabel hint="One per line: KEY=VALUE">Environment Variables (Optional)</FieldLabel>
              <textarea
                rows={2}
                value={editor.envText}
                onChange={(e) => setEditor((s) => ({ ...s, envText: e.target.value }))}
                placeholder="API_KEY=..."
                className="w-full rounded-xl px-3 py-2 font-mono text-[12px] resize-none"
                style={INPUT_STYLE}
              />
            </div>
          </>
        )}

        <label className="flex items-center gap-2.5 text-[12.5px] cursor-pointer" style={{ color: 'var(--text-secondary)' }}>
          <input
            type="checkbox"
            checked={editor.enabled}
            onChange={(e) => setEditor((s) => ({ ...s, enabled: e.target.checked }))}
          />
          Enable this MCP service
        </label>
      </StudioModal>
    </div>
  )
}
