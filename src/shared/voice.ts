/** Mono PCM, 16 kHz, 16-bit WAV, bounded to one minute for private local dictation. */
export function encodeVoiceWav(samples: Float32Array, sampleRate: number): Uint8Array {
  const rate = 16000
  const count = Math.min(rate * 60, Math.floor((samples.length * rate) / sampleRate))
  const bytes = new Uint8Array(44 + count * 2)
  const view = new DataView(bytes.buffer)
  const word = (offset: number, value: string): void => {
    for (let index = 0; index < value.length; index++)
      bytes[offset + index] = value.charCodeAt(index)
  }
  word(0, 'RIFF')
  view.setUint32(4, bytes.length - 8, true)
  word(8, 'WAVE')
  word(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, rate, true)
  view.setUint32(28, rate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  word(36, 'data')
  view.setUint32(40, count * 2, true)
  for (let index = 0; index < count; index++) {
    const start = Math.floor((index * sampleRate) / rate)
    const end = Math.max(start + 1, Math.floor(((index + 1) * sampleRate) / rate))
    let sum = 0
    for (let source = start; source < end; source++) sum += samples[source] || 0
    const value = Math.max(-1, Math.min(1, sum / (end - start)))
    view.setInt16(44 + index * 2, value < 0 ? value * 32768 : value * 32767, true)
  }
  return bytes
}

export function prepareReplySpeech(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/(?:https?:\/\/)[^\s]+/g, ' ')
    .replace(/(\*\*|__)([\s\S]*?)\1/g, '$2')
    .replace(/(?<!\w)([*_])([^*_]+)\1(?!\w)/g, '$2')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/(^|\n)\s{0,3}#{1,6}\s+/g, '$1')
    .replace(/(^|\n)\s*>\s?/g, '$1')
    .replace(/\|/g, ' ')
    .replace(/\b([ij])\+\+/g, '$1 plus plus')
    .replace(/\b([ij])--/g, '$1 minus minus')
    .replace(/\s+/g, ' ')
    .trim()
}
