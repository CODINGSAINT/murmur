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

/**
 * Plain-text line parser. Also gracefully decodes Gemini CLI `stream-json` events
 * if a line is JSON with known Gemini event types (`init`, `message`, `tool_use`, `tool_result`, `result`),
 * falling back to plain text for every other line.
 */
export function createTextParser(): LineParser {
  const toolStartedAt = new Map<string, number>()

  return {
    feed(line: string): ParsedEvent[] {
      const obj = tryParseJson(line)
      if (obj && typeof obj.type === 'string') {
        const t = obj.type
        if (t === 'init' && typeof obj.session_id === 'string') {
          return [{ type: 'session', id: obj.session_id }]
        }
        if (t === 'message' && obj.role === 'assistant' && typeof obj.content === 'string') {
          return obj.content ? [{ type: 'text', delta: obj.content }] : []
        }
        if (t === 'tool_use' && typeof obj.tool_name === 'string') {
          const id =
            (typeof obj.tool_id === 'string' && obj.tool_id) ||
            `tool-${toolStartedAt.size + 1}`
          const started = toolStartedAt.get(id) ?? Date.now()
          toolStartedAt.set(id, started)
          const tool: ToolCall = {
            id,
            name: obj.tool_name,
            kind: normalizeToolKind(obj.tool_name),
            title: extractToolTitle(obj.tool_name, obj.parameters),
            input: formatToolInput(obj.parameters),
            status: 'running',
            startedAt: started
          }
          return [{ type: 'tool', tool }]
        }
        if (t === 'tool_result' && typeof obj.tool_id === 'string') {
          const id = obj.tool_id
          const isErr = obj.status === 'error'
          const tool: ToolCall = {
            id,
            name: typeof obj.tool_name === 'string' ? obj.tool_name : 'tool',
            kind: normalizeToolKind(typeof obj.tool_name === 'string' ? obj.tool_name : 'tool'),
            title: typeof obj.tool_name === 'string' ? obj.tool_name : 'tool',
            output: truncateText(typeof obj.output === 'string' ? obj.output : formatToolInput(obj.output)),
            status: isErr ? 'error' : 'done',
            startedAt: toolStartedAt.get(id) ?? Date.now(),
            finishedAt: Date.now()
          }
          return [{ type: 'tool', tool }]
        }
        if (t === 'result') {
          const events: ParsedEvent[] = []
          if (obj.stats && typeof obj.stats === 'object') {
            const s = obj.stats as Record<string, unknown>
            const usage: Usage = {
              inputTokens: typeof s.input_tokens === 'number' ? s.input_tokens : undefined,
              outputTokens: typeof s.output_tokens === 'number' ? s.output_tokens : undefined
            }
            events.push({ type: 'usage', usage })
          }
          const isErr = obj.status === 'error'
          events.push({
            type: 'result',
            isError: isErr,
            errorText: isErr && typeof obj.error === 'string' ? obj.error : undefined
          })
          return events
        }
      }

      return [{ type: 'text', delta: line + '\n' }]
    },

    end(): ParsedEvent[] {
      return []
    }
  }
}
