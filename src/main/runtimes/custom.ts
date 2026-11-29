import fs from 'fs'
import path from 'path'
import YAML from 'yaml'
import type { ParserKind, PromptMode, RuntimeDefinition } from '../../shared/types'

const VALID_PARSERS = new Set<ParserKind>([
  'claude-stream',
  'codex-json',
  'agy-stream',
  'opencode-json',
  'text'
])
const VALID_PROMPT_MODES = new Set<PromptMode>(['stdin', 'arg', 'file'])

export function customRuntimesPath(userDataDir: string): string {
  return path.join(userDataDir, 'runtimes.yaml')
}

function normalizeCustomRuntime(raw: unknown): RuntimeDefinition | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const id = typeof r.id === 'string' ? r.id.trim() : ''
  const name = typeof r.name === 'string' ? r.name.trim() : ''
  const executables = Array.isArray(r.executables)
    ? r.executables.filter((e): e is string => typeof e === 'string' && e.trim().length > 0)
    : []
  if (!id || !name || executables.length === 0) return null

  const promptMode = VALID_PROMPT_MODES.has(r.promptMode as PromptMode)
    ? (r.promptMode as PromptMode)
    : 'stdin'
  const parser = VALID_PARSERS.has(r.parser as ParserKind) ? (r.parser as ParserKind) : 'text'

  const strArr = (v: unknown): string[] | undefined =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : undefined

  return {
    id,
    name,
    vendor: typeof r.vendor === 'string' ? r.vendor : undefined,
    color: typeof r.color === 'string' && r.color.trim() ? r.color.trim() : '#6366F1',
    executables,
    candidates: strArr(r.candidates),
    args: strArr(r.args) ?? [],
    modelArgs: strArr(r.modelArgs),
    permissionArgs: strArr(r.permissionArgs),
    resumeArgs: strArr(r.resumeArgs),
    extraDirArgs: strArr(r.extraDirArgs),
    promptMode,
    promptArgs: strArr(r.promptArgs),
    parser,
    permissionModes: Array.isArray(r.permissionModes)
      ? (r.permissionModes as RuntimeDefinition['permissionModes'])
      : undefined,
    defaultPermission: typeof r.defaultPermission === 'string' ? r.defaultPermission : undefined,
    suggestedModels: strArr(r.suggestedModels),
    loginHint: typeof r.loginHint === 'string' ? r.loginHint : undefined,
    installHint: typeof r.installHint === 'string' ? r.installHint : undefined,
    docsUrl: typeof r.docsUrl === 'string' ? r.docsUrl : undefined,
    builtin: false
  }
}

export function loadCustomRuntimes(userDataDir: string): RuntimeDefinition[] {
  const filePath = customRuntimesPath(userDataDir)
  if (!fs.existsSync(filePath)) return []
  try {
    const content = fs.readFileSync(filePath, 'utf8')
    const parsed = YAML.parse(content)
    const list = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object' && Array.isArray((parsed as Record<string, unknown>).runtimes)
        ? ((parsed as Record<string, unknown>).runtimes as unknown[])
        : []
    const out: RuntimeDefinition[] = []
    for (const item of list) {
      const norm = normalizeCustomRuntime(item)
      if (norm) out.push(norm)
    }
    return out
  } catch {
    return []
  }
}

export function saveCustomRuntimes(userDataDir: string, defs: RuntimeDefinition[]): void {
  const filePath = customRuntimesPath(userDataDir)
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  const cleaned = defs.map((d) => ({ ...d, builtin: false }))
  const yamlText = YAML.stringify({ runtimes: cleaned })
  const tmpPath = `${filePath}.tmp.${process.pid}.${Date.now()}`
  fs.writeFileSync(tmpPath, yamlText, 'utf8')
  fs.renameSync(tmpPath, filePath)
}

export function upsertCustomRuntime(
  userDataDir: string,
  def: RuntimeDefinition
): RuntimeDefinition[] {
  const existing = loadCustomRuntimes(userDataDir)
  const norm = normalizeCustomRuntime(def)
  if (!norm) {
    throw new Error('Invalid runtime definition: id, name, and executables are required.')
  }
  const idx = existing.findIndex((r) => r.id === norm.id)
  if (idx >= 0) {
    existing[idx] = norm
  } else {
    existing.push(norm)
  }
  saveCustomRuntimes(userDataDir, existing)
  return existing
}

export function removeCustomRuntime(userDataDir: string, id: string): RuntimeDefinition[] {
  const existing = loadCustomRuntimes(userDataDir)
  const filtered = existing.filter((r) => r.id !== id)
  saveCustomRuntimes(userDataDir, filtered)
  return filtered
}
