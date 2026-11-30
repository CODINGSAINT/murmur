import { execFile } from 'child_process'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { prepareReplySpeech } from '../shared/voice'
import type { Message, Settings } from '../shared/types'
import type { NarrationService } from './studio/narration/service'

export function validateVoiceWav(input: Uint8Array): Buffer {
  const bytes = Buffer.from(input)
  if (
    bytes.length < 46 ||
    bytes.length > 44 + 16000 * 60 * 2 ||
    bytes.toString('ascii', 0, 4) !== 'RIFF' ||
    bytes.toString('ascii', 8, 12) !== 'WAVE' ||
    bytes.toString('ascii', 12, 16) !== 'fmt ' ||
    bytes.readUInt32LE(16) !== 16 ||
    bytes.readUInt16LE(20) !== 1 ||
    bytes.readUInt16LE(22) !== 1 ||
    bytes.readUInt32LE(24) !== 16000 ||
    bytes.readUInt32LE(28) !== 32000 ||
    bytes.readUInt16LE(32) !== 2 ||
    bytes.readUInt16LE(34) !== 16 ||
    bytes.toString('ascii', 36, 40) !== 'data' ||
    bytes.readUInt32LE(40) !== bytes.length - 44 ||
    bytes.readUInt32LE(4) !== bytes.length - 8 ||
    bytes.length % 2
  ) {
    throw new Error('Please record up to one minute of audio using murmur’s microphone.')
  }
  return bytes
}

export async function transcribeVoice(
  input: Uint8Array
): Promise<{ text: string; language: string }> {
  if (process.platform !== 'win32')
    throw new Error(
      'Local microphone dictation currently requires Windows. Trained-voice playback works through Voice Studio.'
    )
  const bytes = validateVoiceWav(input)
  const transcribeScript = path
    .join(__dirname, '../../resources/transcribe.ps1')
    .replace(/app\.asar([\\/])/, 'app.asar.unpacked$1')
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'murmur-dictation-'))
  try {
    const file = path.join(folder, 'speech.wav')
    fs.writeFileSync(file, bytes)
    return await new Promise((resolve, reject) => {
      execFile(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-Command', fs.readFileSync(transcribeScript, 'utf8')],
        {
          windowsHide: true,
          timeout: 90_000,
          maxBuffer: 128 * 1024,
          encoding: 'utf8',
          env: { ...process.env, MURMUR_AUDIO_PATH: file }
        },
        (error, stdout) => {
          if (error)
            return reject(
              new Error(
                'Local dictation could not hear that. Check Windows microphone access and the installed English speech recognizer.'
              )
            )
          try {
            const result = JSON.parse(stdout.replace(/^\uFEFF/, '').trim())
            resolve({
              text: String(result.text || ''),
              language: String(result.language || 'en-US')
            })
          } catch {
            reject(new Error('Local dictation returned no transcript. Please try again.'))
          }
        }
      )
    })
  } finally {
    fs.rmSync(folder, { recursive: true, force: true })
  }
}

export async function speakReply(
  message: Message,
  settings: Settings,
  narration: NarrationService
): Promise<{ audio: string; voiceName: string }> {
  if (message.role !== 'agent' || message.status !== 'done')
    throw new Error('Choose a completed reply to hear it.')
  const script = prepareReplySpeech(message.text)
  if (!script || script.length > 6000)
    throw new Error('Ask for a shorter spoken reply (up to 6000 characters).')
  const state = await narration.refreshVoices()
  const voice = state.voices.find(
    (entry) =>
      entry.id === settings.chatVoiceId &&
      (!settings.chatVoiceEngine || entry.engine === settings.chatVoiceEngine)
  )
  if (!voice)
    throw new Error('Refresh voices and choose a trained reply voice from Narration Studio.')
  const result = await narration.generate({
    title: `Chat reply · ${message.id}`,
    script,
    format: 'longform',
    engine: voice.engine,
    voiceId: voice.id,
    expression: 0.5,
    pauseMs: 200,
    preserveTechnicalTerms: true,
    speechLanguage: settings.chatVoiceLanguage ?? 'en'
  })
  if (result.status !== 'done' || !result.outputPath)
    throw new Error(result.error || 'Voice Studio returned no audio for this reply.')
  if (/^https?:/i.test(result.outputPath))
    throw new Error(
      'This voice returned a remote audio link. Choose a local trained voice for chat playback.'
    )
  const stat = fs.statSync(result.outputPath)
  if (!stat.isFile() || stat.size > 20 * 1024 * 1024)
    throw new Error('The reply audio is too large to play in chat.')
  const mime = path.extname(result.outputPath).toLowerCase() === '.wav' ? 'audio/wav' : 'audio/mpeg'
  return {
    audio: `data:${mime};base64,${fs.readFileSync(result.outputPath).toString('base64')}`,
    voiceName: voice.name
  }
}
