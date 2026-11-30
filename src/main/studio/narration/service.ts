import fs from 'fs'
import path from 'path'
import type {
  MurmurEvent,
  NarrationGenerateInput,
  NarrationJob,
  NarrationPronunciation,
  NarrationState,
  NarrationVoice
} from '../../../shared/types'
import type { McpHubService } from '../../mcp/hub'
import { ensureDir, makeId, readJsonFile, writeJsonAtomic } from '../fs-utils'
import { LocalVoiceStudio } from './local'

interface PersistedNarrationState {
  voices: NarrationVoice[]
  jobs: NarrationJob[]
  pronunciations: NarrationPronunciation[]
  outputDir: string
  expandRupees: boolean
}

export interface NarrationServiceOptions {
  localStudioDir?: string
  baseDir: string
  mcpHub?: McpHubService
  emit?: (event: MurmurEvent) => void
}

export interface PodcastSegment {
  speaker: string
  text: string
}

const SEED_VOICES: NarrationVoice[] = [
  {
    id: 'nikhil',
    name: 'Nikhil',
    engine: 'aiawaaz',
    language: 'en-IN / hi-IN',
    description: 'Warm, crisp broadcast narrator for tech & explainers'
  },
  {
    id: 'ryan',
    name: 'Ryan',
    engine: 'aiawaaz',
    language: 'en-US',
    description: 'Dramatic, cinematic storyteller for Midnight Incidents'
  },
  {
    id: 'devika',
    name: 'Devika',
    engine: 'aiawaaz',
    language: 'en-IN / hi-IN',
    description: 'Clear, expressive conversational host for reels & podcasts'
  },
  {
    id: 'rohan',
    name: 'Rohan',
    engine: 'aiawaaz',
    language: 'en-IN / hi-IN',
    description: 'Energetic co-host voice for fast-paced commentary'
  }
]

const SEED_PRONUNCIATIONS: NarrationPronunciation[] = [
  { term: 'Redis', spoken: 'red-iss', language: 'en', kind: 'technical' },
  { term: 'Kubernetes', spoken: 'koo-ber-net-ees', language: 'en', kind: 'technical' }
]

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function applyPronunciations(text: string, rules: NarrationPronunciation[]): string {
  let out = text
  for (const rule of rules) {
    const term = rule.term.trim()
    const spoken = rule.spoken.trim()
    if (!term || !spoken) continue
    const pattern = new RegExp(`\\b${escapeRegex(term)}\\b`, 'gi')
    out = out.replace(pattern, spoken)
  }
  return out
}

const ONES = [
  '',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
  'eleven',
  'twelve',
  'thirteen',
  'fourteen',
  'fifteen',
  'sixteen',
  'seventeen',
  'eighteen',
  'nineteen'
]

const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety']

function underHundredToWords(n: number): string {
  if (n < 20) return ONES[n]
  const t = Math.floor(n / 10)
  const o = n % 10
  return o > 0 ? `${TENS[t]} ${ONES[o]}` : TENS[t]
}

function underThousandToWords(n: number): string {
  if (n === 0) return ''
  const h = Math.floor(n / 100)
  const rem = n % 100
  const parts: string[] = []
  if (h > 0) parts.push(`${ONES[h]} hundred`)
  if (rem > 0) parts.push(underHundredToWords(rem))
  return parts.join(' ')
}

export function numberToIndianWords(num: number): string {
  if (!Number.isFinite(num) || num < 0) return String(num)
  const n = Math.floor(num)
  if (n === 0) return 'zero'

  const parts: string[] = []
  const crore = Math.floor(n / 10_000_000)
  const lakh = Math.floor((n % 10_000_000) / 100_000)
  const thousand = Math.floor((n % 100_000) / 1_000)
  const rest = n % 1_000

  if (crore > 0) parts.push(`${numberToIndianWords(crore)} crore`)
  if (lakh > 0) parts.push(`${underHundredToWords(lakh)} lakh`)
  if (thousand > 0) parts.push(`${underHundredToWords(thousand)} thousand`)
  if (rest > 0) parts.push(underThousandToWords(rest))

  return parts.join(' ')
}

export function expandIndianRupees(text: string): string {
  // Matches ₹18,999 | ₹ 1,25,000 | Rs 18,999 | Rs. 500 | INR 2,500 (with optional decimals)
  const pattern = /(?:₹|Rs\.?|INR)\s*([0-9][0-9,]*(?:\.[0-9]+)?)/gi
  return text.replace(pattern, (_match, rawNumber: string) => {
    const cleaned = rawNumber.replace(/,/g, '')
    const [intPart, decPart] = cleaned.split('.')
    const intVal = Number.parseInt(intPart, 10)
    if (Number.isNaN(intVal)) return _match

    const unit = intVal === 1 ? 'rupee' : 'rupees'
    let spoken = `${numberToIndianWords(intVal)} ${unit}`
    if (decPart) {
      const paise = Number.parseInt(decPart.slice(0, 2).padEnd(2, '0'), 10)
      if (paise > 0) {
        spoken += ` and ${numberToIndianWords(paise)} paise`
      }
    }
    return spoken
  })
}

export function parsePodcastScript(script: string): PodcastSegment[] {
  const lines = script.split(/\r?\n/)
  const segments: PodcastSegment[] = []
  const speakerRe = /^\s*([A-Za-z][A-Za-z0-9 _.-]{0,30}):\s*(.+)$/

  for (const rawLine of lines) {
    const line = rawLine.trim()
    if (!line) continue
    const match = line.match(speakerRe)
    if (match) {
      segments.push({
        speaker: match[1].trim(),
        text: match[2].trim()
      })
    } else if (segments.length > 0) {
      segments[segments.length - 1].text += ` ${line}`
    } else {
      segments.push({ speaker: 'Narrator', text: line })
    }
  }

  return segments
}

export function prepareNarrationText(
  text: string,
  pronunciations: NarrationPronunciation[],
  expandRupees: boolean
): string {
  let out = text
  if (expandRupees) {
    out = expandIndianRupees(out)
  }
  out = applyPronunciations(out, pronunciations)
  return out
}

function extractMcpPayload(raw: unknown): unknown {
  if (!raw || typeof raw !== 'object') return raw
  const obj = raw as Record<string, unknown>
  if (obj.structuredContent !== undefined) return obj.structuredContent
  if (Array.isArray(obj.content)) {
    for (const item of obj.content) {
      if (item && typeof item === 'object' && (item as Record<string, unknown>).type === 'text') {
        const text = String((item as Record<string, unknown>).text || '').trim()
        if (text.startsWith('{') || text.startsWith('[')) {
          try {
            return JSON.parse(text)
          } catch {
            return text
          }
        }
        return text
      }
    }
  }
  return raw
}

export class NarrationService {
  private readonly statePath: string
  private readonly mcpHub?: McpHubService
  private readonly emit?: (event: MurmurEvent) => void
  private state: PersistedNarrationState
  private local: LocalVoiceStudio

  constructor(opts: NarrationServiceOptions) {
    this.local = new LocalVoiceStudio(opts.localStudioDir)
    ensureDir(opts.baseDir)
    const defaultOutputDir = path.join(opts.baseDir, 'outputs')
    ensureDir(defaultOutputDir)

    this.statePath = path.join(opts.baseDir, 'state.json')
    this.mcpHub = opts.mcpHub
    this.emit = opts.emit

    const loaded = readJsonFile<PersistedNarrationState | null>(this.statePath, null)
    if (!loaded) {
      this.state = {
        voices: SEED_VOICES.map((v) => ({ ...v })),
        jobs: [],
        pronunciations: SEED_PRONUNCIATIONS.map((p) => ({ ...p })),
        outputDir: defaultOutputDir,
        expandRupees: true
      }
      this.persist()
    } else {
      this.state = {
        voices:
          Array.isArray(loaded.voices) && loaded.voices.length > 0
            ? loaded.voices
            : SEED_VOICES.map((v) => ({ ...v })),
        jobs: Array.isArray(loaded.jobs) ? loaded.jobs : [],
        pronunciations: Array.isArray(loaded.pronunciations)
          ? loaded.pronunciations
          : SEED_PRONUNCIATIONS.map((p) => ({ ...p })),
        outputDir: loaded.outputDir || defaultOutputDir,
        expandRupees: typeof loaded.expandRupees === 'boolean' ? loaded.expandRupees : true
      }
    }
  }

  private persist(): void {
    writeJsonAtomic(this.statePath, this.state)
  }

  private isAiAwaazConnected(): boolean {
    const conn = this.mcpHub?.getConnection('aiawaaz')
    return Boolean(conn && conn.enabled && conn.status === 'connected')
  }

  private emitChanged(): void {
    this.emit?.({
      type: 'narration.changed',
      state: this.getState()
    })
  }

  getState(): NarrationState {
    return {
      voices: this.state.voices.map((v) => ({ ...v })),
      jobs: this.state.jobs.map((j) => ({ ...j })),
      pronunciations: this.state.pronunciations.map((p) => ({ ...p })),
      outputDir: this.state.outputDir,
      expandRupees: this.state.expandRupees,
      localEngineAvailable: this.local.installed,
      aiawaazConnected: this.isAiAwaazConnected()
    }
  }

  async refreshVoices(): Promise<NarrationState> {
    if (this.local.installed) {
      try {
        const voices = await this.local.listVoices()
        this.state.voices = [
          ...this.state.voices.filter((voice) => voice.engine !== 'local-gpu'),
          ...voices
        ]
        this.persist()
      } catch {
        // Preserve saved voices while the local server is offline; generation reports its error.
      }
    }
    if (this.mcpHub && this.isAiAwaazConnected()) {
      try {
        const raw = await this.mcpHub.callTool('aiawaaz', 'list_voices', {})
        const payload = extractMcpPayload(raw)
        const list = Array.isArray(payload)
          ? payload
          : payload &&
              typeof payload === 'object' &&
              Array.isArray((payload as { voices?: unknown[] }).voices)
            ? (payload as { voices: unknown[] }).voices
            : []

        const parsed: NarrationVoice[] = []
        for (const item of list) {
          if (!item || typeof item !== 'object') continue
          const rec = item as Record<string, unknown>
          const id = String(rec.id || rec.voice_id || rec.name || '').trim()
          const name = String(rec.name || rec.label || id).trim()
          if (!id || !name) continue
          parsed.push({
            id,
            name,
            engine: 'aiawaaz',
            language: typeof rec.language === 'string' ? rec.language : undefined,
            description: typeof rec.description === 'string' ? rec.description : undefined
          })
        }

        if (parsed.length > 0) {
          const nonAiawaaz = this.state.voices.filter((v) => v.engine !== 'aiawaaz')
          this.state.voices = [...parsed, ...nonAiawaaz]
          this.persist()
        }
      } catch {
        // Keep existing catalog if remote refresh fails
      }
    }

    this.emitChanged()
    return this.getState()
  }

  async connectLocalStudio(directory: string): Promise<NarrationState> {
    const local = new LocalVoiceStudio(directory)
    if (!local.root || path.resolve(local.root) !== path.resolve(directory))
      throw new Error('Choose your Voice Studio folder containing data/api-token.json.')
    const voices = await local.listVoices()
    this.local = local
    this.state.voices = [
      ...this.state.voices.filter((voice) => voice.engine !== 'local-gpu'),
      ...voices
    ]
    this.persist()
    this.emitChanged()
    return this.getState()
  }

  async generate(input: NarrationGenerateInput): Promise<NarrationJob> {
    const voice = this.state.voices.find(
      (v) => v.engine === input.engine && (v.id === input.voiceId || v.name === input.voiceId)
    )
    const voiceName = voice?.name || input.voiceId || 'Nikhil'
    const shouldExpand = input.expandRupees ?? this.state.expandRupees
    const preparedScript = input.preserveTechnicalTerms
      ? input.script
      : prepareNarrationText(input.script, this.state.pronunciations, shouldExpand)

    const job: NarrationJob = {
      id: makeId('nar'),
      title: input.title.trim() || 'Untitled Narration',
      script: preparedScript,
      format: input.format,
      engine: input.engine,
      voiceId: voice?.id || input.voiceId,
      voiceName,
      expression: input.expression,
      pauseMs: input.pauseMs,
      status: 'generating',
      createdAt: Date.now()
    }

    this.state.jobs.unshift(job)
    this.persist()
    this.emitChanged()

    if (input.engine === 'local-gpu') {
      try {
        const result = await this.local.generate(
          input,
          preparedScript,
          input.outputDir?.trim() || this.state.outputDir
        )
        job.status = 'done'
        job.outputPath = result.outputPath
        job.durationSec = result.durationSec
      } catch (error) {
        job.status = 'error'
        job.error =
          error instanceof Error ? error.message : 'Local Voice Studio could not generate speech.'
      }
      this.persist()
      this.emitChanged()
      return { ...job }
    }

    if (!this.mcpHub || !this.isAiAwaazConnected()) {
      job.status = 'error'
      job.error =
        'AI Awaaz is not connected. Open MCP Hub → AI Awaaz, configure your Authorization header, and click Test Connection.'
      this.persist()
      this.emitChanged()
      return { ...job }
    }

    try {
      const outDir = input.outputDir?.trim() || this.state.outputDir
      ensureDir(outDir)

      const segments = input.format === 'podcast' ? parsePodcastScript(preparedScript) : undefined

      const raw = await this.mcpHub.callTool('aiawaaz', 'generate_speech', {
        text: preparedScript,
        voice: voiceName,
        voice_id: job.voiceId,
        expression: input.expression,
        pause_ms: input.pauseMs,
        format: input.format,
        ...(segments ? { segments } : {})
      })

      const payload = extractMcpPayload(raw) as Record<string, unknown> | string | undefined
      let outputPath: string | undefined
      let durationSec: number | undefined

      if (payload && typeof payload === 'object') {
        const p = payload as Record<string, unknown>
        if (typeof p.outputPath === 'string') outputPath = p.outputPath
        else if (typeof p.file_path === 'string') outputPath = p.file_path
        else if (typeof p.audio_path === 'string') outputPath = p.audio_path
        else if (typeof p.audio_base64 === 'string') {
          const dest = path.join(outDir, `${job.id}.mp3`)
          fs.writeFileSync(dest, Buffer.from(p.audio_base64, 'base64'))
          outputPath = dest
        } else if (typeof p.audio_url === 'string') {
          outputPath = p.audio_url
        }

        if (typeof p.durationSec === 'number') durationSec = p.durationSec
        else if (typeof p.duration === 'number') durationSec = p.duration
      } else if (typeof payload === 'string' && payload.trim()) {
        outputPath = payload.trim()
      }

      job.status = 'done'
      job.outputPath = outputPath
      job.durationSec = durationSec
      job.error = undefined
    } catch (err) {
      job.status = 'error'
      job.error = err instanceof Error ? err.message : String(err)
    }

    this.persist()
    this.emitChanged()
    return { ...job }
  }

  deleteJob(id: string): NarrationState {
    const before = this.state.jobs.length
    this.state.jobs = this.state.jobs.filter((j) => j.id !== id)
    if (this.state.jobs.length !== before) {
      this.persist()
      this.emitChanged()
    }
    return this.getState()
  }

  savePronunciations(items: NarrationPronunciation[], expandRupees?: boolean): NarrationState {
    this.state.pronunciations = items
      .filter((i) => i.term.trim() && i.spoken.trim())
      .map((i) => ({
        term: i.term.trim(),
        spoken: i.spoken.trim(),
        language: i.language === 'hi' ? 'hi' : 'en',
        kind: i.kind === 'name' ? 'name' : 'technical'
      }))
    if (typeof expandRupees === 'boolean') {
      this.state.expandRupees = expandRupees
    }
    this.persist()
    this.emitChanged()
    return this.getState()
  }

  setOutputDir(dir: string): NarrationState {
    const trimmed = dir.trim()
    if (!trimmed) throw new Error('Output directory cannot be empty.')
    ensureDir(trimmed)
    this.state.outputDir = trimmed
    this.persist()
    this.emitChanged()
    return this.getState()
  }

  registerMcpTools(hub: McpHubService): void {
    hub.registerTool(
      'narration_list_voices',
      'List available voices in Narration Studio along with AI Awaaz connection status.',
      () => {
        const st = this.getState()
        return {
          aiawaazConnected: st.aiawaazConnected,
          voices: st.voices
        }
      }
    )

    hub.registerTool(
      'narration_generate',
      'Generate speech narration using Narration Studio (applies pronunciation dictionary and optional rupee expansion).',
      async (args) => {
        const input: NarrationGenerateInput = {
          title: typeof args.title === 'string' ? args.title : 'MCP Narration',
          script: String(args.script || args.text || ''),
          format: args.format === 'reels' || args.format === 'podcast' ? args.format : 'longform',
          engine: args.engine === 'local-gpu' ? 'local-gpu' : 'aiawaaz',
          voiceId: typeof args.voiceId === 'string' ? args.voiceId : 'nikhil',
          expression: typeof args.expression === 'number' ? args.expression : 0.6,
          pauseMs: typeof args.pauseMs === 'number' ? args.pauseMs : 300,
          expandRupees: typeof args.expandRupees === 'boolean' ? args.expandRupees : undefined
        }
        return this.generate(input)
      }
    )
  }
}
