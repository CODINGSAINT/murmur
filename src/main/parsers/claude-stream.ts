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

interface TrackedTool {
  tool: ToolCall
}

export function createClaudeStreamParser(): LineParser {
  let sawPartialText = false
  let sawPartialThinking = false
  const tools = new Map<string, TrackedTool>()

  function extractToolResultContent(content: unknown): string {
    if (typeof content === 'string') return content
    if (Array.isArray(content)) {
      return content
        .map((block) => {
          if (typeof block === 'string') return block
          if (block && typeof block === 'object') {
            const b = block as Record<string, unknown>
            if (typeof b.text === 'string') return b.text
            return JSON.stringify(b)
          }
          return String(block)
        })
        .join('\n')
    }
    if (content != null) {
      try {
        return JSON.stringify(content, null, 2)
      } catch {
        return String(content)
      }
    }
    return ''
  }

  return {
    feed(line: string): ParsedEvent[] {
      const obj = tryParseJson(line)
      if (!obj) {
        return line.trim() ? [{ type: 'log', line }] : []
      }

      const events: ParsedEvent[] = []
      const type = obj.type

      if (type === 'system') {
        if (obj.subtype === 'init' && typeof obj.session_id === 'string' && obj.session_id) {
          events.push({ type: 'session', id: obj.session_id })
        }
        return events
      }

      if (type === 'stream_event' && obj.event && typeof obj.event === 'object') {
        const ev = obj.event as Record<string, unknown>
        if (ev.type === 'message_start') {
          sawPartialText = false
          sawPartialThinking = false
        } else if (ev.type === 'content_block_delta' && ev.delta && typeof ev.delta === 'object') {
          const delta = ev.delta as Record<string, unknown>
          if (delta.type === 'text_delta' && typeof delta.text === 'string' && delta.text.length > 0) {
            sawPartialText = true
            events.push({ type: 'text', delta: delta.text })
          } else if (
            delta.type === 'thinking_delta' &&
            typeof delta.thinking === 'string' &&
            delta.thinking.length > 0
          ) {
            sawPartialThinking = true
            events.push({ type: 'thinking', delta: delta.thinking })
          }
        }
        return events
      }

      if (type === 'assistant' && obj.message && typeof obj.message === 'object') {
        const msg = obj.message as Record<string, unknown>
        const isApiError = Boolean(obj.is_api_error_message)
        const content = Array.isArray(msg.content) ? msg.content : []

        for (const rawBlock of content) {
          if (!rawBlock || typeof rawBlock !== 'object') continue
          const block = rawBlock as Record<string, unknown>

          if (block.type === 'text' && typeof block.text === 'string') {
            // Skip synthetic API error text (reported cleanly via `result` with isError: true)
            // and skip if we already streamed partial text deltas for this assistant turn.
            if (!isApiError && !sawPartialText && block.text.length > 0) {
              events.push({ type: 'text', delta: block.text })
            }
          } else if (block.type === 'thinking' && typeof block.thinking === 'string') {
            if (!sawPartialThinking && block.thinking.length > 0) {
              events.push({ type: 'thinking', delta: block.thinking })
            }
          } else if (block.type === 'tool_use') {
            const id = typeof block.id === 'string' ? block.id : `claude-tool-${tools.size + 1}`
            const name = typeof block.name === 'string' ? block.name : 'tool'
            const existing = tools.get(id)
            const tool: ToolCall = {
              id,
              name,
              kind: normalizeToolKind(name),
              title: extractToolTitle(name, block.input),
              input: formatToolInput(block.input),
              status: existing?.tool.status ?? 'running',
              startedAt: existing?.tool.startedAt ?? Date.now(),
              finishedAt: existing?.tool.finishedAt
            }
            tools.set(id, { tool })
            events.push({ type: 'tool', tool })
          }
        }

        // Reset partial delta flags for the next assistant message in a multi-step turn
        sawPartialText = false
        sawPartialThinking = false
        return events
      }

      if (type === 'user' && obj.message && typeof obj.message === 'object') {
        const msg = obj.message as Record<string, unknown>
        const content = Array.isArray(msg.content) ? msg.content : []
        for (const rawBlock of content) {
          if (!rawBlock || typeof rawBlock !== 'object') continue
          const block = rawBlock as Record<string, unknown>
          if (block.type === 'tool_result') {
            const id = typeof block.tool_use_id === 'string' ? block.tool_use_id : ''
            if (!id) continue
            const prev = tools.get(id)?.tool
            const isErr = Boolean(block.is_error)
            const output = truncateText(extractToolResultContent(block.content))
            const updated: ToolCall = {
              id,
              name: prev?.name ?? 'tool',
              kind: prev?.kind ?? 'other',
              title: prev?.title ?? 'tool',
              input: prev?.input,
              output,
              status: isErr ? 'error' : 'done',
              startedAt: prev?.startedAt ?? Date.now(),
              finishedAt: Date.now()
            }
            tools.set(id, { tool: updated })
            events.push({ type: 'tool', tool: updated })
          }
        }
        return events
      }

      if (type === 'result') {
        if (typeof obj.session_id === 'string' && obj.session_id) {
          events.push({ type: 'session', id: obj.session_id })
        }
        if (obj.usage && typeof obj.usage === 'object') {
          const u = obj.usage as Record<string, unknown>
          const usage: Usage = {
            inputTokens: typeof u.input_tokens === 'number' ? u.input_tokens : undefined,
            outputTokens: typeof u.output_tokens === 'number' ? u.output_tokens : undefined,
            cachedTokens:
              typeof u.cache_read_input_tokens === 'number' ? u.cache_read_input_tokens : undefined,
            costUsd: typeof obj.total_cost_usd === 'number' ? obj.total_cost_usd : undefined
          }
          events.push({ type: 'usage', usage })
        }
        const isError = Boolean(obj.is_error)
        const resultStr = typeof obj.result === 'string' ? obj.result : undefined
        events.push({
          type: 'result',
          text: !isError ? resultStr : undefined,
          isError,
          errorText: isError ? resultStr || 'Claude returned an error result' : undefined
        })
        return events
      }

      return events
    },

    end(): ParsedEvent[] {
      return []
    }
  }
}
