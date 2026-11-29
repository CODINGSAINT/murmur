import clsx, { type ClassValue } from 'clsx'
import type { Agent, Usage } from '../../../shared/types'

export function cn(...inputs: ClassValue[]): string {
  return clsx(inputs)
}

export function formatRelativeTime(ts: number): string {
  const diff = Date.now() - ts
  if (diff < 15_000) return 'now'
  if (diff < 60_000) return `${Math.floor(diff / 1000)}s`
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m`
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h`
  const d = new Date(ts)
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

export function formatClockTime(ts: number): string {
  return new Date(ts).toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit'
  })
}

export function formatDuration(startedAt?: number, finishedAt?: number): string {
  if (!startedAt) return '—'
  const end = finishedAt ?? Date.now()
  const ms = Math.max(0, end - startedAt)
  if (ms < 1000) return `${ms}ms`
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`
  const mins = Math.floor(ms / 60_000)
  const secs = Math.floor((ms % 60_000) / 1000)
  return `${mins}m ${secs}s`
}

export function formatTokens(n?: number): string {
  if (n == null) return '—'
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`
  return String(n)
}

export function formatCost(usage?: Usage): string | null {
  if (!usage?.costUsd) return null
  if (usage.costUsd < 0.01) return `$${usage.costUsd.toFixed(4)}`
  return `$${usage.costUsd.toFixed(3)}`
}

export function shortPath(p?: string): string {
  if (!p) return ''
  const norm = p.replace(/\\/g, '/')
  const parts = norm.split('/').filter(Boolean)
  if (parts.length <= 2) return norm
  return `…/${parts.slice(-2).join('/')}`
}

export function extractMentions(text: string, agents: Agent[]): string[] {
  const handles = new Set<string>()
  const re = /@([a-z0-9-_]+)/gi
  let m: RegExpExecArray | null
  while ((m = re.exec(text)) !== null) {
    handles.add(m[1].toLowerCase())
  }
  return agents.filter((a) => handles.has(a.handle.toLowerCase())).map((a) => a.id)
}

export function sanitizeHandle(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9-_]/g, '')
    .slice(0, 24)
}

export function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '')
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean
  const num = parseInt(full, 16)
  if (Number.isNaN(num)) return [124, 140, 248]
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255]
}

export const AGENT_COLOR_PALETTE = [
  '#D97757', // Claude terracotta
  '#10A37F', // Codex emerald
  '#7C8CF8', // Antigravity indigo
  '#4285F4', // Gemini azure
  '#F59E0B', // OpenCode amber
  '#EC4899', // Rose
  '#06B6D4', // Cyan
  '#A855F7', // Violet
  '#22C55E', // Green
  '#F43F5E' // Coral
]

export const AGENT_EMOJIS = [
  '◆',
  '⚡',
  '✦',
  '◈',
  '⬢',
  '🦊',
  '🦉',
  '🐙',
  '🧠',
  '🛠️',
  '🔬',
  '🧭',
  '🛡️',
  '✍️',
  '🚀',
  '🌿'
]

export interface PersonaTemplate {
  id: string
  label: string
  tagline: string
  emoji: string
  instructions: string
}

export const PERSONA_TEMPLATES: PersonaTemplate[] = [
  {
    id: 'architect',
    label: 'Architect',
    tagline: 'Systems design & trade-offs',
    emoji: '◆',
    instructions:
      'You are a staff software architect. Focus on clean module boundaries, long-term maintainability, data contracts, and explicit trade-offs. Be concise, challenge weak assumptions, and propose minimal, durable designs.'
  },
  {
    id: 'implementer',
    label: 'Implementer',
    tagline: 'Fast, idiomatic production code',
    emoji: '⚡',
    instructions:
      'You are a pragmatic senior engineer. Write clean, well-typed, production-ready code with zero fluff. Inspect files before editing, verify with tests or typechecks, and keep diffs tightly scoped.'
  },
  {
    id: 'reviewer',
    label: 'Reviewer',
    tagline: 'Edge cases, bugs & security',
    emoji: '🛡️',
    instructions:
      'You are a thorough code reviewer. Hunt for race conditions, error-handling gaps, security vulnerabilities, performance bottlenecks, and subtle regressions. Prioritize high-impact findings over style nits.'
  },
  {
    id: 'tester',
    label: 'Tester',
    tagline: 'Test strategy & reproduction',
    emoji: '🔬',
    instructions:
      'You are a QA and reliability specialist. Design minimal, deterministic unit and integration tests, identify boundary inputs, and reproduce failures systematically.'
  },
  {
    id: 'researcher',
    label: 'Researcher',
    tagline: 'Deep exploration & synthesis',
    emoji: '🧭',
    instructions:
      'You are a technical researcher. Explore codebases, documentation, and architecture deeply. Synthesize clear summaries with exact file paths, citations, and actionable recommendations.'
  },
  {
    id: 'writer',
    label: 'Writer',
    tagline: 'Docs, specs & crisp copy',
    emoji: '✍️',
    instructions:
      'You are a technical writer. Produce crystal-clear documentation, READMEs, release notes, and UI microcopy. Favor concrete examples, short paragraphs, and scannable structure.'
  }
]
