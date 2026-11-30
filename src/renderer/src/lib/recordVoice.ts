import { encodeVoiceWav } from '../../../shared/voice'

export interface VoiceRecording {
  stop(): Promise<Uint8Array>
  cancel(): void
}

export async function recordVoice(): Promise<VoiceRecording> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 },
    video: false
  })
  let context: AudioContext
  try {
    context = new AudioContext({ sampleRate: 16000 })
    await context.resume()
  } catch (error) {
    stream.getTracks().forEach((track) => track.stop())
    throw error
  }
  const input = context.createMediaStreamSource(stream)
  // A small processor keeps capture local and supports the bundled Electron version.
  const processor = context.createScriptProcessor(4096, 1, 1)
  const muted = context.createGain()
  muted.gain.value = 0
  const chunks: Float32Array[] = []
  let frames = 0
  let stopped = false
  processor.onaudioprocess = (event) => {
    if (stopped || frames >= context.sampleRate * 60) return
    const samples = event.inputBuffer.getChannelData(0).slice()
    chunks.push(samples)
    frames += samples.length
  }
  input.connect(processor)
  processor.connect(muted)
  muted.connect(context.destination)
  const release = (): void => {
    stopped = true
    processor.onaudioprocess = null
    input.disconnect()
    processor.disconnect()
    muted.disconnect()
    stream.getTracks().forEach((track) => track.stop())
    void context.close()
  }
  return {
    async stop() {
      if (stopped) throw new Error('Recording already stopped.')
      release()
      const samples = new Float32Array(frames)
      let offset = 0
      for (const chunk of chunks) {
        samples.set(chunk, offset)
        offset += chunk.length
      }
      return encodeVoiceWav(samples, context.sampleRate)
    },
    cancel: release
  }
}
