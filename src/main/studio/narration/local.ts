import fs from 'fs'
import os from 'os'
import path from 'path'
import type { NarrationGenerateInput, NarrationVoice } from '../../../shared/types'

/** Adapter to the existing local Voice Studio; never changes its selected voice or training. */
export class LocalVoiceStudio {
  readonly root?: string
  constructor(root?: string) {
    this.root = [
      root,
      process.env.NARRATION_STUDIO_DIR,
      path.join(os.homedir(), 'Videos', 'NarrationStudio')
    ].find((candidate): candidate is string =>
      Boolean(candidate && fs.existsSync(path.join(candidate, 'data', 'api-token.json')))
    )
  }
  get installed(): boolean {
    return Boolean(this.root)
  }

  private async call(
    operation: string,
    body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    if (!this.root)
      throw new Error(
        'Local Voice Studio was not found. Set NARRATION_STUDIO_DIR to its folder and restart murmur.'
      )
    const saved = JSON.parse(
      fs.readFileSync(path.join(this.root, 'data', 'api-token.json'), 'utf8')
    )
    const response = await fetch(`http://127.0.0.1:7860/api/v1/${operation}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${saved.token}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000)
    }).catch(() => {
      throw new Error('Start your local Voice Studio on port 7860, then refresh voices in murmur.')
    })
    if (!response.ok)
      throw new Error(
        `Local Voice Studio could not complete the request (HTTP ${response.status}). Check its server and local API connection.`
      )
    return (await response.json()) as Record<string, unknown>
  }

  async listVoices(): Promise<NarrationVoice[]> {
    const payload = await this.call('list_voices', {})
    if (!Array.isArray(payload.voices))
      throw new Error('Local Voice Studio returned no voice library.')
    return payload.voices.flatMap((item) => {
      if (!item || typeof item !== 'object') return []
      const record = item as Record<string, unknown>
      if (record.ready === false) return []
      const id = String(record.id || record.voice_id || record.profile || '')
      const name = String(record.name || '')
      return id && name
        ? [
            {
              id,
              name,
              engine: 'local-gpu' as const,
              language: typeof record.language === 'string' ? record.language : undefined
            }
          ]
        : []
    })
  }

  async generate(
    input: NarrationGenerateInput,
    text: string,
    outputDir: string
  ): Promise<{ outputPath: string; durationSec?: number }> {
    const voices = await this.listVoices()
    const voice = voices.find((item) => item.id === input.voiceId)
    if (!voice)
      throw new Error(
        'That trained voice is not in the live Voice Studio library. Refresh and choose a voice.'
      )
    const job = await this.call('generate_speech', {
      text,
      voice_id: voice.id,
      content_format:
        input.format === 'podcast'
          ? 'Podcast'
          : input.format === 'reels'
            ? 'Reels / Shorts'
            : 'Long form',
      ...(input.preserveTechnicalTerms ? { mode: 'Conversation' } : {}),
      language:
        input.speechLanguage === 'hi' || (!input.speechLanguage && /hindi/i.test(voice.name))
          ? 'Hindi / Hinglish'
          : 'English',
      expression: Math.max(0.25, Math.min(0.8, input.expression)),
      pause: input.pauseMs / 1000,
      technical: false,
      dictionary_text: '',
      prices: false,
      output_dir: outputDir,
      ...(input.preserveTechnicalTerms
        ? { check_speech: false, paragraph_files: false, max_retries: 0 }
        : {})
    })
    if (typeof job.id !== 'string')
      throw new Error('Local Voice Studio did not return a speech job.')
    const deadline = Date.now() + 180_000
    while (Date.now() < deadline) {
      const status = await this.call('get_job', { job_id: job.id })
      if (status.state === 'complete') {
        const result = status.result as Record<string, unknown> | undefined
        if (typeof result?.output_path !== 'string' || !fs.existsSync(result.output_path))
          throw new Error('Voice Studio finished without a readable audio file.')
        return { outputPath: result.output_path }
      }
      if (!['queued', 'running'].includes(String(status.state)))
        throw new Error('Voice Studio could not generate this reply. Check its job list.')
      await new Promise((resolve) => setTimeout(resolve, 500))
    }
    // Do not cancel a shared studio job on timeout; it may still finish there.
    throw new Error(
      'Speech is still taking time in Voice Studio. Check its job list before trying again.'
    )
  }
}
