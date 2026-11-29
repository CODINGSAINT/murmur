import type { ToolCall, Usage } from '../../shared/types'
import {
  extractToolTitle,
  formatToolInput,
  normalizeToolKind,
  truncateText,
  tryParseJson,
  type LineParser,
  type ParsedEvent
} from './types'

export function createOpencodeJsonParser(): LineParser {
  const toolStartedAt = new Map<string, number>()

  return {
    feed(line: string): ParsedEvent[] {
      const obj = tryParseJson(line)
      if (!obj) {
        return line.trim() ? [{ type: 'log', line }] : []
      }

      const events: ParsedEvent[] = []
      const sessionId =
        (typeof obj.sessionID === 'string' && obj.sessionID) ||
        (typeof obj.session_id === 'string' && obj.session_id) ||
        undefined
      if (sessionId) {
        events.push({ type: 'session', id: sessionId })
      }

      const type = obj.type
      const part =
        obj.part && typeof obj.part === 'object' ? (obj.part as Record<string, unknown>) : undefined

      if (type === 'text') {
        const text =
          (part && typeof part.text === 'string' && part.text) ||
          (typeof obj.text === 'string' && obj.text) ||
          ''
        if (text) events.push({ type: 'text', delta: text })
        return events
      }

      if (type === 'reasoning' || type === 'thinking') {
        const text =
          (part && typeof part.text === 'string' && part.text) ||
          (typeof obj.text === 'string' && obj.text) ||
          ''
        if (text) events.push({ type: 'thinking', delta: text })
        return events
      }

      if (type === 'tool_use') {
        const p = part ?? obj
        const id =
          (typeof p.callID === 'string' && p.callID) ||
          (typeof p.id === 'string' && p.id) ||
          `opencode-tool-${toolStartedAt.size + 1}`
        const name =
          (typeof p.tool === 'string' && p.tool) ||
          (typeof p.name === 'string' && p.name) ||
          'tool'
        const state =
          p.state && typeof p.state === 'object' ? (p.state as Record<string, unknown>) : {}
        const rawStatus = typeof state.status === 'string' ? state.status : 'running'
        const status: ToolCall['status'] =
          rawStatus === 'completed' || rawStatus === 'done'
            ? 'done'
            : rawStatus === 'error' || rawStatus === 'failed'
              ? 'error'
              : 'running'

        const started = toolStartedAt.get(id) ?? Date.now()
        if (!toolStartedAt.has(id)) toolStartedAt.set(id, started)

        const input = state.input ?? p.input
        const output =
          typeof state.output === 'string'
            ? truncateText(state.output)
            : typeof state.error === 'string'
              ? truncateText(state.error)
              : formatToolInput(state.output)

        events.push({
          type: 'tool',
          tool: {
            id,
            name,
            kind: normalizeToolKind(name),
            title:
              (typeof state.title === 'string' && state.title) || extractToolTitle(name, input),
            input: formatToolInput(input),
            output,
            status,
            startedAt: started,
            finishedAt: status !== 'running' ? Date.now() : undefined
          }
        })
        return events
      }

      if (type === 'step_finish') {
        const p = part ?? obj
        const tokens =
          p.tokens && typeof p.tokens === 'object' ? (p.tokens as Record<string, unknown>) : null
        const cache =
          tokens?.cache && typeof tokens.cache === 'object'
            ? (tokens.cache as Record<string, unknown>)
            : null
        if (tokens || typeof p.cost === 'number') {
          const usage: Usage = {
            inputTokens: typeof tokens?.input === 'number' ? tokens.input : undefined,
            outputTokens: typeof tokens?.output === 'number' ? tokens.output : undefined,
            cachedTokens: typeof cache?.read === 'number' ? cache.read : undefined,
            costUsd: typeof p.cost === 'number' ? p.cost : undefined
          }
          events.push({ type: 'usage', usage })
        }
        return events
      }

      if (type === 'error') {
        const err = obj.error
        const msg =
          typeof err === 'string'
            ? err
            : err && typeof err === 'object' && typeof (err as Record<string, unknown>).message === 'string'
              ? String((err as Record<string, unknown>).message)
              : typeof obj.message === 'string'
                ? obj.message
                : 'OpenCode returned an error'
        events.push({ type: 'result', isError: true, errorText: msg })
        return events
      }

      return events
    },

    end(): ParsedEvent[] {
      return []
    }
  }
}
