import fs from 'fs'
import path from 'path'
import { expect, it } from 'vitest'
import { LocalVoiceStudio } from '../src/main/studio/narration/local'

it.skipIf(process.env.MURMUR_LIVE_VOICE !== '1')(
  'generates a short reply through the live trained voice engine',
  async () => {
    const adapter = new LocalVoiceStudio()
    const voices = await adapter.listVoices()
    const voice = voices.find((entry) => entry.name === 'Pallav - English')
    expect(voice).toBeDefined()
    const output = process.env.MURMUR_VOICE_TEST_OUTPUT!
    const result = await adapter.generate(
      {
        title: 'Murmur voice check',
        preserveTechnicalTerms: true,
        script: 'Hi Pallav. I am ready to help you create.',
        voiceId: voice!.id,
        engine: 'local-gpu',
        format: 'longform',
        expression: 0.5,
        pauseMs: 200
      },
      'Hi Pallav. I am ready to help you create.',
      output
    )
    expect(fs.statSync(result.outputPath).size).toBeGreaterThan(1000)
    fs.copyFileSync(result.outputPath, path.join(output, 'murmur-trained-voice-check.mp3'))
    console.log(
      `Voice verified: ${voice!.name}; profile ${voice!.id}; audio ${path.join(output, 'murmur-trained-voice-check.mp3')}`
    )
  },
  200_000
)
