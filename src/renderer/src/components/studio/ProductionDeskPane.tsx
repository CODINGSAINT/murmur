import React, { useEffect, useMemo, useState } from 'react'
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clapperboard,
  Code2,
  FolderOpen,
  FolderSearch,
  Layers,
  Loader2,
  Play,
  Plus,
  RotateCcw,
  Send,
  Sparkles,
  Trash2,
  Video
} from 'lucide-react'
import type {
  ProductionChannel,
  ProductionJob,
  ProductionJobStatus,
  ProductionPreset,
  ProductionScene,
  ProductionScript,
  ProductionState,
  ProductionStepName
} from '../../../../shared/types'
import { getApi } from '../../lib/api'
import { formatRelativeTime, shortPath } from '../../lib/utils'
import {
  baseName,
  FieldLabel,
  INPUT_STYLE,
  PRIMARY_BTN_STYLE,
  SECONDARY_BTN_STYLE,
  StatusPill,
  StudioModal,
  toFileUrl,
  type Tone
} from './StudioUi'

const STEPS: { key: ProductionStepName; label: string }[] = [
  { key: 'script', label: 'Script' },
  { key: 'voice', label: 'Voice' },
  { key: 'visuals', label: 'Visuals' },
  { key: 'render', label: 'Render' },
  { key: 'schedule', label: 'Schedule' }
]

const STARTER_TEMPLATES: Record<ProductionPreset, Omit<ProductionScript, 'id' | 'channelId'>> = {
  'broadcast-16x9': {
    title: 'AI Model Wire — Daily Dispatch',
    preset: 'broadcast-16x9',
    character: {
      name: 'Devika',
      description: 'Calm, sharp tech news anchor in a dark studio',
      voice: 'devika'
    },
    visibility: 'public',
    scenes: [
      {
        id: 'scene-1',
        headline: 'OPEN WEIGHTS JUST LEAPT AHEAD',
        say: 'Three labs dropped open-weight reasoning models in forty-eight hours, and inference costs just fell off a cliff.',
        visual: 'Wide broadcast desk with glowing benchmark chart comparing latency and cost per million tokens',
        characterOnScreen: true
      },
      {
        id: 'scene-2',
        headline: 'WHAT THIS MEANS FOR BUILDERS',
        say: 'If you are routing agents locally, you can now run fast tool-calling workflows on a single workstation GPU.',
        visual: 'Clean architectural diagram showing local MCP hub routing to agents with emerald status pulses',
        characterOnScreen: false
      }
    ]
  },
  'manga-9x16': {
    title: 'Midnight Incident — The 3 AM Cascade',
    preset: 'manga-9x16',
    character: {
      name: 'Rohan',
      description: 'Tired SRE narrating a real production outage in high-contrast ink manga style',
      voice: 'rohan'
    },
    visibility: 'public',
    scenes: [
      {
        id: 'scene-1',
        headline: '03:14 AM — PAGERDUTY FIRES',
        say: 'One innocent retry loop turned a two-second cache hiccup into a full checkout blackout.',
        visual: 'Vertical manga panel of glowing red terminal alerts reflecting in glasses at 3 AM, dramatic speed lines',
        characterOnScreen: true
      },
      {
        id: 'scene-2',
        headline: 'THE ONE-LINE FIX',
        say: 'Adding exponential backoff with jitter dropped database CPU from ninety-nine percent to twelve in thirty seconds.',
        visual: 'High-contrast manga split panel showing crashing graph snapping flat to calm emerald baseline',
        characterOnScreen: false
      }
    ]
  }
}

function jobTone(status: ProductionJobStatus): Tone {
  switch (status) {
    case 'completed':
      return 'success'
    case 'running':
      return 'warning'
    case 'failed':
      return 'danger'
    case 'held':
      return 'neutral'
    default:
      return 'accent'
  }
}

export function ProductionDeskPane(): React.JSX.Element {
  const [state, setState] = useState<ProductionState | null>(null)
  const [scanning, setScanning] = useState(false)
  const [busyJobId, setBusyJobId] = useState<string | null>(null)
  const [expandedLogs, setExpandedLogs] = useState<Record<string, boolean>>({})
  const [errorBanner, setErrorBanner] = useState<string | null>(null)

  // Channel modal
  const [channelModalOpen, setChannelModalOpen] = useState(false)
  const [chId, setChId] = useState('')
  const [chName, setChName] = useState('')
  const [chPreset, setChPreset] = useState<ProductionPreset>('broadcast-16x9')
  const [chVoice, setChVoice] = useState('devika')
  const [chScriptDir, setChScriptDir] = useState('')
  const [chAutoSchedule, setChAutoSchedule] = useState(true)

  // New Episode modal
  const [episodeOpen, setEpisodeOpen] = useState(false)
  const [editorMode, setEditorMode] = useState<'structured' | 'json'>('structured')
  const [epChannelId, setEpChannelId] = useState('')
  const [epPreset, setEpPreset] = useState<ProductionPreset>('broadcast-16x9')
  const [epTitle, setEpTitle] = useState('')
  const [epCharName, setEpCharName] = useState('Devika')
  const [epCharVoice, setEpCharVoice] = useState('devika')
  const [epCharDesc, setEpCharDesc] = useState('')
  const [epScenes, setEpScenes] = useState<ProductionScene[]>([
    { id: 'scene-1', headline: '', say: '', visual: '' }
  ])
  const [epJson, setEpJson] = useState('')
  const [submittingEp, setSubmittingEp] = useState(false)

  useEffect(() => {
    let active = true
    let unsub: (() => void) | undefined

    void (async () => {
      try {
        const api = await getApi()
        const initial = await api.prodGetState()
        if (!active) return
        setState(initial)

        unsub = api.onEvent((evt) => {
          if (evt.type === 'production.changed') {
            setState(evt.state)
          }
        })
      } catch (err) {
        if (!active) return
        setErrorBanner(err instanceof Error ? err.message : 'Failed to load Production Desk')
      }
    })()

    return () => {
      active = false
      unsub?.()
    }
  }, [])

  const channels = state?.channels ?? []
  const jobs = useMemo(
    () => [...(state?.jobs ?? [])].sort((a, b) => b.createdAt - a.createdAt),
    [state?.jobs]
  )

  const channelById = useMemo(() => {
    const m = new Map<string, ProductionChannel>()
    for (const c of channels) m.set(c.id, c)
    return m
  }, [channels])

  const handleScanFolders = async (): Promise<void> => {
    setScanning(true)
    setErrorBanner(null)
    try {
      const api = await getApi()
      const next = await api.prodScanFolders()
      setState(next)
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Folder scan failed')
    } finally {
      setScanning(false)
    }
  }

  const handlePickChannelFolder = async (ch: ProductionChannel): Promise<void> => {
    try {
      const api = await getApi()
      const dir = await api.pickDirectory(ch.scriptDir)
      if (!dir) return
      const next = await api.prodSaveChannel({ ...ch, scriptDir: dir })
      setState(next)
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to update script folder')
    }
  }

  const handleToggleAutoSchedule = async (ch: ProductionChannel): Promise<void> => {
    try {
      const api = await getApi()
      const next = await api.prodSaveChannel({ ...ch, autoSchedule: !ch.autoSchedule })
      setState(next)
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to update channel')
    }
  }

  const openAddChannel = (): void => {
    setChId('')
    setChName('')
    setChPreset('broadcast-16x9')
    setChVoice('devika')
    setChScriptDir('')
    setChAutoSchedule(true)
    setChannelModalOpen(true)
  }

  const handleSaveChannel = async (): Promise<void> => {
    if (!chName.trim()) return
    try {
      const api = await getApi()
      const id =
        chId ||
        chName
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '') ||
        `channel-${Date.now()}`
      const next = await api.prodSaveChannel({
        id,
        name: chName.trim(),
        preset: chPreset,
        scriptDir: chScriptDir || undefined,
        autoSchedule: chAutoSchedule,
        defaultVoice: chVoice.trim() || 'devika'
      })
      setState(next)
      setChannelModalOpen(false)
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to save channel')
    }
  }

  const handleJobAction = async (
    jobId: string,
    action: 'run' | 'resume' | 'schedule' | 'delete'
  ): Promise<void> => {
    setBusyJobId(jobId)
    setErrorBanner(null)
    try {
      const api = await getApi()
      const next = await api.prodJobAction(jobId, action)
      setState(next)
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : `Job action "${action}" failed`)
    } finally {
      setBusyJobId(null)
    }
  }

  const openNewEpisode = (): void => {
    const first = channels[0]
    const preset = first?.preset ?? 'broadcast-16x9'
    setEpChannelId(first?.id ?? '')
    setEpPreset(preset)
    setEpTitle('')
    setEpCharName(preset === 'manga-9x16' ? 'Rohan' : 'Devika')
    setEpCharVoice(first?.defaultVoice ?? 'devika')
    setEpCharDesc('')
    setEpScenes([{ id: 'scene-1', headline: '', say: '', visual: '', characterOnScreen: true }])
    setEditorMode('structured')
    setEpisodeOpen(true)
  }

  const loadStarterTemplate = (preset: ProductionPreset): void => {
    const tpl = STARTER_TEMPLATES[preset]
    const matchingCh = channels.find((c) => c.preset === preset) ?? channels[0]
    setEpChannelId(matchingCh?.id ?? epChannelId)
    setEpPreset(preset)
    setEpTitle(tpl.title)
    setEpCharName(tpl.character.name)
    setEpCharVoice(matchingCh?.defaultVoice || tpl.character.voice)
    setEpCharDesc(tpl.character.description)
    setEpScenes(tpl.scenes.map((s) => ({ ...s })))
    if (editorMode === 'json') {
      const full: ProductionScript = {
        id: `ep-${Date.now()}`,
        channelId: matchingCh?.id ?? 'default',
        ...tpl
      }
      setEpJson(JSON.stringify(full, null, 2))
    }
  }

  const buildCurrentScript = (): ProductionScript => ({
    id: `ep-${Date.now()}`,
    channelId: epChannelId || channels[0]?.id || 'default',
    title: epTitle.trim() || 'Untitled Episode',
    preset: epPreset,
    character: {
      name: epCharName.trim() || 'Host',
      description: epCharDesc.trim() || 'Studio narrator',
      voice: epCharVoice.trim() || 'devika'
    },
    scenes: epScenes.map((s, idx) => ({
      ...s,
      id: s.id || `scene-${idx + 1}`
    }))
  })

  const switchEditorMode = (nextMode: 'structured' | 'json'): void => {
    if (nextMode === 'json') {
      setEpJson(JSON.stringify(buildCurrentScript(), null, 2))
      setEditorMode('json')
    } else {
      try {
        const parsed = JSON.parse(epJson) as Partial<ProductionScript>
        if (parsed.title) setEpTitle(parsed.title)
        if (parsed.preset) setEpPreset(parsed.preset)
        if (parsed.channelId) setEpChannelId(parsed.channelId)
        if (parsed.character) {
          setEpCharName(parsed.character.name ?? epCharName)
          setEpCharVoice(parsed.character.voice ?? epCharVoice)
          setEpCharDesc(parsed.character.description ?? epCharDesc)
        }
        if (Array.isArray(parsed.scenes) && parsed.scenes.length > 0) {
          setEpScenes(parsed.scenes)
        }
        setEditorMode('structured')
      } catch {
        setErrorBanner('JSON is invalid — fix syntax before switching back to Scene Editor.')
      }
    }
  }

  const handleSubmitEpisode = async (): Promise<void> => {
    setSubmittingEp(true)
    setErrorBanner(null)
    try {
      let script: ProductionScript
      if (editorMode === 'json') {
        script = JSON.parse(epJson) as ProductionScript
      } else {
        script = buildCurrentScript()
      }
      if (!script.title?.trim() || !script.scenes?.length) {
        setErrorBanner('Provide an episode title and at least one scene.')
        setSubmittingEp(false)
        return
      }
      const api = await getApi()
      await api.prodSubmitScript(script)
      const refreshed = await api.prodGetState()
      setState(refreshed)
      setEpisodeOpen(false)
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to submit episode script')
    } finally {
      setSubmittingEp(false)
    }
  }

  return (
    <div className="h-full w-full flex flex-col overflow-hidden">
      {/* Header */}
      <div
        className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 shrink-0"
        style={{ borderBottom: '1px solid var(--border-subtle)' }}
      >
        <div className="flex items-center gap-3 flex-wrap min-w-0">
          <div
            className="h-9 w-9 rounded-xl flex items-center justify-center shrink-0"
            style={{
              background: 'var(--bg-elevated)',
              border: '1px solid var(--border-default)'
            }}
          >
            <Clapperboard className="h-4 w-4" style={{ color: 'var(--text-primary)' }} />
          </div>
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="text-[16px] font-semibold tracking-tight" style={{ color: 'var(--text-primary)' }}>
                Production Desk
              </h1>
              <StatusPill tone={state?.ffmpegAvailable ? 'success' : 'danger'} dot>
                FFmpeg {state?.ffmpegAvailable ? 'OK' : 'Missing'}
              </StatusPill>
              <StatusPill tone={state?.ffprobeAvailable ? 'success' : 'danger'} dot>
                FFprobe {state?.ffprobeAvailable ? 'OK' : 'Missing'}
              </StatusPill>
            </div>
            <p className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
              Automated Script → Voice → Visuals → Render → PostPilot video pipeline
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void handleScanFolders()}
            disabled={scanning}
            className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-[12.5px] font-medium cursor-pointer disabled:opacity-60"
            style={SECONDARY_BTN_STYLE}
          >
            {scanning ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <FolderSearch className="h-3.5 w-3.5" />
            )}
            Scan Folders
          </button>
          <button
            type="button"
            onClick={openNewEpisode}
            className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-[12.5px] font-medium cursor-pointer"
            style={PRIMARY_BTN_STYLE}
          >
            <Plus className="h-3.5 w-3.5" />
            New Episode
          </button>
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto murmur-scroll px-6 py-5 space-y-6">
        {errorBanner && (
          <div
            className="flex items-center gap-2.5 rounded-xl px-4 py-2.5 text-[12.5px]"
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

        {/* Channels Strip */}
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[13.5px] font-semibold tracking-tight" style={{ color: 'var(--text-primary)' }}>
              Channels
            </h2>
            <button
              type="button"
              onClick={openAddChannel}
              className="inline-flex items-center gap-1 text-[12px] font-medium cursor-pointer"
              style={{ color: 'var(--text-secondary)' }}
            >
              <Plus className="h-3.5 w-3.5" />
              Add Channel
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {channels.map((ch) => (
              <div
                key={ch.id}
                className="glass-surface rounded-2xl p-4 flex flex-col gap-3"
                style={{ border: '1px solid var(--border-default)' }}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="text-[14px] font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
                      {ch.name}
                    </h3>
                    <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                      <StatusPill tone="accent">
                        {ch.preset === 'broadcast-16x9' ? '16:9 Broadcast' : '9:16 Manga'}
                      </StatusPill>
                      <span className="text-[11px] font-mono" style={{ color: 'var(--text-muted)' }}>
                        voice: {ch.defaultVoice}
                      </span>
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => void handlePickChannelFolder(ch)}
                  className="w-full rounded-xl px-3 py-2 text-left flex items-center gap-2 text-[11.5px] font-mono transition-colors cursor-pointer"
                  style={{
                    background: 'var(--bg-code)',
                    color: ch.scriptDir ? 'var(--text-secondary)' : 'var(--text-muted)',
                    border: '1px solid var(--border-subtle)'
                  }}
                  title={ch.scriptDir || 'Click to choose script watch folder'}
                >
                  <FolderOpen className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">
                    {ch.scriptDir ? shortPath(ch.scriptDir) : 'Pick script folder…'}
                  </span>
                </button>

                <label
                  className="flex items-center justify-between gap-2 text-[12px] cursor-pointer pt-0.5"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <span>Auto-schedule to PostPilot</span>
                  <input
                    type="checkbox"
                    checked={ch.autoSchedule}
                    onChange={() => void handleToggleAutoSchedule(ch)}
                  />
                </label>
              </div>
            ))}
          </div>
        </section>

        {/* Pipeline Queue */}
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[13.5px] font-semibold tracking-tight" style={{ color: 'var(--text-primary)' }}>
              Pipeline Queue ({jobs.length})
            </h2>
          </div>

          {jobs.length === 0 ? (
            <div
              className="glass-surface rounded-2xl p-10 text-center space-y-2"
              style={{ border: '1px solid var(--border-subtle)' }}
            >
              <Layers className="h-6 w-6 mx-auto" style={{ color: 'var(--text-muted)' }} />
              <p className="text-[13.5px] font-medium" style={{ color: 'var(--text-primary)' }}>
                No episodes in the queue yet
              </p>
              <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                Drop a script JSON in a channel folder and click Scan Folders, or create an episode directly.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {jobs.map((job: ProductionJob) => {
                const ch = channelById.get(job.channelId)
                const isBusy = busyJobId === job.id
                const logsOpen = Boolean(expandedLogs[job.id])
                const videoUrl = toFileUrl(job.outputMp4Path)

                return (
                  <div
                    key={job.id}
                    className="glass-elevated rounded-2xl p-5 space-y-4"
                    style={{
                      border: '1px solid var(--border-default)',
                      boxShadow: 'var(--shadow-sm)'
                    }}
                  >
                    {/* Top row */}
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="text-[14.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                            {job.title}
                          </h3>
                          <StatusPill
                            tone={jobTone(job.status)}
                            dot
                            pulse={job.status === 'running'}
                          >
                            {job.status}
                          </StatusPill>
                          <span
                            className="rounded-md px-2 py-0.5 text-[11px]"
                            style={{
                              background: 'var(--bg-hover)',
                              color: 'var(--text-muted)'
                            }}
                          >
                            {ch?.name ?? job.channelId} ·{' '}
                            {job.preset === 'broadcast-16x9' ? '16:9' : '9:16'}
                          </span>
                        </div>
                        <p className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                          Updated {formatRelativeTime(job.updatedAt)}
                          {job.outputMp4Path ? ` · ${baseName(job.outputMp4Path)}` : ''}
                        </p>
                      </div>

                      {/* Job Actions */}
                      <div className="flex items-center gap-2 flex-wrap">
                        {(job.status === 'queued' || job.status === 'held') && (
                          <button
                            type="button"
                            onClick={() => void handleJobAction(job.id, 'run')}
                            disabled={isBusy}
                            className="inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[12px] font-medium cursor-pointer disabled:opacity-50"
                            style={PRIMARY_BTN_STYLE}
                          >
                            <Play className="h-3.5 w-3.5" />
                            Run
                          </button>
                        )}
                        {job.status === 'failed' && (
                          <button
                            type="button"
                            onClick={() => void handleJobAction(job.id, 'resume')}
                            disabled={isBusy}
                            className="inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[12px] font-medium cursor-pointer disabled:opacity-50"
                            style={PRIMARY_BTN_STYLE}
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            Resume
                          </button>
                        )}
                        {job.outputMp4Path && !job.postPilotPostId && (
                          <button
                            type="button"
                            onClick={() => void handleJobAction(job.id, 'schedule')}
                            disabled={isBusy}
                            className="inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[12px] font-medium cursor-pointer disabled:opacity-50"
                            style={SECONDARY_BTN_STYLE}
                          >
                            <Send className="h-3.5 w-3.5" />
                            Send to PostPilot
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleJobAction(job.id, 'delete')}
                          disabled={isBusy}
                          className="rounded-xl p-1.5 cursor-pointer"
                          style={{ color: 'var(--danger)', background: 'var(--danger-soft)' }}
                          title="Delete job"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* 5-step horizontal progress */}
                    <div className="grid grid-cols-5 gap-2">
                      {STEPS.map((step) => {
                        const st = job.steps[step.key] ?? 'pending'
                        const color =
                          st === 'done'
                            ? 'var(--success)'
                            : st === 'running'
                              ? 'var(--warning)'
                              : st === 'error'
                                ? 'var(--danger)'
                                : 'var(--text-muted)'
                        return (
                          <div
                            key={step.key}
                            className="rounded-xl px-2.5 py-2 flex items-center gap-2"
                            style={{
                              background:
                                st === 'pending' || st === 'skipped'
                                  ? 'var(--bg-surface)'
                                  : `color-mix(in srgb, ${color} 12%, transparent)`,
                              border: `1px solid ${
                                st === 'pending' || st === 'skipped'
                                  ? 'var(--border-subtle)'
                                  : `color-mix(in srgb, ${color} 32%, transparent)`
                              }`
                            }}
                          >
                            {st === 'done' ? (
                              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" style={{ color }} />
                            ) : st === 'running' ? (
                              <Loader2
                                className="h-3.5 w-3.5 shrink-0 animate-spin"
                                style={{ color }}
                              />
                            ) : st === 'error' ? (
                              <AlertCircle className="h-3.5 w-3.5 shrink-0" style={{ color }} />
                            ) : (
                              <span
                                className="h-2 w-2 rounded-full shrink-0"
                                style={{ background: 'var(--border-strong)' }}
                              />
                            )}
                            <span
                              className="text-[11.5px] font-medium truncate"
                              style={{ color: st === 'pending' ? 'var(--text-muted)' : 'var(--text-primary)' }}
                            >
                              {step.label}
                            </span>
                          </div>
                        )
                      })}
                    </div>

                    {job.error && (
                      <div
                        className="rounded-xl px-3.5 py-2.5 text-[12px] flex items-start gap-2"
                        style={{ background: 'var(--danger-soft)', color: 'var(--danger)' }}
                      >
                        <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                        <span className="break-words">{job.error}</span>
                      </div>
                    )}

                    {/* Inline Video Preview when outputMp4Path exists */}
                    {videoUrl && job.outputMp4Path && (
                      <div
                        className="rounded-xl p-3 space-y-2.5"
                        style={{
                          background: 'var(--bg-code)',
                          border: '1px solid var(--border-subtle)'
                        }}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className="inline-flex items-center gap-1.5 text-[12px] font-medium"
                            style={{ color: 'var(--text-primary)' }}
                          >
                            <Video className="h-3.5 w-3.5" style={{ color: 'var(--success)' }} />
                            Rendered Preview · {baseName(job.outputMp4Path)}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              void getApi().then((api) => api.revealPath(job.outputMp4Path!))
                            }}
                            className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11.5px] font-medium cursor-pointer"
                            style={SECONDARY_BTN_STYLE}
                          >
                            <FolderOpen className="h-3.5 w-3.5" />
                            Reveal in Explorer
                          </button>
                        </div>
                        <video
                          controls
                          src={videoUrl}
                          className="w-full max-h-[320px] rounded-lg"
                          style={{ background: 'var(--bg-surface-solid)' }}
                        />
                      </div>
                    )}

                    {/* Expandable Logs */}
                    <div style={{ borderTop: '1px solid var(--border-subtle)' }} className="pt-2.5">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedLogs((prev) => ({ ...prev, [job.id]: !prev[job.id] }))
                        }
                        className="inline-flex items-center gap-1.5 text-[11.5px] font-medium cursor-pointer"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        {logsOpen ? (
                          <ChevronDown className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronRight className="h-3.5 w-3.5" />
                        )}
                        Pipeline Logs ({job.logs.length})
                      </button>

                      {logsOpen && (
                        <div
                          className="mt-2 rounded-xl p-3 font-mono text-[11.5px] max-h-48 overflow-y-auto murmur-scroll space-y-1 select-text"
                          style={{
                            background: 'var(--bg-code)',
                            color: 'var(--text-secondary)',
                            border: '1px solid var(--border-subtle)'
                          }}
                        >
                          {job.logs.length === 0 ? (
                            <span style={{ color: 'var(--text-muted)' }}>No log output yet.</span>
                          ) : (
                            job.logs.map((line, i) => <div key={i}>{line}</div>)
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </section>
      </div>

      {/* Add Channel Modal */}
      <StudioModal
        open={channelModalOpen}
        onClose={() => setChannelModalOpen(false)}
        title="Add Production Channel"
        subtitle="Configure a show preset, default voice, and watched script folder."
        footer={
          <>
            <button
              type="button"
              onClick={() => setChannelModalOpen(false)}
              className="rounded-xl px-3.5 py-2 text-[12.5px] font-medium cursor-pointer"
              style={SECONDARY_BTN_STYLE}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void handleSaveChannel()}
              disabled={!chName.trim()}
              className="rounded-xl px-4 py-2 text-[12.5px] font-medium cursor-pointer disabled:opacity-50"
              style={PRIMARY_BTN_STYLE}
            >
              Save Channel
            </button>
          </>
        }
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div>
            <FieldLabel>Channel Name</FieldLabel>
            <input
              type="text"
              value={chName}
              onChange={(e) => setChName(e.target.value)}
              placeholder="e.g. The Model Wire"
              className="w-full rounded-xl px-3 py-2 text-[13px]"
              style={INPUT_STYLE}
            />
          </div>
          <div>
            <FieldLabel>Video Preset</FieldLabel>
            <select
              value={chPreset}
              onChange={(e) => setChPreset(e.target.value as ProductionPreset)}
              className="w-full rounded-xl px-3 py-2 text-[13px]"
              style={INPUT_STYLE}
            >
              <option value="broadcast-16x9">16:9 Broadcast</option>
              <option value="manga-9x16">9:16 Manga / Shorts</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div>
            <FieldLabel>Default Voice</FieldLabel>
            <input
              type="text"
              value={chVoice}
              onChange={(e) => setChVoice(e.target.value)}
              placeholder="devika"
              className="w-full rounded-xl px-3 py-2 text-[13px]"
              style={INPUT_STYLE}
            />
          </div>
          <div>
            <FieldLabel>Script Folder (Optional)</FieldLabel>
            <button
              type="button"
              onClick={() => {
                void getApi()
                  .then((api) => api.pickDirectory(chScriptDir || undefined))
                  .then((dir) => {
                    if (dir) setChScriptDir(dir)
                  })
              }}
              className="w-full rounded-xl px-3 py-2 text-left text-[12px] font-mono truncate cursor-pointer"
              style={INPUT_STYLE}
            >
              {chScriptDir ? shortPath(chScriptDir) : 'Choose folder…'}
            </button>
          </div>
        </div>

        <label className="flex items-center gap-2 text-[12.5px] cursor-pointer" style={{ color: 'var(--text-secondary)' }}>
          <input
            type="checkbox"
            checked={chAutoSchedule}
            onChange={(e) => setChAutoSchedule(e.target.checked)}
          />
          Auto-schedule finished renders to PostPilot
        </label>
      </StudioModal>

      {/* New Episode / Scene Script Editor Modal */}
      <StudioModal
        open={episodeOpen}
        onClose={() => setEpisodeOpen(false)}
        title="New Episode Script"
        subtitle="Build structured scenes or load a 1-click starter template."
        maxWidth="max-w-3xl"
        footer={
          <>
            <button
              type="button"
              onClick={() => setEpisodeOpen(false)}
              className="rounded-xl px-3.5 py-2 text-[12.5px] font-medium cursor-pointer"
              style={SECONDARY_BTN_STYLE}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void handleSubmitEpisode()}
              disabled={submittingEp}
              className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-[12.5px] font-medium cursor-pointer disabled:opacity-50"
              style={PRIMARY_BTN_STYLE}
            >
              {submittingEp && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Submit to Pipeline
            </button>
          </>
        }
      >
        {/* Starter template bar + mode switcher */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => loadStarterTemplate('broadcast-16x9')}
              className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11.5px] font-medium cursor-pointer"
              style={SECONDARY_BTN_STYLE}
            >
              <Sparkles className="h-3.5 w-3.5" />
              Load 16:9 Broadcast Starter
            </button>
            <button
              type="button"
              onClick={() => loadStarterTemplate('manga-9x16')}
              className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11.5px] font-medium cursor-pointer"
              style={SECONDARY_BTN_STYLE}
            >
              <Sparkles className="h-3.5 w-3.5" />
              Load 9:16 Manga Starter
            </button>
          </div>

          <div
            className="inline-flex rounded-lg p-0.5"
            style={{ background: 'var(--bg-input)', border: '1px solid var(--border-subtle)' }}
          >
            <button
              type="button"
              onClick={() => switchEditorMode('structured')}
              className="rounded-md px-2.5 py-1 text-[11.5px] font-medium cursor-pointer"
              style={
                editorMode === 'structured'
                  ? { background: 'var(--bg-elevated)', color: 'var(--text-primary)' }
                  : { color: 'var(--text-muted)' }
              }
            >
              Scenes
            </button>
            <button
              type="button"
              onClick={() => switchEditorMode('json')}
              className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11.5px] font-medium cursor-pointer"
              style={
                editorMode === 'json'
                  ? { background: 'var(--bg-elevated)', color: 'var(--text-primary)' }
                  : { color: 'var(--text-muted)' }
              }
            >
              <Code2 className="h-3 w-3" />
              JSON
            </button>
          </div>
        </div>

        {editorMode === 'json' ? (
          <div>
            <FieldLabel hint="ProductionScript JSON">Raw Script JSON</FieldLabel>
            <textarea
              rows={16}
              value={epJson}
              onChange={(e) => setEpJson(e.target.value)}
              className="w-full rounded-xl p-3 font-mono text-[12px] murmur-scroll"
              style={INPUT_STYLE}
            />
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              <div className="sm:col-span-5">
                <FieldLabel>Channel</FieldLabel>
                <select
                  value={epChannelId}
                  onChange={(e) => {
                    const nextId = e.target.value
                    setEpChannelId(nextId)
                    const found = channels.find((c) => c.id === nextId)
                    if (found) {
                      setEpPreset(found.preset)
                      setEpCharVoice(found.defaultVoice)
                    }
                  }}
                  className="w-full rounded-xl px-3 py-2 text-[13px]"
                  style={INPUT_STYLE}
                >
                  {channels.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-4">
                <FieldLabel>Preset</FieldLabel>
                <select
                  value={epPreset}
                  onChange={(e) => setEpPreset(e.target.value as ProductionPreset)}
                  className="w-full rounded-xl px-3 py-2 text-[13px]"
                  style={INPUT_STYLE}
                >
                  <option value="broadcast-16x9">16:9 Broadcast</option>
                  <option value="manga-9x16">9:16 Manga</option>
                </select>
              </div>
              <div className="sm:col-span-3">
                <FieldLabel>Voice</FieldLabel>
                <input
                  type="text"
                  value={epCharVoice}
                  onChange={(e) => setEpCharVoice(e.target.value)}
                  className="w-full rounded-xl px-3 py-2 text-[13px]"
                  style={INPUT_STYLE}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              <div className="sm:col-span-7">
                <FieldLabel>Episode Title</FieldLabel>
                <input
                  type="text"
                  value={epTitle}
                  onChange={(e) => setEpTitle(e.target.value)}
                  placeholder="Episode title"
                  className="w-full rounded-xl px-3 py-2 text-[13px]"
                  style={INPUT_STYLE}
                />
              </div>
              <div className="sm:col-span-5">
                <FieldLabel>Character / Host Name</FieldLabel>
                <input
                  type="text"
                  value={epCharName}
                  onChange={(e) => setEpCharName(e.target.value)}
                  placeholder="Devika"
                  className="w-full rounded-xl px-3 py-2 text-[13px]"
                  style={INPUT_STYLE}
                />
              </div>
            </div>

            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <FieldLabel>Scenes ({epScenes.length})</FieldLabel>
                <button
                  type="button"
                  onClick={() =>
                    setEpScenes((prev) => [
                      ...prev,
                      {
                        id: `scene-${prev.length + 1}`,
                        headline: '',
                        say: '',
                        visual: ''
                      }
                    ])
                  }
                  className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11.5px] font-medium cursor-pointer"
                  style={SECONDARY_BTN_STYLE}
                >
                  <Plus className="h-3 w-3" />
                  Add Scene
                </button>
              </div>

              {epScenes.map((scene, idx) => (
                <div
                  key={scene.id + idx}
                  className="rounded-xl p-3.5 space-y-2.5"
                  style={{
                    background: 'var(--bg-surface)',
                    border: '1px solid var(--border-subtle)'
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11.5px] font-semibold" style={{ color: 'var(--text-secondary)' }}>
                      Scene {idx + 1}
                    </span>
                    {epScenes.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          setEpScenes((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="text-[11px] cursor-pointer"
                        style={{ color: 'var(--danger)' }}
                      >
                        Remove
                      </button>
                    )}
                  </div>

                  <input
                    type="text"
                    value={scene.headline}
                    onChange={(e) =>
                      setEpScenes((prev) =>
                        prev.map((s, i) => (i === idx ? { ...s, headline: e.target.value } : s))
                      )
                    }
                    placeholder="Headline / Lower-third text"
                    className="w-full rounded-lg px-3 py-1.5 text-[12.5px]"
                    style={INPUT_STYLE}
                  />
                  <textarea
                    rows={2}
                    value={scene.say}
                    onChange={(e) =>
                      setEpScenes((prev) =>
                        prev.map((s, i) => (i === idx ? { ...s, say: e.target.value } : s))
                      )
                    }
                    placeholder="Narration line (what the voice reads)"
                    className="w-full rounded-lg px-3 py-1.5 text-[12.5px] resize-none"
                    style={INPUT_STYLE}
                  />
                  <input
                    type="text"
                    value={scene.visual}
                    onChange={(e) =>
                      setEpScenes((prev) =>
                        prev.map((s, i) => (i === idx ? { ...s, visual: e.target.value } : s))
                      )
                    }
                    placeholder="Visual prompt / scene direction"
                    className="w-full rounded-lg px-3 py-1.5 text-[12.5px]"
                    style={INPUT_STYLE}
                  />
                </div>
              ))}
            </div>
          </div>
        )}
      </StudioModal>
    </div>
  )
}
