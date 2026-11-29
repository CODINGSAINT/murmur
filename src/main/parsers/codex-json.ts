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

export function createCodexJsonParser(): LineParser {
  const emittedTextByItem = new Map<string, string>()
  const emittedThinkingByItem = new Map<string, string>()
  const toolStartedAt = new Map<string, number>()

  function diffDelta(store: Map<string, string>, id: string, full: string): string {
    const prev = store.get(id) ?? ''
    store.set(id, full)
    if (full.startsWith(prev)) {
      return full.slice(prev.length)
    }
    return full
  }

  return {
    feed(line: string): ParsedEvent[] {
      const obj = tryParseJson(line)
      if (!obj) {
        return line.trim() ? [{ type: 'log', line }] : []
      }

      const events: ParsedEvent[] = []
      const type = obj.type

      if (type === 'thread.started' && typeof obj.thread_id === 'string' && obj.thread_id) {
        events.push({ type: 'session', id: obj.thread_id })
        return events
      }

      if (type === 'turn.started') {
        return events
      }

      if (
        (type === 'item.started' || type === 'item.updated' || type === 'item.completed') &&
        obj.item &&
        typeof obj.item === 'object'
      ) {
        const item = obj.item as Record<string, unknown>
        const itemId = typeof item.id === 'string' ? item.id : `codex-item-${toolStartedAt.size + 1}`
        const itemType = typeof item.type === 'string' ? item.type : ''

        if (itemType === 'agent_message') {
          const text = typeof item.text === 'string' ? item.text : ''
          const delta = diffDelta(emittedTextByItem, itemId, text)
          if (delta) {
            events.push({ type: 'text', delta })
          }
          return events
        }

        if (itemType === 'reasoning') {
          const text = typeof item.text === 'string' ? item.text : ''
          const delta = diffDelta(emittedThinkingByItem, itemId, text)
          if (delta) {
            events.push({ type: 'thinking', delta })
          }
          return events
        }

        const isCompleted = type === 'item.completed' || item.status === 'completed'
        const isFailed = item.status === 'failed' || item.status === 'error'
        const started = toolStartedAt.get(itemId) ?? Date.now()
        if (!toolStartedAt.has(itemId)) toolStartedAt.set(itemId, started)

        if (itemType === 'command_execution') {
          const command = typeof item.command === 'string' ? item.command : ''
          const exitCode = typeof item.exit_code === 'number' ? item.exit_code : null
          const failed = isFailed || (isCompleted && exitCode !== null && exitCode !== 0)
          const status: ToolCall['status'] = failed ? 'error' : isCompleted ? 'done' : 'running'
          const output =
            typeof item.aggregated_output === 'string'
              ? truncateText(item.aggregated_output)
              : undefined

          events.push({
            type: 'tool',
            tool: {
              id: itemId,
              name: 'command_execution',
              kind: 'shell',
              title: extractToolTitle('command_execution', command),
              input: truncateText(command),
              output,
              status,
              startedAt: started,
              finishedAt: isCompleted || failed ? Date.now() : undefined
            }
          })
          return events
        }

        if (itemType === 'file_change') {
          const changes = Array.isArray(item.changes)
            ? (item.changes as Array<Record<string, unknown>>)
            : []
          const firstPath =
            changes[0] && typeof changes[0].path === 'string' ? changes[0].path : undefined
          const title = firstPath
            ? changes.length > 1
              ? `${extractToolTitle('file_change', { path: firstPath })} (+${changes.length - 1})`
              : extractToolTitle('file_change', { path: firstPath })
            : 'file_change'

          events.push({
            type: 'tool',
            tool: {
              id: itemId,
              name: 'file_change',
              kind: 'edit',
              title,
              input: formatToolInput(changes),
              status: isFailed ? 'error' : isCompleted ? 'done' : 'running',
              startedAt: started,
              finishedAt: isCompleted || isFailed ? Date.now() : undefined
            }
          })
          return events
        }

        if (itemType === 'mcp_tool_call' || itemType === 'web_search' || itemType === 'todo_list') {
          const rawName =
            itemType === 'mcp_tool_call' && typeof item.tool === 'string'
              ? item.tool
              : itemType
          const rawInput = item.arguments ?? item.query ?? item.items
          const rawOutput = item.result ?? item.output ?? item.error
          events.push({
            type: 'tool',
            tool: {
              id: itemId,
              name: rawName,
              kind: normalizeToolKind(rawName),
              title: extractToolTitle(rawName, rawInput ?? item),
              input: formatToolInput(rawInput),
              output: formatToolInput(rawOutput),
              status: isFailed ? 'error' : isCompleted ? 'done' : 'running',
              startedAt: started,
              finishedAt: isCompleted || isFailed ? Date.now() : undefined
            }
          })
          return events
        }

        return events
      }

      if (type === 'turn.completed') {
        if (obj.usage && typeof obj.usage === 'object') {
          const u = obj.usage as Record<string, unknown>
          const usage: Usage = {
            inputTokens: typeof u.input_tokens === 'number' ? u.input_tokens : undefined,
            outputTokens: typeof u.output_tokens === 'number' ? u.output_tokens : undefined,
            cachedTokens:
              typeof u.cached_input_tokens === 'number' ? u.cached_input_tokens : undefined
          }
          events.push({ type: 'usage', usage })
        }
        events.push({ type: 'result', isError: false })
        return events
      }

      if (type === 'turn.failed' || type === 'error') {
        const errObj = obj.error as Record<string, unknown> | string | undefined
        const msg =
          typeof errObj === 'string'
            ? errObj
            : errObj && typeof errObj.message === 'string'
              ? errObj.message
              : typeof obj.message === 'string'
                ? obj.message
                : 'Codex turn failed'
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
