import type { MascotKind } from './types'

export const MASCOTS = [
  { id: 'muri', name: 'Muri', description: 'The thoughtful starling' },
  { id: 'pip', name: 'Pip', description: 'The quiet companion' },
  { id: 'fold', name: 'Fold', description: 'The little organiser' }
] as const

export type MascotRequest =
  | { kind: 'select'; mascot: Exclude<MascotKind, 'custom'> }
  | { kind: 'gif'; filePath?: string }
  | { kind: 'help' }

/** Only explicit, standalone user requests are commands. Never scan prose or CLI instructions. */
export function parseMascotRequest(input: string): MascotRequest | null {
  const raw = input.trim()
  if (!raw || /[\r\n]/.test(raw)) return null
  const slash = /^\/mascot(?:\s+(.*))?$/i.exec(raw)
  const text = (slash ? slash[1] || 'help' : raw)
    .replace(/^(?:hey\s+)?murmur\s*[,!:]?\s*/i, '')
    .replace(/^(?:please\s+)?(?:can you\s+|could you\s+)?/i, '')
    .replace(/\s+please[.!?]*$/i, '')
    .replace(/[.!?]+$/, '')
    .trim()

  if (slash && /^(muri|pip|fold)$/i.test(text)) {
    return { kind: 'select', mascot: text.toLowerCase() as 'muri' | 'pip' | 'fold' }
  }
  const selection =
    /^(?:switch|change|set|use|choose|pick|make)(?:\s+(?:my|the|your|our))?(?:\s+(?:mascot|companion|avatar))?(?:\s+to)?\s+(muri|pip|fold)(?:\s+as\s+(?:(?:my|the|your|our)\s+)?(?:mascot|companion|avatar))?$/i.exec(
      text
    )
  if (
    selection &&
    (slash ||
      /^(?:hey\s+)?murmur\b/i.test(raw) ||
      /\b(mascot|companion|avatar)\b/i.test(text) ||
      /^(switch|change)\s+to\b/i.test(text))
  ) {
    return { kind: 'select', mascot: selection[1].toLowerCase() as 'muri' | 'pip' | 'fold' }
  }
  if (
    /^(?:reset|restore)(?:\s+(?:my|the|your))?\s+(?:mascot|companion|avatar)(?:\s+to\s+(?:default|muri))?$/i.test(
      text
    )
  ) {
    return { kind: 'select', mascot: 'muri' }
  }
  const gif =
    /^(?:(?:use|set|choose|pick|import|upload|change|switch)(?:\s+(?:my|a|an|the|this|own))*\s+)?(?:custom\s+)?gif(?:\s+as\s+(?:(?:my|the|your)\s+)?(?:mascot|companion|avatar))?(?:\s*(?::|from)\s*(.+))?$/i.exec(
      text
    )
  if (gif && (slash || /\bmurmur\b|\bmascot\b|\bcompanion\b|\bavatar\b/i.test(raw))) {
    const filePath = gif[1]?.trim().replace(/^(?:"(.*)"|'(.*)')$/, '$1$2')
    return { kind: 'gif', filePath }
  }
  if (
    (slash && /^(help|customize|customise)$/i.test(text)) ||
    /^(?:customi[sz]e|change|show|choose|pick)(?:\s+(?:my|the|your))?\s+(?:mascot|companion|avatar)(?:\s+options)?$/i.test(
      text
    )
  ) {
    return { kind: 'help' }
  }
  return null
}

export const MASCOT_HELP =
  'I can be Muri, Pip, Fold, or your own GIF. Try “murmur, switch to Pip”, “murmur, use my own GIF as my mascot”, or “/mascot muri”.'
