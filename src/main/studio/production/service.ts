import { execFile } from 'child_process'
import fs from 'fs'
import path from 'path'
import { promisify } from 'util'
import type {
  MurmurEvent,
  ProductionChannel,
  ProductionJob,
  ProductionScene,
  ProductionScript,
  ProductionState,
  ProductionStepName
} from '../../../shared/types'
import type { McpHubService } from '../../mcp/hub'
import type { NarrationService } from '../narration/service'
import type { PostPilotService } from '../postpilot/service'
import { ensureDir, executableExists, makeId, readJsonFile, writeJsonAtomic } from '../fs-utils'

const execFileAsync = promisify(execFile)

interface PersistedProductionState {
  channels: ProductionChannel[]
  jobs: ProductionJob[]
  scripts: Record<string, ProductionScript>
}

export interface ProductionDeskServiceOptions {
  baseDir: string
  mcpHub?: McpHubService
  narrationService?: NarrationService
  postPilotService?: PostPilotService
  emit?: (event: MurmurEvent) => void
}

const SEED_CHANNELS: ProductionChannel[] = [
  {
    id: 'the-model-wire',
    name: 'The Model Wire',
    preset: 'broadcast-16x9',
    autoSchedule: false,
    defaultVoice: 'Nikhil'
  },
  {
    id: 'midnight-incidents',
    name: 'Midnight Incidents',
    preset: 'manga-9x16',
    autoSchedule: false,
    defaultVoice: 'Ryan'
  }
]

function formatSrtTime(totalSeconds: number): string {
  const msTotal = Math.max(0, Math.round(totalSeconds * 1000))
  const hours = Math.floor(msTotal / 3_600_000)
  const minutes = Math.floor((msTotal % 3_600_000) / 60_000)
  const seconds = Math.floor((msTotal % 60_000) / 1000)
  const ms = msTotal % 1000
  const pad = (n: number, len = 2): string => String(n).padStart(len, '0')
  return `${pad(hours)}:${pad(minutes)}:${pad(seconds)},${pad(ms, 3)}`
}

export function estimateSceneDurationSec(scene: ProductionScene): number {
  const words = scene.say.trim().split(/\s+/).filter(Boolean).length
  return Math.max(2.5, Math.round((words / 2.6) * 10) / 10)
}

export function generateSrt(scenes: ProductionScene[]): string {
  const blocks: string[] = []
  let cursor = 0

  for (let i = 0; i < scenes.length; i++) {
    const scene = scenes[i]
    const dur = estimateSceneDurationSec(scene)
    const start = formatSrtTime(cursor)
    const end = formatSrtTime(cursor + dur)
    const text = (scene.caption || scene.say || scene.headline || '').trim()
    blocks.push(`${i + 1}\n${start} --> ${end}\n${text}`)
    cursor += dur
  }

  return blocks.join('\n\n') + (blocks.length > 0 ? '\n' : '')
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function buildSceneCardSvg(
  scene: ProductionScene,
  index: number,
  width: number,
  height: number,
  channelTitle: string
): string {
  const headline = escapeXml(scene.headline || `Scene ${index + 1}`)
  const visual = escapeXml((scene.visual || '').slice(0, 120))
  const label = escapeXml(scene.label || channelTitle)
  const fontSize = width > height ? 64 : 56
  const subSize = width > height ? 30 : 28

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <defs>
    <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#0b1020" />
      <stop offset="100%" stop-color="#1b2540" />
    </linearGradient>
  </defs>
  <rect width="100%" height="100%" fill="url(#bg)" />
  <rect x="64" y="64" width="${width - 128}" height="${height - 128}" rx="24" fill="none" stroke="#38bdf8" stroke-opacity="0.35" stroke-width="3" />
  <text x="110" y="150" fill="#38bdf8" font-family="sans-serif" font-size="28" font-weight="700">${label}</text>
  <text x="110" y="${Math.round(height * 0.48)}" fill="#f8fafc" font-family="sans-serif" font-size="${fontSize}" font-weight="800">${headline}</text>
  <text x="110" y="${Math.round(height * 0.58)}" fill="#cbd5e1" font-family="sans-serif" font-size="${subSize}">${visual}</text>
</svg>
`
}

function slugify(value: string): string {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'video'
  )
}

export class ProductionDeskService {
  private readonly baseDir: string
  private readonly statePath: string
  private readonly mcpHub?: McpHubService
  private readonly narrationService?: NarrationService
  private readonly postPilotService?: PostPilotService
  private readonly emit?: (event: MurmurEvent) => void
  private readonly ffmpegAvailable: boolean
  private readonly ffprobeAvailable: boolean
  private state: PersistedProductionState

  constructor(opts: ProductionDeskServiceOptions) {
    ensureDir(opts.baseDir)
    this.baseDir = opts.baseDir
    this.statePath = path.join(opts.baseDir, 'state.json')
    this.mcpHub = opts.mcpHub
    this.narrationService = opts.narrationService
    this.postPilotService = opts.postPilotService
    this.emit = opts.emit

    this.ffmpegAvailable = executableExists('ffmpeg')
    this.ffprobeAvailable = executableExists('ffprobe')

    const loaded = readJsonFile<PersistedProductionState | null>(this.statePath, null)
    if (!loaded || !Array.isArray(loaded.channels) || loaded.channels.length === 0) {
      this.state = {
        channels: SEED_CHANNELS.map((c) => ({ ...c })),
        jobs: [],
        scripts: {}
      }
      this.persist()
    } else {
      this.state = {
        channels: loaded.channels,
        jobs: Array.isArray(loaded.jobs) ? loaded.jobs : [],
        scripts: loaded.scripts && typeof loaded.scripts === 'object' ? loaded.scripts : {}
      }
    }
  }

  private persist(): void {
    writeJsonAtomic(this.statePath, this.state)
  }

  private emitChanged(): void {
    this.emit?.({
      type: 'production.changed',
      state: this.getState()
    })
  }

  getState(): ProductionState {
    return {
      channels: this.state.channels.map((c) => ({ ...c })),
      jobs: this.state.jobs.map((j) => ({
        ...j,
        steps: { ...j.steps },
        logs: [...j.logs]
      })),
      ffmpegAvailable: this.ffmpegAvailable,
      ffprobeAvailable: this.ffprobeAvailable
    }
  }

  saveChannel(channel: ProductionChannel): ProductionState {
    const name = channel.name.trim()
    if (!name) throw new Error('Channel name is required.')
    const id = channel.id?.trim() || slugify(name)
    const next: ProductionChannel = {
      id,
      name,
      preset: channel.preset === 'manga-9x16' ? 'manga-9x16' : 'broadcast-16x9',
      scriptDir: channel.scriptDir?.trim() || undefined,
      autoSchedule: Boolean(channel.autoSchedule),
      defaultVoice: channel.defaultVoice?.trim() || 'Nikhil',
      postPilotAccountId: channel.postPilotAccountId?.trim() || undefined
    }

    const idx = this.state.channels.findIndex((c) => c.id === id)
    if (idx >= 0) {
      this.state.channels[idx] = next
    } else {
      this.state.channels.push(next)
    }

    this.persist()
    this.emitChanged()
    return this.getState()
  }

  deleteChannel(id: string): ProductionState {
    const before = this.state.channels.length
    this.state.channels = this.state.channels.filter((c) => c.id !== id)
    if (this.state.channels.length !== before) {
      this.persist()
      this.emitChanged()
    }
    return this.getState()
  }

  submitScript(script: ProductionScript): ProductionJob {
    const title = script.title?.trim()
    if (!title) throw new Error('Script title is required.')
    if (!Array.isArray(script.scenes) || script.scenes.length === 0) {
      throw new Error('Script must contain at least one scene.')
    }

    const scriptId = script.id?.trim() || makeId('scr')
    const normalized: ProductionScript = {
      ...script,
      id: scriptId,
      title,
      preset: script.preset === 'manga-9x16' ? 'manga-9x16' : 'broadcast-16x9'
    }

    const now = Date.now()
    const job: ProductionJob = {
      id: makeId('job'),
      scriptId,
      channelId: normalized.channelId || this.state.channels[0]?.id || 'the-model-wire',
      title,
      preset: normalized.preset,
      status: normalized.hold ? 'held' : 'queued',
      steps: {
        script: 'done',
        voice: 'pending',
        visuals: 'pending',
        render: 'pending',
        schedule: 'pending'
      },
      logs: [`[script] Submitted "${title}" (${normalized.scenes.length} scenes)`],
      createdAt: now,
      updatedAt: now
    }

    this.state.scripts[scriptId] = normalized
    this.state.jobs.unshift(job)
    this.persist()
    this.emitChanged()
    return { ...job, steps: { ...job.steps }, logs: [...job.logs] }
  }

  scanFolders(): ProductionState {
    let added = 0
    const existingScriptIds = new Set(this.state.jobs.map((j) => j.scriptId))

    for (const channel of this.state.channels) {
      if (!channel.scriptDir || !fs.existsSync(channel.scriptDir)) continue
      let entries: fs.Dirent[]
      try {
        entries = fs.readdirSync(channel.scriptDir, { withFileTypes: true })
      } catch {
        continue
      }

      for (const entry of entries) {
        if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.json')) continue
        const fullPath = path.join(channel.scriptDir, entry.name)
        try {
          const parsed = JSON.parse(fs.readFileSync(fullPath, 'utf8')) as Partial<ProductionScript>
          if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.scenes) || parsed.scenes.length === 0) {
            continue
          }
          const scriptId = parsed.id?.trim() || path.basename(entry.name, '.json')
          if (existingScriptIds.has(scriptId)) continue

          const script: ProductionScript = {
            id: scriptId,
            channelId: parsed.channelId || channel.id,
            title: parsed.title?.trim() || scriptId,
            preset: parsed.preset === 'manga-9x16' ? 'manga-9x16' : channel.preset,
            character: parsed.character || {
              name: channel.defaultVoice,
              description: '',
              voice: channel.defaultVoice
            },
            scenes: parsed.scenes,
            publishAt: parsed.publishAt,
            visibility: parsed.visibility,
            hold: parsed.hold
          }

          this.submitScript(script)
          existingScriptIds.add(scriptId)
          added++
        } catch {
          // Skip malformed JSON files in watched script folders
        }
      }
    }

    if (added === 0) {
      this.emitChanged()
    }
    return this.getState()
  }

  async jobAction(
    id: string,
    action: 'run' | 'resume' | 'schedule' | 'delete'
  ): Promise<ProductionState> {
    const idx = this.state.jobs.findIndex((j) => j.id === id)
    if (idx < 0) throw new Error(`Production job not found: ${id}`)

    if (action === 'delete') {
      const removed = this.state.jobs.splice(idx, 1)[0]
      if (removed && !this.state.jobs.some((j) => j.scriptId === removed.scriptId)) {
        delete this.state.scripts[removed.scriptId]
      }
      this.persist()
      this.emitChanged()
      return this.getState()
    }

    const job = this.state.jobs[idx]
    const script = this.state.scripts[job.scriptId]
    if (!script) {
      job.status = 'failed'
      job.error = `Script data for "${job.scriptId}" is missing.`
      job.updatedAt = Date.now()
      this.persist()
      this.emitChanged()
      return this.getState()
    }

    if (action === 'schedule') {
      await this.runScheduleStep(job, script, true)
      this.persist()
      this.emitChanged()
      return this.getState()
    }

    if (action === 'run') {
      job.steps = {
        script: 'done',
        voice: 'pending',
        visuals: 'pending',
        render: 'pending',
        schedule: 'pending'
      }
      job.error = undefined
    }

    await this.executePipeline(job, script)
    return this.getState()
  }

  private log(job: ProductionJob, message: string): void {
    job.logs.push(message)
    job.updatedAt = Date.now()
  }

  private async executePipeline(job: ProductionJob, script: ProductionScript): Promise<void> {
    const jobDir = path.join(this.baseDir, 'jobs', job.id)
    ensureDir(jobDir)

    job.status = 'running'
    job.error = undefined
    job.updatedAt = Date.now()
    this.persist()
    this.emitChanged()

    const stepOrder: ProductionStepName[] = ['script', 'voice', 'visuals', 'render', 'schedule']

    try {
      for (const step of stepOrder) {
        if (job.steps[step] === 'done') continue
        job.currentStep = step
        job.steps[step] = 'running'
        job.updatedAt = Date.now()
        this.persist()
        this.emitChanged()

        if (step === 'script') {
          this.log(job, `[script] Verified ${script.scenes.length} scenes.`)
          job.steps.script = 'done'
        } else if (step === 'voice') {
          await this.runVoiceStep(job, script, jobDir)
        } else if (step === 'visuals') {
          await this.runVisualsStep(job, script, jobDir)
        } else if (step === 'render') {
          await this.runRenderStep(job, script, jobDir)
        } else if (step === 'schedule') {
          const channel = this.state.channels.find((c) => c.id === job.channelId)
          if (channel?.autoSchedule) {
            await this.runScheduleStep(job, script, false)
          } else {
            job.steps.schedule = 'skipped'
            this.log(job, '[schedule] Auto-schedule disabled for channel — click Schedule when ready.')
          }
        }

        this.persist()
        this.emitChanged()
      }

      job.currentStep = undefined
      job.status = 'completed'
      job.updatedAt = Date.now()
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      if (job.currentStep) {
        job.steps[job.currentStep] = 'error'
      }
      job.status = 'failed'
      job.error = msg
      this.log(job, `[error] ${msg}`)
    }

    this.persist()
    this.emitChanged()
  }

  private async runVoiceStep(
    job: ProductionJob,
    script: ProductionScript,
    jobDir: string
  ): Promise<void> {
    const combinedNarration = script.scenes.map((s) => s.say).join('\n\n')
    const voiceName = script.character?.voice || 'Nikhil'
    const aiawaazConnected = Boolean(
      this.mcpHub?.getConnection('aiawaaz')?.status === 'connected'
    )

    if (this.narrationService && aiawaazConnected) {
      const narJob = await this.narrationService.generate({
        title: script.title,
        script: combinedNarration,
        format: script.preset === 'manga-9x16' ? 'reels' : 'longform',
        engine: 'aiawaaz',
        voiceId: voiceName.toLowerCase(),
        expression: 0.65,
        pauseMs: 300,
        outputDir: jobDir
      })
      if (narJob.status === 'done') {
        this.log(
          job,
          `[voice] Generated narration via AI Awaaz (${voiceName})${narJob.outputPath ? ` → ${narJob.outputPath}` : ''}.`
        )
        job.steps.voice = 'done'
        return
      }
      this.log(job, `[voice] AI Awaaz returned error: ${narJob.error || 'unknown'} — falling back to placeholder.`)
    }

    // Clean placeholder manifest so pipeline continues without crashing
    const manifestPath = path.join(jobDir, 'voice-manifest.json')
    writeJsonAtomic(manifestPath, {
      voice: voiceName,
      sceneCount: script.scenes.length,
      scenes: script.scenes.map((s) => ({
        id: s.id,
        say: s.say,
        estimatedSec: estimateSceneDurationSec(s)
      }))
    })
    this.log(
      job,
      `[voice] AI Awaaz not connected — wrote voice manifest placeholder (${manifestPath}). Connect AI Awaaz in MCP Hub for live audio.`
    )
    job.steps.voice = 'done'
  }

  private async runVisualsStep(
    job: ProductionJob,
    script: ProductionScript,
    jobDir: string
  ): Promise<void> {
    const canvaConn = this.mcpHub?.getConnection('canva')
    if (canvaConn && canvaConn.enabled && canvaConn.status === 'connected' && script.character?.canvaReference) {
      this.log(job, `[visuals] Canva MCP connected (ref: ${script.character.canvaReference}).`)
    }

    const width = script.preset === 'manga-9x16' ? 1080 : 1920
    const height = script.preset === 'manga-9x16' ? 1920 : 1080
    const channel = this.state.channels.find((c) => c.id === job.channelId)
    const channelName = channel?.name || job.channelId

    for (let i = 0; i < script.scenes.length; i++) {
      const svg = buildSceneCardSvg(script.scenes[i], i, width, height, channelName)
      const svgPath = path.join(jobDir, `scene-${String(i + 1).padStart(2, '0')}.svg`)
      fs.writeFileSync(svgPath, svg, 'utf8')
    }

    this.log(
      job,
      `[visuals] Generated ${script.scenes.length} ${width}x${height} title-card SVGs in ${jobDir}.`
    )
    job.steps.visuals = 'done'
  }

  private async runRenderStep(
    job: ProductionJob,
    script: ProductionScript,
    jobDir: string
  ): Promise<void> {
    const baseName = slugify(script.title)
    const srtPath = path.join(jobDir, `${baseName}.srt`)
    const srtContent = generateSrt(script.scenes)
    fs.writeFileSync(srtPath, srtContent, 'utf8')
    job.outputSrtPath = srtPath
    this.log(job, `[render] Wrote subtitles: ${srtPath}`)

    if (!this.ffmpegAvailable) {
      this.log(
        job,
        '[render] FFmpeg not found on PATH — SRT subtitles generated, MP4 render skipped. Install FFmpeg for full video output.'
      )
      job.steps.render = 'done'
      return
    }

    const width = script.preset === 'manga-9x16' ? 1080 : 1920
    const height = script.preset === 'manga-9x16' ? 1920 : 1080
    const totalSec = Math.max(
      3,
      Math.ceil(script.scenes.reduce((acc, s) => acc + estimateSceneDurationSec(s), 0))
    )
    const mp4Path = path.join(jobDir, `${baseName}.mp4`)

    try {
      await execFileAsync(
        'ffmpeg',
        [
          '-y',
          '-f',
          'lavfi',
          '-i',
          `color=c=#0b1020:s=${width}x${height}:d=${totalSec}`,
          '-f',
          'lavfi',
          '-i',
          'anullsrc=r=44100:cl=stereo',
          '-t',
          String(totalSec),
          '-c:v',
          'libx264',
          '-pix_fmt',
          'yuv420p',
          '-c:a',
          'aac',
          '-shortest',
          mp4Path
        ],
        { timeout: 60_000 }
      )
      job.outputMp4Path = mp4Path
      this.log(job, `[render] Rendered playable MP4 (${totalSec}s): ${mp4Path}`)
      job.steps.render = 'done'
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      this.log(job, `[render] FFmpeg render failed: ${msg}`)
      job.steps.render = 'error'
      throw new Error(`FFmpeg render failed: ${msg}`)
    }
  }

  private async runScheduleStep(
    job: ProductionJob,
    script: ProductionScript,
    explicit: boolean
  ): Promise<void> {
    if (!this.postPilotService) {
      job.steps.schedule = 'skipped'
      this.log(job, '[schedule] PostPilot service is unavailable.')
      return
    }

    const ppState = this.postPilotService.getState()
    const channel = this.state.channels.find((c) => c.id === job.channelId)
    const account =
      ppState.accounts.find((a) => a.id === channel?.postPilotAccountId) || ppState.accounts[0]

    if (!account) {
      job.steps.schedule = explicit ? 'error' : 'skipped'
      const msg = 'No PostPilot account configured. Add an account in PostPilot first.'
      this.log(job, `[schedule] ${msg}`)
      if (explicit) throw new Error(msg)
      return
    }

    const publishAt = script.publishAt ? Date.parse(script.publishAt) || Date.now() : Date.now()
    const caption = script.scenes.map((s) => s.headline).filter(Boolean).join(' • ')

    const post = this.postPilotService.schedulePost({
      profileId: account.profileId,
      title: script.title,
      caption,
      videoPath: job.outputMp4Path,
      srtPath: job.outputSrtPath,
      publishAt,
      targets: [
        {
          accountId: account.id,
          platform: account.platform,
          options: {
            visibility: script.visibility || 'public',
            isShort: script.preset === 'manga-9x16'
          }
        }
      ]
    })

    job.postPilotPostId = post.id
    job.steps.schedule = 'done'
    this.log(job, `[schedule] Scheduled in PostPilot (${post.id}) → ${account.platform}:${account.handle}`)
  }

  registerMcpTools(hub: McpHubService): void {
    hub.registerTool(
      'production_list_jobs',
      'List video production jobs and channels in Production Desk.',
      () => this.getState()
    )

    hub.registerTool(
      'production_submit_script',
      'Submit a ProductionScript JSON to Production Desk to queue a video job.',
      (args) => {
        const script = args as unknown as ProductionScript
        return this.submitScript(script)
      }
    )
  }
}
