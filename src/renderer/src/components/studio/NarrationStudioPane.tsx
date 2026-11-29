import React, { useEffect, useMemo, useState } from 'react'
import {
  AlertCircle,
  AudioWaveform,
  BookOpen,
  Cpu,
  FolderOpen,
  Loader2,
  Mic,
  Plus,
  Radio,
  RefreshCw,
  Save,
  Sparkles,
  Trash2,
  Volume2
} from 'lucide-react'
import type {
  NarrationEngine,
  NarrationFormat,
  NarrationJob,
  NarrationPronunciation,
  NarrationState,
  NarrationVoice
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
  toFileUrl,
  type Tone
} from './StudioUi'

type TabId = 'create' | 'voices' | 'pronunciation'

const FORMAT_OPTIONS: { id: NarrationFormat; label: string; desc: string }[] = [
  { id: 'reels', label: 'Reels / Shorts', desc: 'Punchy 9:16 pacing' },
  { id: 'longform', label: 'Long-form', desc: 'Documentary & explainers' },
  { id: 'podcast', label: 'Podcast', desc: 'Multi-speaker dialogue' }
]

const PODCAST_SAMPLE = `Devika: Welcome back! Today we are unpacking why local-first AI workflows are suddenly beating cloud pipelines on latency.
Rohan: Honestly, once you wire MCP tools directly into your studio, you stop copy-pasting between five browser tabs.`

function jobStatusTone(status: NarrationJob['status']): Tone {
  switch (status) {
    case 'done':
      return 'success'
    case 'generating':
      return 'warning'
    case 'error':
      return 'danger'
    default:
      return 'accent'
  }
}

export function NarrationStudioPane(): React.JSX.Element {
  const [state, setState] = useState<NarrationState | null>(null)
  const [tab, setTab] = useState<TabId>('create')
  const [errorBanner, setErrorBanner] = useState<string | null>(null)

  // Create form
  const [title, setTitle] = useState('')
  const [format, setFormat] = useState<NarrationFormat>('reels')
  const [engine, setEngine] = useState<NarrationEngine>('aiawaaz')
  const [voiceId, setVoiceId] = useState('')
  const [expression, setExpression] = useState(0.65)
  const [pauseMs, setPauseMs] = useState(350)
  const [script, setScript] = useState('')
  const [generating, setGenerating] = useState(false)

  // Voices
  const [refreshingVoices, setRefreshingVoices] = useState(false)

  // Pronunciation draft
  const [pronDraft, setPronDraft] = useState<NarrationPronunciation[]>([])
  const [expandRupees, setExpandRupees] = useState(true)
  const [savingPron, setSavingPron] = useState(false)
  const [pronSaved, setPronSaved] = useState(false)

  useEffect(() => {
    let active = true
    let unsub: (() => void) | undefined

    void (async () => {
      try {
        const api = await getApi()
        const initial = await api.narGetState()
        if (!active) return
        setState(initial)
        setPronDraft(initial.pronunciations)
        setExpandRupees(initial.expandRupees)
        const preferredEngine: NarrationEngine = initial.aiawaazConnected
          ? 'aiawaaz'
          : initial.localEngineAvailable
            ? 'local-gpu'
            : 'aiawaaz'
        setEngine(preferredEngine)
        const firstVoice =
          initial.voices.find((v) => v.engine === preferredEngine) ?? initial.voices[0]
        if (firstVoice) setVoiceId(firstVoice.id)

        unsub = api.onEvent((evt) => {
          if (evt.type === 'narration.changed') {
            setState(evt.state)
          }
        })
      } catch (err) {
        if (!active) return
        setErrorBanner(err instanceof Error ? err.message : 'Failed to load Narration Studio')
      }
    })()

    return () => {
      active = false
      unsub?.()
    }
  }, [])

  const voices = state?.voices ?? []
  const engineVoices = useMemo(() => {
    const filtered = voices.filter((v) => v.engine === engine)
    return filtered.length > 0 ? filtered : voices
  }, [voices, engine])

  useEffect(() => {
    if (engineVoices.length > 0 && !engineVoices.some((v) => v.id === voiceId)) {
      setVoiceId(engineVoices[0].id)
    }
  }, [engineVoices, voiceId])

  const jobs = useMemo(
    () => [...(state?.jobs ?? [])].sort((a, b) => b.createdAt - a.createdAt),
    [state?.jobs]
  )

  const handleChangeOutputDir = async (): Promise<void> => {
    try {
      const api = await getApi()
      const dir = await api.pickDirectory(state?.outputDir)
      if (!dir) return
      const next = await api.narSetOutputDir(dir)
      setState(next)
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to change output folder')
    }
  }

  const handleGenerate = async (): Promise<void> => {
    if (!script.trim()) return
    setGenerating(true)
    setErrorBanner(null)
    try {
      const api = await getApi()
      await api.narGenerate({
        title: title.trim() || `${FORMAT_OPTIONS.find((f) => f.id === format)?.label ?? 'Narration'} Take`,
        script: script.trim(),
        format,
        engine,
        voiceId: voiceId || engineVoices[0]?.id || 'default',
        expression,
        pauseMs,
        expandRupees,
        outputDir: state?.outputDir
      })
      const refreshed = await api.narGetState()
      setState(refreshed)
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Audio generation failed')
    } finally {
      setGenerating(false)
    }
  }

  const handleDeleteJob = async (id: string): Promise<void> => {
    try {
      const api = await getApi()
      const next = await api.narDeleteJob(id)
      setState(next)
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to delete narration job')
    }
  }

  const handleRefreshVoices = async (): Promise<void> => {
    setRefreshingVoices(true)
    setErrorBanner(null)
    try {
      const api = await getApi()
      const next = await api.narRefreshVoices()
      setState(next)
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to refresh voices from AI Awaaz')
    } finally {
      setRefreshingVoices(false)
    }
  }

  const handleSavePronunciations = async (): Promise<void> => {
    setSavingPron(true)
    setErrorBanner(null)
    try {
      const cleaned = pronDraft.filter((p) => p.term.trim() && p.spoken.trim())
      const api = await getApi()
      const next = await api.narSavePronunciations(cleaned, expandRupees)
      setState(next)
      setPronDraft(next.pronunciations)
      setPronSaved(true)
      window.setTimeout(() => setPronSaved(false), 1800)
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to save pronunciation rules')
    } finally {
      setSavingPron(false)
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
            <AudioWaveform className="h-4 w-4" style={{ color: 'var(--text-primary)' }} />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-[16px] font-semibold tracking-tight" style={{ color: 'var(--text-primary)' }}>
                Narration Studio
              </h1>
              <StatusPill tone={state?.aiawaazConnected ? 'success' : 'neutral'} dot>
                AI Awaaz MCP {state?.aiawaazConnected ? 'Connected' : 'Disconnected'}
              </StatusPill>
              <StatusPill tone={state?.localEngineAvailable ? 'success' : 'neutral'} dot>
                Local GPU {state?.localEngineAvailable ? 'Ready' : 'Offline'}
              </StatusPill>
            </div>
            <p className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
              Expressive voice synthesis for Reels, long-form episodes, and multi-speaker podcasts
            </p>
          </div>
        </div>

        {/* Output folder chip */}
        <button
          type="button"
          onClick={() => void handleChangeOutputDir()}
          className="inline-flex items-center gap-2 rounded-xl px-3 py-1.5 font-mono text-[11.5px] transition-colors cursor-pointer max-w-[260px]"
          style={SECONDARY_BTN_STYLE}
          title={state?.outputDir ? `Output folder: ${state.outputDir} (click to change)` : 'Choose output folder'}
        >
          <FolderOpen className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
          <span className="truncate">
            {state?.outputDir ? shortPath(state.outputDir) : 'Set output folder…'}
          </span>
        </button>
      </div>

      {/* Sub-navigation Tabs */}
      <div
        className="flex items-center justify-between gap-4 px-6 py-2.5 shrink-0"
        style={{ borderBottom: '1px solid var(--border-subtle)' }}
      >
        <div className="inline-flex items-center gap-1 rounded-xl p-1" style={{ background: 'var(--bg-surface)' }}>
          {(
            [
              { id: 'create', label: 'Create', icon: Mic },
              { id: 'voices', label: `Voices (${voices.length})`, icon: Volume2 },
              { id: 'pronunciation', label: `Pronunciation (${pronDraft.length})`, icon: BookOpen }
            ] as const
          ).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12px] font-medium transition-colors cursor-pointer"
              style={
                tab === id
                  ? {
                      background: 'var(--bg-elevated)',
                      color: 'var(--text-primary)',
                      boxShadow: 'var(--shadow-sm)'
                    }
                  : { color: 'var(--text-muted)' }
              }
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Error Banner */}
      {errorBanner && (
        <div className="px-6 pt-3 shrink-0">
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
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 overflow-y-auto murmur-scroll px-6 py-5">
        {/* TAB 1: CREATE */}
        {tab === 'create' && (
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
            {/* Composer */}
            <div
              className="xl:col-span-7 glass-elevated rounded-2xl p-5 space-y-4"
              style={{
                border: '1px solid var(--border-default)',
                boxShadow: 'var(--shadow-sm)'
              }}
            >
              {/* Format segmented control */}
              <div>
                <FieldLabel>Format</FieldLabel>
                <div
                  className="grid grid-cols-3 gap-1 rounded-xl p-1"
                  style={{ background: 'var(--bg-input)', border: '1px solid var(--border-subtle)' }}
                >
                  {FORMAT_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setFormat(opt.id)}
                      className="rounded-lg px-3 py-2 text-left transition-colors cursor-pointer"
                      style={
                        format === opt.id
                          ? {
                              background: 'var(--bg-elevated)',
                              color: 'var(--text-primary)',
                              boxShadow: 'var(--shadow-sm)'
                            }
                          : { color: 'var(--text-muted)' }
                      }
                    >
                      <div className="text-[12.5px] font-medium">{opt.label}</div>
                      <div className="text-[10.5px] opacity-75 hidden sm:block">{opt.desc}</div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Engine + Voice */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5">
                <div className="sm:col-span-5">
                  <FieldLabel>Engine</FieldLabel>
                  <div
                    className="grid grid-cols-2 gap-1 rounded-xl p-1"
                    style={{ background: 'var(--bg-input)', border: '1px solid var(--border-default)' }}
                  >
                    <button
                      type="button"
                      onClick={() => setEngine('aiawaaz')}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-[12px] font-medium cursor-pointer"
                      style={
                        engine === 'aiawaaz'
                          ? { background: 'var(--bg-elevated)', color: 'var(--text-primary)' }
                          : { color: 'var(--text-muted)' }
                      }
                    >
                      <Radio className="h-3.5 w-3.5" />
                      AI Awaaz
                    </button>
                    <button
                      type="button"
                      onClick={() => setEngine('local-gpu')}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-[12px] font-medium cursor-pointer"
                      style={
                        engine === 'local-gpu'
                          ? { background: 'var(--bg-elevated)', color: 'var(--text-primary)' }
                          : { color: 'var(--text-muted)' }
                      }
                    >
                      <Cpu className="h-3.5 w-3.5" />
                      Local GPU
                    </button>
                  </div>
                </div>

                <div className="sm:col-span-7">
                  <FieldLabel>Voice</FieldLabel>
                  <select
                    value={voiceId}
                    onChange={(e) => setVoiceId(e.target.value)}
                    className="w-full rounded-xl px-3 py-2 text-[13px]"
                    style={INPUT_STYLE}
                  >
                    {engineVoices.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name} {v.language ? `(${v.language})` : ''}
                      </option>
                    ))}
                    {engineVoices.length === 0 && <option value="default">Default Voice</option>}
                  </select>
                </div>
              </div>

              {/* Expression & Pause Sliders */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div
                  className="rounded-xl p-3"
                  style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}
                >
                  <div className="flex items-center justify-between text-[11.5px] mb-1.5">
                    <span style={{ color: 'var(--text-secondary)' }}>Expression</span>
                    <span className="font-mono font-medium" style={{ color: 'var(--text-primary)' }}>
                      {expression.toFixed(2)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.1}
                    max={1.0}
                    step={0.05}
                    value={expression}
                    onChange={(e) => setExpression(parseFloat(e.target.value))}
                    className="w-full accent-[var(--accent-strong)] cursor-pointer"
                  />
                </div>

                <div
                  className="rounded-xl p-3"
                  style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}
                >
                  <div className="flex items-center justify-between text-[11.5px] mb-1.5">
                    <span style={{ color: 'var(--text-secondary)' }}>Sentence Pause</span>
                    <span className="font-mono font-medium" style={{ color: 'var(--text-primary)' }}>
                      {pauseMs} ms
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1500}
                    step={50}
                    value={pauseMs}
                    onChange={(e) => setPauseMs(parseInt(e.target.value, 10))}
                    className="w-full accent-[var(--accent-strong)] cursor-pointer"
                  />
                </div>
              </div>

              {/* Title */}
              <div>
                <FieldLabel hint="Optional">Clip Title</FieldLabel>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Episode 12 Intro Hook"
                  className="w-full rounded-xl px-3 py-2 text-[13px]"
                  style={INPUT_STYLE}
                />
              </div>

              {/* Script Textarea */}
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label className="text-[11.5px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                    Script
                  </label>
                  {format === 'podcast' && (
                    <button
                      type="button"
                      onClick={() => setScript(PODCAST_SAMPLE)}
                      className="inline-flex items-center gap-1 text-[11px] font-medium cursor-pointer"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      <Sparkles className="h-3 w-3" />
                      Insert multi-speaker sample
                    </button>
                  )}
                </div>

                {format === 'podcast' && (
                  <div
                    className="mb-2 rounded-lg px-3 py-1.5 text-[11.5px]"
                    style={{
                      background: 'var(--bg-code)',
                      color: 'var(--text-muted)',
                      border: '1px solid var(--border-subtle)'
                    }}
                  >
                    Podcast tip: prefix lines with speaker names like{' '}
                    <code className="font-mono" style={{ color: 'var(--text-primary)' }}>
                      Devika: ...
                    </code>{' '}
                    and{' '}
                    <code className="font-mono" style={{ color: 'var(--text-primary)' }}>
                      Rohan: ...
                    </code>
                  </div>
                )}

                <textarea
                  rows={7}
                  value={script}
                  onChange={(e) => setScript(e.target.value)}
                  placeholder={
                    format === 'podcast'
                      ? 'Devika: Welcome to the show...\nRohan: Glad to be here...'
                      : 'Paste or write your narration script here…'
                  }
                  className="w-full rounded-xl p-3.5 text-[13px] leading-relaxed murmur-scroll resize-y"
                  style={INPUT_STYLE}
                />
              </div>

              <div className="flex items-center justify-between gap-3 pt-1">
                <span className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                  {script.trim() ? `${script.trim().split(/\s+/).length} words` : '0 words'}
                </span>
                <button
                  type="button"
                  onClick={() => void handleGenerate()}
                  disabled={generating || !script.trim()}
                  className="inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-[13px] font-medium transition-opacity hover:opacity-90 cursor-pointer disabled:opacity-50"
                  style={PRIMARY_BTN_STYLE}
                >
                  {generating ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <AudioWaveform className="h-4 w-4" />
                  )}
                  {generating ? 'Generating…' : 'Generate Audio'}
                </button>
              </div>
            </div>

            {/* Recent Generations */}
            <div className="xl:col-span-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-[13.5px] font-semibold tracking-tight" style={{ color: 'var(--text-primary)' }}>
                  Recent Generations ({jobs.length})
                </h2>
              </div>

              {jobs.length === 0 ? (
                <div
                  className="glass-surface rounded-2xl p-8 text-center space-y-2"
                  style={{ border: '1px solid var(--border-subtle)' }}
                >
                  <Mic className="h-6 w-6 mx-auto" style={{ color: 'var(--text-muted)' }} />
                  <p className="text-[13px] font-medium" style={{ color: 'var(--text-primary)' }}>
                    No audio generated yet
                  </p>
                  <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                    Enter a script and click Generate Audio to preview and save renders here.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {jobs.map((job) => {
                    const audioUrl = toFileUrl(job.outputPath)
                    return (
                      <div
                        key={job.id}
                        className="glass-surface rounded-2xl p-4 space-y-3"
                        style={{ border: '1px solid var(--border-default)' }}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <h3 className="text-[13.5px] font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
                                {job.title}
                              </h3>
                              <StatusPill
                                tone={jobStatusTone(job.status)}
                                dot
                                pulse={job.status === 'generating'}
                              >
                                {job.status}
                              </StatusPill>
                            </div>
                            <p className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                              {job.voiceName} · {job.engine} · {job.format}
                              {job.durationSec ? ` · ${job.durationSec.toFixed(1)}s` : ''} ·{' '}
                              {formatRelativeTime(job.createdAt)}
                            </p>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {job.outputPath && (
                              <button
                                type="button"
                                onClick={() => {
                                  void getApi().then((api) => api.revealPath(job.outputPath!))
                                }}
                                className="rounded-lg p-1.5 cursor-pointer"
                                style={SECONDARY_BTN_STYLE}
                                title={`Reveal ${baseName(job.outputPath)}`}
                              >
                                <FolderOpen className="h-3.5 w-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => void handleDeleteJob(job.id)}
                              className="rounded-lg p-1.5 cursor-pointer"
                              style={{ color: 'var(--danger)', background: 'var(--danger-soft)' }}
                              title="Delete"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>

                        {job.error && (
                          <div
                            className="rounded-lg px-3 py-2 text-[11.5px]"
                            style={{ background: 'var(--danger-soft)', color: 'var(--danger)' }}
                          >
                            {job.error}
                          </div>
                        )}

                        {audioUrl && (
                          <audio controls src={audioUrl} className="w-full h-9" />
                        )}
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 2: VOICES */}
        {tab === 'voices' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div>
                <h2 className="text-[14.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                  Available Voices
                </h2>
                <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                  Voices synced from AI Awaaz MCP and local GPU models.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleRefreshVoices()}
                disabled={refreshingVoices}
                className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-[12.5px] font-medium cursor-pointer disabled:opacity-60"
                style={SECONDARY_BTN_STYLE}
              >
                {refreshingVoices ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" />
                )}
                Refresh from AI Awaaz
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {voices.map((v: NarrationVoice) => (
                <div
                  key={v.id}
                  className="glass-surface rounded-2xl p-4 flex flex-col justify-between gap-3"
                  style={{ border: '1px solid var(--border-default)' }}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-[14px] font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
                        {v.name}
                      </h3>
                      <StatusPill tone={v.engine === 'aiawaaz' ? 'accent' : 'neutral'}>
                        {v.engine === 'aiawaaz' ? 'AI Awaaz' : 'Local GPU'}
                      </StatusPill>
                    </div>
                    {v.language && (
                      <div className="text-[11px] font-mono" style={{ color: 'var(--text-muted)' }}>
                        Language: {v.language}
                      </div>
                    )}
                    {v.description && (
                      <p className="text-[12px]" style={{ color: 'var(--text-secondary)' }}>
                        {v.description}
                      </p>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setEngine(v.engine)
                      setVoiceId(v.id)
                      setTab('create')
                    }}
                    className="w-full rounded-xl py-1.5 text-[12px] font-medium cursor-pointer"
                    style={SECONDARY_BTN_STYLE}
                  >
                    Use in Studio
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* TAB 3: PRONUNCIATION */}
        {tab === 'pronunciation' && (
          <div className="max-w-4xl space-y-4">
            <div
              className="glass-elevated rounded-2xl p-5 space-y-4"
              style={{ border: '1px solid var(--border-default)' }}
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-[14.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                    Pronunciation Dictionary
                  </h2>
                  <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                    Normalize Indian names, brands, and technical acronyms before synthesis.
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setPronDraft((prev) => [
                        ...prev,
                        { term: '', spoken: '', language: 'en', kind: 'technical' }
                      ])
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[12px] font-medium cursor-pointer"
                    style={SECONDARY_BTN_STYLE}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add Rule
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSavePronunciations()}
                    disabled={savingPron}
                    className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-[12px] font-medium cursor-pointer disabled:opacity-60"
                    style={PRIMARY_BTN_STYLE}
                  >
                    {savingPron ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Save className="h-3.5 w-3.5" />
                    )}
                    {pronSaved ? 'Saved' : 'Save'}
                  </button>
                </div>
              </div>

              <label
                className="flex items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 text-[12.5px] cursor-pointer"
                style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}
              >
                <div>
                  <div className="font-medium" style={{ color: 'var(--text-primary)' }}>
                    Read rupee prices as words
                  </div>
                  <div className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                    Expands amounts like ₹6,00,000 into natural spoken Indian English words.
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={expandRupees}
                  onChange={(e) => setExpandRupees(e.target.checked)}
                />
              </label>

              {/* Editable Table */}
              <div
                className="rounded-xl overflow-hidden"
                style={{ border: '1px solid var(--border-subtle)' }}
              >
                <div
                  className="grid grid-cols-12 gap-2 px-3 py-2 text-[11px] font-medium uppercase tracking-wider"
                  style={{ background: 'var(--bg-surface)', color: 'var(--text-muted)' }}
                >
                  <div className="col-span-4">Term</div>
                  <div className="col-span-4">Spoken Form</div>
                  <div className="col-span-1">Lang</div>
                  <div className="col-span-2">Kind</div>
                  <div className="col-span-1 text-right">Del</div>
                </div>

                <div className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                  {pronDraft.map((item, idx) => (
                    <div key={idx} className="grid grid-cols-12 gap-2 px-3 py-2 items-center">
                      <input
                        type="text"
                        value={item.term}
                        onChange={(e) =>
                          setPronDraft((prev) =>
                            prev.map((r, i) => (i === idx ? { ...r, term: e.target.value } : r))
                          )
                        }
                        placeholder="Kubernetes"
                        className="col-span-4 rounded-lg px-2.5 py-1.5 text-[12.5px]"
                        style={INPUT_STYLE}
                      />
                      <input
                        type="text"
                        value={item.spoken}
                        onChange={(e) =>
                          setPronDraft((prev) =>
                            prev.map((r, i) => (i === idx ? { ...r, spoken: e.target.value } : r))
                          )
                        }
                        placeholder="koo-ber-net-ees"
                        className="col-span-4 rounded-lg px-2.5 py-1.5 text-[12.5px]"
                        style={INPUT_STYLE}
                      />
                      <select
                        value={item.language}
                        onChange={(e) =>
                          setPronDraft((prev) =>
                            prev.map((r, i) =>
                              i === idx ? { ...r, language: e.target.value as 'en' | 'hi' } : r
                            )
                          )
                        }
                        className="col-span-1 rounded-lg px-1.5 py-1.5 text-[12px]"
                        style={INPUT_STYLE}
                      >
                        <option value="en">en</option>
                        <option value="hi">hi</option>
                      </select>
                      <select
                        value={item.kind}
                        onChange={(e) =>
                          setPronDraft((prev) =>
                            prev.map((r, i) =>
                              i === idx
                                ? { ...r, kind: e.target.value as 'name' | 'technical' }
                                : r
                            )
                          )
                        }
                        className="col-span-2 rounded-lg px-2 py-1.5 text-[12px]"
                        style={INPUT_STYLE}
                      >
                        <option value="name">name</option>
                        <option value="technical">technical</option>
                      </select>
                      <div className="col-span-1 flex justify-end">
                        <button
                          type="button"
                          onClick={() =>
                            setPronDraft((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="rounded-lg p-1.5 cursor-pointer"
                          style={{ color: 'var(--danger)', background: 'var(--danger-soft)' }}
                          title="Delete rule"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                  {pronDraft.length === 0 && (
                    <div className="px-4 py-6 text-center text-[12px]" style={{ color: 'var(--text-muted)' }}>
                      No pronunciation rules yet. Click &ldquo;Add Rule&rdquo; to create one.
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
