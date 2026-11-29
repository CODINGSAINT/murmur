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

export function createAgyStreamParser(): LineParser {
  const toolStartedAt = new Map<string, number>()

  return {
    feed(line: string): ParsedEvent[] {
      const obj = tryParseJson(line)
      if (!obj) {
        return line.trim() ? [{ type: 'log', line }] : []
      }

      const events: ParsedEvent[] = []
      const evType = obj.event

      if (evType === 'init') {
        if (typeof obj.conversation_id === 'string' && obj.conversation_id) {
          events.push({ type: 'session', id: obj.conversation_id })
        }
        return events
      }

      if (evType === 'step_update' && obj.step_update && typeof obj.step_update === 'object') {
        const su = obj.step_update as Record<string, unknown>
        if (typeof su.conversation_id === 'string' && su.conversation_id) {
          events.push({ type: 'session', id: su.conversation_id })
        }

        const stepType = su.step_type
        if (stepType === 'agent_response') {
          if (typeof su.text_delta === 'string' && su.text_delta.length > 0) {
            events.push({ type: 'text', delta: su.text_delta })
          }
          if (typeof su.thinking_delta === 'string' && su.thinking_delta.length > 0) {
            events.push({ type: 'thinking', delta: su.thinking_delta })
          }
          return events
        }

        if (stepType === 'tool') {
          const stepIndex = typeof su.step_index === 'number' ? su.step_index : toolStartedAt.size
          const id = `agy-tool-${stepIndex}`
          const info =
            su.tool_info && typeof su.tool_info === 'object'
              ? (su.tool_info as Record<string, unknown>)
              : {}
          const name =
            (typeof su.tool_name === 'string' && su.tool_name) ||
            (typeof info.name === 'string' && info.name) ||
            'tool'
          const state = typeof su.state === 'string' ? su.state.toUpperCase() : 'ACTIVE'
          const errObj =
            info.error && typeof info.error === 'object' ? (info.error as Record<string, unknown>) : undefined
          const outputStr =
            typeof info.output === 'string'
              ? info.output
              : typeof errObj?.message === 'string'
                ? errObj.message
                : undefined
          const isFailed =
            state === 'ERROR' ||
            state === 'FAILED' ||
            (state === 'DONE' &&
              typeof outputStr === 'string' &&
              /Command exited with code (?!0\b)-?\d+/i.test(outputStr))

          const started = toolStartedAt.get(id) ?? Date.now()
          if (!toolStartedAt.has(id)) toolStartedAt.set(id, started)

          const status: ToolCall['status'] =
            state === 'ACTIVE' ? 'running' : isFailed ? 'error' : 'done'

          const tool: ToolCall = {
            id,
            name,
            kind: normalizeToolKind(name),
            title: extractToolTitle(name, info.parameters),
            input: formatToolInput(info.parameters),
            output: truncateText(outputStr),
            status,
            startedAt: started,
            finishedAt: state !== 'ACTIVE' ? Date.now() : undefined
          }
          events.push({ type: 'tool', tool })
          return events
        }

        return events
      }

      if (evType === 'result' && obj.result && typeof obj.result === 'object') {
        const res = obj.result as Record<string, unknown>
        if (typeof res.conversation_id === 'string' && res.conversation_id) {
          events.push({ type: 'session', id: res.conversation_id })
        }
        if (res.usage && typeof res.usage === 'object') {
          const u = res.usage as Record<string, unknown>
          const usage: Usage = {
            inputTokens: typeof u.input_tokens === 'number' ? u.input_tokens : undefined,
            outputTokens: typeof u.output_tokens === 'number' ? u.output_tokens : undefined,
            cachedTokens: typeof u.cache_read_tokens === 'number' ? u.cache_read_tokens : undefined
          }
          events.push({ type: 'usage', usage })
        }
        const status = typeof res.status === 'string' ? res.status.toUpperCase() : 'SUCCESS'
        const responseText = typeof res.response === 'string' ? res.response : undefined
        const denied = Array.isArray(res.denied_actions) ? res.denied_actions : []
        const isDeniedEmpty = denied.length > 0 && (!responseText || !responseText.trim())
        const isError = (status !== 'SUCCESS' && status !== 'OK') || isDeniedEmpty
        const errorText = isError
          ? isDeniedEmpty
            ? 'A tool call was blocked by headless permission mode. Edit this agent and set Permission Mode to "Full Auto (Skip Approvals)".'
            : (typeof res.error === 'string' && res.error) || responseText || `Antigravity failed (${status})`
          : undefined

        events.push({
          type: 'result',
          text: !isError ? responseText : undefined,
          isError,
          errorText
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
