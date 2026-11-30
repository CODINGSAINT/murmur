import fs from 'fs'
import os from 'os'
import path from 'path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { encodeVoiceWav, prepareReplySpeech } from '../src/shared/voice'
import { validateVoiceWav } from '../src/main/voice'
import { LocalVoiceStudio } from '../src/main/studio/narration/local'

const folders: string[] = []
afterEach(() => {
  vi.unstubAllGlobals()
  for (const folder of folders.splice(0)) fs.rmSync(folder, { recursive: true, force: true })
})

describe('local voice capture', () => {
  it('encodes different device sample rates into the bounded format accepted by dictation', () => {
    const samples = new Float32Array(48000).fill(0.5)
    const wav = encodeVoiceWav(samples, 48000)
    const parsed = validateVoiceWav(wav)
    expect(parsed.length).toBe(32044)
    expect(parsed.readUInt32LE(24)).toBe(16000)
    expect(parsed.readInt16LE(44)).toBe(16383)
  })
  it('rejects malformed WAVs and does not accept arbitrary files through audio IPC', () => {
    expect(() => validateVoiceWav(new Uint8Array(60))).toThrow()
    const wav = encodeVoiceWav(new Float32Array(160), 16000)
    wav[22] = 2
    expect(() => validateVoiceWav(wav)).toThrow()
  })
  it('caps recordings at one minute and clips out-of-range samples', () => {
    const wav = encodeVoiceWav(new Float32Array(16000 * 61).fill(-2), 16000)
    expect(wav.length).toBe(16000 * 60 * 2 + 44)
    expect(validateVoiceWav(wav).readInt16LE(44)).toBe(-32768)
  })
  it('keeps Hinglish technical identifiers and speaks actual increment operations', () => {
    expect(prepareReplySpeech('## API\nUse `cache_key` with **Redis**, C# and best_sum.')).toBe(
      'API Use cache_key with Redis, C# and best_sum.'
    )
    expect(
      prepareReplySpeech(
        '**Sum** target से छोटा है, तो `left` आगे। i++ और j--।\n```java\nsecretCode();\n```'
      )
    ).toBe('Sum target से छोटा है, तो left आगे। i plus plus और j minus minus।')
  })
})

describe('trained Voice Studio adapter', () => {
  function fixture(): { adapter: LocalVoiceStudio; audio: string } {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'murmur-local-voice-'))
    folders.push(root)
    fs.mkdirSync(path.join(root, 'data'))
    fs.writeFileSync(
      path.join(root, 'data/api-token.json'),
      JSON.stringify({ token: 'test-only-token' })
    )
    const audio = path.join(root, 'reply.mp3')
    fs.writeFileSync(audio, 'test audio result')
    return { adapter: new LocalVoiceStudio(root), audio }
  }
  it('uses live profile IDs and sends the selected voice explicitly without changing studio defaults', async () => {
    const { adapter, audio } = fixture()
    const calls: { operation: string; payload: Record<string, unknown> }[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, options: RequestInit) => {
        const operation = url.split('/').pop()!
        calls.push({ operation, payload: JSON.parse(String(options.body)) })
        if (operation === 'list_voices')
          return Response.json({
            voices: [
              { profile: 'trained-hi', name: 'Pallav - Hindi', ready: true },
              { profile: 'unfinished', name: 'Unfinished', ready: false }
            ]
          })
        if (operation === 'generate_speech') return Response.json({ id: 'job-1' })
        return Response.json({ state: 'complete', result: { output_path: audio } })
      })
    )
    expect(await adapter.listVoices()).toEqual([
      { id: 'trained-hi', name: 'Pallav - Hindi', engine: 'local-gpu', language: undefined }
    ])
    const result = await adapter.generate(
      {
        title: 'Reply',
        script: 'Redis और API',
        preserveTechnicalTerms: true,
        voiceId: 'trained-hi',
        engine: 'local-gpu',
        format: 'longform',
        expression: 0.5,
        pauseMs: 200
      },
      'Redis और API',
      path.dirname(audio)
    )
    expect(result.outputPath).toBe(audio)
    expect(calls.find((call) => call.operation === 'generate_speech')?.payload).toMatchObject({
      voice_id: 'trained-hi',
      language: 'Hindi / Hinglish',
      text: 'Redis और API',
      mode: 'Conversation',
      content_format: 'Long form',
      technical: false,
      dictionary_text: ''
    })
    expect(calls.some((call) => call.operation === 'select_voice')).toBe(false)
  })
  it('reports an offline engine without exposing the local token', async () => {
    const { adapter } = fixture()
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('test-only-token')
      })
    )
    await expect(adapter.listVoices()).rejects.toThrow('Start your local Voice Studio')
  })
  it('rejects stale selected voice IDs before synthesis', async () => {
    const { adapter } = fixture()
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ voices: [] }))
    )
    await expect(
      adapter.generate(
        {
          title: 'Reply',
          preserveTechnicalTerms: true,
          script: 'Hi',
          voiceId: 'missing',
          engine: 'local-gpu',
          format: 'longform',
          expression: 0.5,
          pauseMs: 200
        },
        'Hi',
        'unused'
      )
    ).rejects.toThrow('live Voice Studio library')
  })
})
