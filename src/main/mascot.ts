import fs from 'fs'
import path from 'path'
import { MASCOTS, MASCOT_HELP, parseMascotRequest } from '../shared/mascot'
import type { MascotReply } from '../shared/types'
import type { MurmurStore } from './store'

export const MAX_MASCOT_GIF_BYTES = 5 * 1024 * 1024

/** Import bytes, not a remote URL or an executable file path. */
export function readMascotGif(filePath: string): string {
  if (!path.isAbsolute(filePath) || path.extname(filePath).toLowerCase() !== '.gif') {
    throw new Error('Choose a local .gif file with an absolute path.')
  }
  const handle = fs.openSync(filePath, 'r')
  try {
    const stat = fs.fstatSync(handle)
    if (!stat.isFile() || stat.size > MAX_MASCOT_GIF_BYTES || stat.size < 14) {
      throw new Error('Choose a GIF smaller than 5 MB.')
    }
    const bytes = Buffer.alloc(stat.size)
    let offset = 0
    while (offset < bytes.length) {
      const count = fs.readSync(handle, bytes, offset, bytes.length - offset, offset)
      if (!count) throw new Error('Could not read the complete GIF. Please choose it again.')
      offset += count
    }
    const signature = bytes.subarray(0, 6).toString('ascii')
    const width = bytes.readUInt16LE(6)
    const height = bytes.readUInt16LE(8)
    if (
      !['GIF87a', 'GIF89a'].includes(signature) ||
      !width ||
      !height ||
      width > 2048 ||
      height > 2048 ||
      bytes[bytes.length - 1] !== 0x3b
    ) {
      throw new Error('Choose a valid GIF, at most 2048 × 2048 pixels.')
    }
    return `data:image/gif;base64,${bytes.toString('base64')}`
  } finally {
    fs.closeSync(handle)
  }
}

export async function customizeMascot(
  request: string,
  store: MurmurStore,
  pickGif: () => Promise<string | null>
): Promise<MascotReply> {
  const command = parseMascotRequest(request)
  if (!command) return { handled: false }
  if (command.kind === 'help') return { handled: true, message: MASCOT_HELP }
  try {
    if (command.kind === 'select') {
      const settings = store.updateSettings({ mascot: command.mascot })
      const name = MASCOTS.find((m) => m.id === command.mascot)!.name
      return {
        handled: true,
        settings,
        message: `${name} is your companion now. I’ll remember your choice.`
      }
    }
    const filePath = command.filePath || (await pickGif())
    if (!filePath)
      return { handled: true, message: 'No GIF selected. Your companion stays as it is.' }
    const mascotGif = readMascotGif(filePath)
    const settings = store.updateSettings({ mascot: 'custom', mascotGif })
    return {
      handled: true,
      settings,
      message: 'Your GIF is my new look. It’s saved here, so you can move the original file.'
    }
  } catch (error) {
    return {
      handled: true,
      message:
        error instanceof Error ? error.message : 'I couldn’t change my look. Please try again.'
    }
  }
}
