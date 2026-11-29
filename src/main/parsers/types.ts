import path from 'path'
import type { ToolCall, ToolKind, Usage } from '../../shared/types'

export type ParsedEvent =
  | { type: 'session'; id: string }
  | { type: 'text'; delta: string }
  | { type: 'thinking'; delta: string }
  | { type: 'tool'; tool: ToolCall }
  | { type: 'usage'; usage: Usage }
  | { type: 'result'; text?: string; isError?: boolean; errorText?: string }
  | { type: 'log'; line: string }

export interface LineParser {
  feed(line: string): ParsedEvent[]
  end(): ParsedEvent[]
}

export const MAX_TOOL_IO_CHARS = 8000

export function truncateText(value: string | undefined, max = MAX_TOOL_IO_CHARS): string | undefined {
  if (value == null) return undefined
  if (value.length <= max) return value
  return value.slice(0, max) + `\n… [truncated ${value.length - max} chars]`
}

export function formatToolInput(input: unknown): string | undefined {
  if (input == null) return undefined
  if (typeof input === 'string') return truncateText(input)
  try {
    return truncateText(JSON.stringify(input, null, 2))
  } catch {
    return truncateText(String(input))
  }
}

export function normalizeToolKind(rawName: string): ToolKind {
  const n = rawName.toLowerCase()
  if (
    n === 'bash' ||
    n === 'shell' ||
    n === 'powershell' ||
    n === 'run_command' ||
    n === 'command_execution' ||
    n === 'exec' ||
    n.includes('terminal') ||
    n.includes('command')
  ) {
    return 'shell'
  }
  if (
    n === 'read' ||
    n === 'view_file' ||
    n === 'read_file' ||
    n === 'cat' ||
    n === 'list_dir' ||
    n === 'view_file_outline'
  ) {
    return 'read'
  }
  if (
    n === 'edit' ||
    n === 'multiedit' ||
    n === 'multi_edit' ||
    n === 'file_change' ||
    n === 'replace_file_content' ||
    n === 'multi_replace_file_content' ||
    n === 'edit_file' ||
    n === 'notebookedit' ||
    n === 'notebook_edit' ||
    n === 'sed_file' ||
    n.includes('replace')
  ) {
    return 'edit'
  }
  if (n === 'write' || n === 'write_file' || n === 'write_to_file' || n === 'create_file') {
    return 'write'
  }
  if (
    n === 'grep' ||
    n === 'glob' ||
    n === 'grep_search' ||
    n === 'find_by_name' ||
    n === 'search' ||
    n === 'ripgrep' ||
    n === 'codebase_search'
  ) {
    return 'search'
  }
  if (
    n === 'webfetch' ||
    n === 'websearch' ||
    n === 'web_search' ||
    n === 'web_fetch' ||
    n === 'search_web' ||
    n === 'read_url_content' ||
    n.includes('browser')
  ) {
    return 'web'
  }
  if (
    n === 'task' ||
    n === 'subagent' ||
    n === 'invoke_subagent' ||
    n === 'todo_list' ||
    n === 'todowrite' ||
    n === 'agent'
  ) {
    return 'task'
  }
  return 'other'
}

function shortPath(p: string): string {
  const normalized = p.replace(/\\/g, '/')
  const base = path.posix.basename(normalized)
  const dir = path.posix.basename(path.posix.dirname(normalized))
  if (dir && dir !== '.' && dir !== '/') {
    return `${dir}/${base}`
  }
  return base || p
}

function cleanCommandTitle(cmd: string): string {
  const trimmed = cmd.trim()
  // Unwrap PowerShell -Command '...' wrapper used by Codex on Windows
  const psMatch = trimmed.match(/-Command\s+['"](.+?)['"]\s*$/i)
  const effective = psMatch ? psMatch[1] : trimmed
  return effective.length > 72 ? effective.slice(0, 71) + '…' : effective
}

export function extractToolTitle(rawName: string, input: unknown): string {
  if (typeof input === 'string' && input.trim()) {
    return cleanCommandTitle(input)
  }
  if (input && typeof input === 'object') {
    const obj = input as Record<string, unknown>
    const cmd = obj.command ?? obj.CommandLine ?? obj.cmd
    if (typeof cmd === 'string' && cmd.trim()) {
      return cleanCommandTitle(cmd)
    }
    const filePath =
      obj.file_path ??
      obj.filePath ??
      obj.path ??
      obj.Path ??
      obj.TargetFile ??
      obj.AbsolutePath ??
      obj.DirectoryPath
    if (typeof filePath === 'string' && filePath.trim()) {
      return shortPath(filePath)
    }
    const pattern = obj.pattern ?? obj.query ?? obj.Query ?? obj.SearchPath ?? obj.glob
    if (typeof pattern === 'string' && pattern.trim()) {
      return pattern.length > 64 ? pattern.slice(0, 63) + '…' : pattern
    }
    const url = obj.url ?? obj.Url ?? obj.uri
    if (typeof url === 'string' && url.trim()) {
      return url.length > 64 ? url.slice(0, 63) + '…' : url
    }
    const desc = obj.description ?? obj.prompt ?? obj.title
    if (typeof desc === 'string' && desc.trim()) {
      return desc.length > 64 ? desc.slice(0, 63) + '…' : desc
    }
  }
  return rawName
}

export function tryParseJson(line: string): Record<string, unknown> | null {
  const trimmed = line.replace(/^\uFEFF/, '').trim()
  if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) return null
  try {
    const parsed = JSON.parse(trimmed)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null
  } catch {
    return null
  }
}
