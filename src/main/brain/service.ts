import fs from 'fs'
import os from 'os'
import path from 'path'
import type { BrainNoteSummary, BrainSummary } from '../../shared/types'

const MAX_NOTE_CHARS = 120_000
const MAX_AGENTS_EXCERPT = 3_500
const MAX_POLICY_EXCERPT = 1_500
const MAX_RECENT_NOTES = 50

function isDirectory(dirPath: string): boolean {
  try {
    return fs.existsSync(dirPath) && fs.statSync(dirPath).isDirectory()
  } catch {
    return false
  }
}

function isFile(filePath: string): boolean {
  try {
    return fs.existsSync(filePath) && fs.statSync(filePath).isFile()
  } catch {
    return false
  }
}

function toPosixRelative(rootDir: string, fullPath: string): string {
  return path.relative(rootDir, fullPath).split(path.sep).join('/')
}

function noteTitleFromFilename(fileName: string): string {
  return path.basename(fileName, path.extname(fileName))
}

function readExcerpt(filePath: string, maxChars: number): string | undefined {
  if (!isFile(filePath)) return undefined
  try {
    const raw = fs.readFileSync(filePath, 'utf8').trim()
    if (!raw) return undefined
    if (raw.length <= maxChars) return raw
    return `${raw.slice(0, maxChars).trimEnd()}\n\n[... truncated to ${maxChars} chars; read full file in vault if needed ...]`
  } catch {
    return undefined
  }
}

/**
 * Checks the portable default vault path (`~/development/brain`).
 * Returns the resolved path only if it exists and contains `AGENTS.md` or a `Brain` directory.
 */
export function detectDefaultBrainDir(): string | undefined {
  const candidate = path.join(os.homedir(), 'development', 'brain')
  if (!isDirectory(candidate)) return undefined
  const hasAgents = isFile(path.join(candidate, 'AGENTS.md'))
  const hasBrainSubdir = isDirectory(path.join(candidate, 'Brain'))
  if (!hasAgents && !hasBrainSubdir) return undefined
  return candidate
}

function scanMarkdownDir(
  rootDir: string,
  dirPath: string,
  categorize: (fileName: string) => BrainNoteSummary['category'],
  out: BrainNoteSummary[]
): void {
  if (!isDirectory(dirPath)) return
  let entries: fs.Dirent[]
  try {
    entries = fs.readdirSync(dirPath, { withFileTypes: true })
  } catch {
    return
  }

  for (const entry of entries) {
    if (!entry.isFile()) continue
    if (!entry.name.toLowerCase().endsWith('.md')) continue
    const fullPath = path.join(dirPath, entry.name)
    try {
      const stat = fs.statSync(fullPath)
      out.push({
        relativePath: toPosixRelative(rootDir, fullPath),
        title: noteTitleFromFilename(entry.name),
        category: categorize(entry.name),
        updatedAt: Math.round(stat.mtimeMs),
        sizeBytes: stat.size
      })
    } catch {
      // Ignore unreadable files
    }
  }
}

export function getBrainSummary(memoryDir?: string): BrainSummary {
  const trimmed = memoryDir?.trim()
  if (!trimmed) {
    return {
      configured: false,
      accessible: false,
      hasAgentsMd: false,
      hasPolicyMd: false,
      hasJournalTool: false,
      noteCount: 0,
      recentNotes: []
    }
  }

  const rootDir = path.resolve(trimmed)
  if (!isDirectory(rootDir)) {
    return {
      configured: true,
      accessible: false,
      rootDir,
      hasAgentsMd: false,
      hasPolicyMd: false,
      hasJournalTool: false,
      noteCount: 0,
      recentNotes: []
    }
  }

  const hasAgentsMd = isFile(path.join(rootDir, 'AGENTS.md'))
  const hasPolicyMd = isFile(path.join(rootDir, 'coordination', 'POLICY.md'))
  const hasJournalTool = isFile(path.join(rootDir, 'tools', 'brain_journal.py'))

  const notes: BrainNoteSummary[] = []

  // 1. Top-level *.md → category: 'core'
  scanMarkdownDir(rootDir, rootDir, () => 'core', notes)

  // 2. Brain/*.md → 'handoff' if filename starts with Handoff, else 'note'
  scanMarkdownDir(
    rootDir,
    path.join(rootDir, 'Brain'),
    (fileName) => (/^handoff/i.test(fileName) ? 'handoff' : 'note'),
    notes
  )

  // 3. Journal/*/*/*.md → category: 'journal'
  const journalRoot = path.join(rootDir, 'Journal')
  if (isDirectory(journalRoot)) {
    try {
      const level1 = fs.readdirSync(journalRoot, { withFileTypes: true })
      for (const d1 of level1) {
        if (!d1.isDirectory()) continue
        const p1 = path.join(journalRoot, d1.name)
        let level2: fs.Dirent[]
        try {
          level2 = fs.readdirSync(p1, { withFileTypes: true })
        } catch {
          continue
        }
        for (const d2 of level2) {
          if (!d2.isDirectory()) continue
          scanMarkdownDir(rootDir, path.join(p1, d2.name), () => 'journal', notes)
        }
      }
    } catch {
      // Ignore unreadable Journal tree
    }
  }

  notes.sort((a, b) => b.updatedAt - a.updatedAt)

  return {
    configured: true,
    accessible: true,
    rootDir,
    hasAgentsMd,
    hasPolicyMd,
    hasJournalTool,
    noteCount: notes.length,
    recentNotes: notes.slice(0, MAX_RECENT_NOTES)
  }
}

export function readBrainNote(
  memoryDir: string | undefined,
  relativePath: string
): { relativePath: string; content: string } {
  const trimmedDir = memoryDir?.trim()
  if (!trimmedDir) {
    throw new Error('Shared brain directory is not configured.')
  }

  if (typeof relativePath !== 'string' || !relativePath.trim() || relativePath.includes('\0')) {
    throw new Error('Invalid brain note path.')
  }

  const rootDir = path.resolve(trimmedDir)
  if (!isDirectory(rootDir)) {
    throw new Error(`Shared brain directory does not exist: ${rootDir}`)
  }

  const normalized = relativePath.trim().replace(/\\/g, '/')
  if (normalized.startsWith('/') || /^[a-zA-Z]:/.test(normalized)) {
    throw new Error('Invalid brain note path: absolute paths are not allowed.')
  }
  if (normalized.split('/').includes('..')) {
    throw new Error('Invalid brain note path: path traversal is not allowed.')
  }

  const targetPath = path.resolve(rootDir, normalized)
  const rel = path.relative(rootDir, targetPath)
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error('Invalid brain note path: escapes brain vault root.')
  }

  if (!isFile(targetPath)) {
    throw new Error(`Brain note not found: ${normalized}`)
  }

  // Guard against symlinks pointing outside the vault
  const realRoot = fs.realpathSync(rootDir)
  const realTarget = fs.realpathSync(targetPath)
  const realRel = path.relative(realRoot, realTarget)
  if (!realRel || realRel.startsWith('..') || path.isAbsolute(realRel)) {
    throw new Error('Invalid brain note path: symlink escapes brain vault root.')
  }

  const raw = fs.readFileSync(targetPath, 'utf8')
  const content =
    raw.length > MAX_NOTE_CHARS
      ? `${raw.slice(0, MAX_NOTE_CHARS)}\n\n[Truncated: note exceeded ${MAX_NOTE_CHARS.toLocaleString('en-US')} characters (${raw.length.toLocaleString('en-US')} total).]`
      : raw

  return {
    relativePath: toPosixRelative(rootDir, targetPath),
    content
  }
}

export function buildBrainContext(memoryDir: string | undefined, runtimeId: string): string {
  const trimmed = memoryDir?.trim()
  if (!trimmed) return ''

  const rootDir = path.resolve(trimmed)
  if (!isDirectory(rootDir)) return ''

  const agentsPath = path.join(rootDir, 'AGENTS.md')
  const policyPath = path.join(rootDir, 'coordination', 'POLICY.md')
  const journalsIndexPath = path.join(rootDir, 'Brain', 'Agent Journals.md')
  const journalToolPath = path.join(rootDir, 'tools', 'brain_journal.py')

  const keyFiles: string[] = []
  if (isFile(agentsPath)) keyFiles.push('AGENTS.md')
  if (isFile(policyPath)) keyFiles.push('coordination/POLICY.md')
  if (isFile(journalsIndexPath)) keyFiles.push('Brain/Agent Journals.md')

  const lines: string[] = [
    '### Shared Brain Vault',
    `Vault path: ${rootDir}`
  ]

  if (keyFiles.length > 0) {
    lines.push(`Key vault docs: ${keyFiles.join(', ')}`)
  }

  if (isFile(journalToolPath)) {
    lines.push(
      `Journaling tool for ${runtimeId}: ${journalToolPath} (use this to log work/handoffs to the shared journal when appropriate).`
    )
  }

  const agentsExcerpt = readExcerpt(agentsPath, MAX_AGENTS_EXCERPT)
  if (agentsExcerpt) {
    lines.push(`#### Vault Rules (AGENTS.md)\n${agentsExcerpt}`)
  }

  const policyExcerpt = readExcerpt(policyPath, MAX_POLICY_EXCERPT)
  if (policyExcerpt) {
    lines.push(`#### Coordination Policy (coordination/POLICY.md)\n${policyExcerpt}`)
  }

  return lines.join('\n\n')
}
