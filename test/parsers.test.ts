import fs from 'fs'
import path from 'path'
import { describe, expect, it } from 'vitest'
import {
  createAgyStreamParser,
  createClaudeStreamParser,
  createCodexJsonParser,
  createOpencodeJsonParser,
  createTextParser,
  normalizeToolKind,
  type LineParser,
  type ParsedEvent
} from '../src/main/parsers'

const FIXTURES = path.resolve(__dirname, 'fixtures')

function readFixtureText(filename: string): string {
  const buf = fs.readFileSync(path.join(FIXTURES, filename))
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) {
    return buf.subarray(2).toString('utf16le')
  }
  return buf.toString('utf8').replace(/^\uFEFF/, '')
}

function runParserOnFile(parser: LineParser, filename: string): ParsedEvent[] {
  const raw = readFixtureText(filename)
  const events: ParsedEvent[] = []
  for (const line of raw.split(/\r?\n/)) {
    events.push(...parser.feed(line))
  }
  events.push(...parser.end())
  return events
}

describe('claude-stream parser', () => {
  it('parses real claude.jsonl fixture (auth-expired run)', () => {
    const events = runParserOnFile(createClaudeStreamParser(), 'claude.jsonl')

    const sessions = events.filter((e) => e.type === 'session')
    expect(sessions.length).toBeGreaterThanOrEqual(1)
    expect(sessions[0]).toEqual({
      type: 'session',
      id: 'b5a8c000-cf7e-4f8f-bbf3-c51478a7dd13'
    })

    // Synthetic API error message should not duplicate into normal assistant text
    const texts = events.filter((e) => e.type === 'text')
    expect(texts).toHaveLength(0)

    const results = events.filter((e) => e.type === 'result')
    expect(results).toHaveLength(1)
    expect(results[0]).toMatchObject({
      type: 'result',
      isError: true,
      errorText: expect.stringContaining('Failed to authenticate')
    })

    const usages = events.filter((e) => e.type === 'usage')
    expect(usages).toHaveLength(1)
  })

  it('streams partial deltas without double-emitting final assistant text, and upserts tools', () => {
    const parser = createClaudeStreamParser()
    const lines = [
      JSON.stringify({ type: 'system', subtype: 'init', session_id: 'sess-1' }),
      JSON.stringify({
        type: 'stream_event',
        event: { type: 'message_start' }
      }),
      JSON.stringify({
        type: 'stream_event',
        event: {
          type: 'content_block_delta',
          delta: { type: 'thinking_delta', thinking: 'Let me check...' }
        }
      }),
      JSON.stringify({
        type: 'stream_event',
        event: {
          type: 'content_block_delta',
          delta: { type: 'text_delta', text: 'Hello ' }
        }
      }),
      JSON.stringify({
        type: 'stream_event',
        event: {
          type: 'content_block_delta',
          delta: { type: 'text_delta', text: 'world!' }
        }
      }),
      JSON.stringify({
        type: 'assistant',
        message: {
          content: [
            { type: 'text', text: 'Hello world!' },
            { type: 'tool_use', id: 'tu_1', name: 'Bash', input: { command: 'ls -la' } }
          ]
        }
      }),
      JSON.stringify({
        type: 'user',
        message: {
          content: [{ type: 'tool_result', tool_use_id: 'tu_1', content: 'README.md', is_error: false }]
        }
      }),
      'non-json stderr noise line'
    ]

    const events = lines.flatMap((l) => parser.feed(l))
    const text = events
      .filter((e) => e.type === 'text')
      .map((e) => (e.type === 'text' ? e.delta : ''))
      .join('')
    expect(text).toBe('Hello world!')

    const thinking = events
      .filter((e) => e.type === 'thinking')
      .map((e) => (e.type === 'thinking' ? e.delta : ''))
      .join('')
    expect(thinking).toBe('Let me check...')

    const toolEvents = events.filter((e) => e.type === 'tool')
    expect(toolEvents).toHaveLength(2)
    expect(toolEvents[0]).toMatchObject({
      type: 'tool',
      tool: { id: 'tu_1', kind: 'shell', title: 'ls -la', status: 'running' }
    })
    expect(toolEvents[1]).toMatchObject({
      type: 'tool',
      tool: { id: 'tu_1', kind: 'shell', output: 'README.md', status: 'done' }
    })

    const logs = events.filter((e) => e.type === 'log')
    expect(logs).toEqual([{ type: 'log', line: 'non-json stderr noise line' }])
  })
})

describe('codex-json parser', () => {
  it('parses real codex.jsonl fixture with non-JSON noise, tools, text, session, and usage', () => {
    const events = runParserOnFile(createCodexJsonParser(), 'codex.jsonl')

    const sessions = events.filter((e) => e.type === 'session')
    expect(sessions).toEqual([{ type: 'session', id: '01a22680-1936-7812-8294-34b23292e989' }])

    const logs = events.filter((e) => e.type === 'log')
    expect(logs.length).toBeGreaterThan(5)

    const text = events
      .filter((e) => e.type === 'text')
      .map((e) => (e.type === 'text' ? e.delta : ''))
      .join('')
    expect(text).toContain('list the files')
    expect(text).toContain('OK')

    const tools = events.filter((e) => e.type === 'tool')
    expect(tools).toHaveLength(2)
    expect(tools[0]).toMatchObject({
      type: 'tool',
      tool: { id: 'item_1', kind: 'shell', title: 'Get-ChildItem -File', status: 'running' }
    })
    expect(tools[1]).toMatchObject({
      type: 'tool',
      tool: { id: 'item_1', kind: 'shell', status: 'done' }
    })

    const usages = events.filter((e) => e.type === 'usage')
    expect(usages).toEqual([
      {
        type: 'usage',
        usage: { inputTokens: 40696, outputTokens: 54, cachedTokens: 16640 }
      }
    ])
  })
})

describe('agy-stream parser', () => {
  it('parses real agy.jsonl fixture with warning noise, tool retries, text deltas, session, usage', () => {
    const events = runParserOnFile(createAgyStreamParser(), 'agy.jsonl')

    const sessions = events.filter((e) => e.type === 'session')
    expect(sessions[0]).toEqual({
      type: 'session',
      id: '1626d2b1-1251-4fd6-9d68-6a73cd1a4807'
    })

    const logs = events.filter((e) => e.type === 'log')
    expect(logs.length).toBeGreaterThan(0)

    const text = events
      .filter((e) => e.type === 'text')
      .map((e) => (e.type === 'text' ? e.delta : ''))
      .join('')
    expect(text).toBe('OK\n')

    const tools = events.filter((e) => e.type === 'tool')
    // 3 tools × (ACTIVE + DONE) = 6 tool events
    expect(tools).toHaveLength(6)
    // First tool exited with non-zero code -> status 'error'
    expect(tools[1]).toMatchObject({
      type: 'tool',
      tool: { id: 'agy-tool-2', kind: 'shell', title: 'Get-ChildItem', status: 'error' }
    })
    // Third tool exited with code 0 -> status 'done'
    expect(tools[5]).toMatchObject({
      type: 'tool',
      tool: { id: 'agy-tool-6', kind: 'shell', title: 'Get-ChildItem', status: 'done' }
    })

    const usages = events.filter((e) => e.type === 'usage')
    expect(usages).toEqual([
      {
        type: 'usage',
        usage: { inputTokens: 20182, outputTokens: 910, cachedTokens: 33026 }
      }
    ])

    const results = events.filter((e) => e.type === 'result')
    expect(results).toEqual([{ type: 'result', text: 'OK\n', isError: false, errorText: undefined }])
  })
})

describe('opencode-json and text parsers', () => {
  it('parses opencode JSON events and falls back to logs on noise', () => {
    const parser = createOpencodeJsonParser()
    const events = [
      ...parser.feed('starting opencode...'),
      ...parser.feed(JSON.stringify({ type: 'text', sessionID: 'oc_1', part: { text: 'Hi!' } })),
      ...parser.feed(
        JSON.stringify({
          type: 'tool_use',
          sessionID: 'oc_1',
          part: {
            callID: 'c1',
            tool: 'read_file',
            state: { status: 'completed', input: { path: 'src/index.ts' }, output: 'code' }
          }
        })
      ),
      ...parser.feed(
        JSON.stringify({
          type: 'step_finish',
          part: { tokens: { input: 100, output: 20, cache: { read: 50 } }, cost: 0.002 }
        })
      )
    ]

    expect(events.some((e) => e.type === 'log')).toBe(true)
    expect(events.some((e) => e.type === 'session' && e.id === 'oc_1')).toBe(true)
    expect(events.some((e) => e.type === 'text' && e.delta === 'Hi!')).toBe(true)
    expect(
      events.some((e) => e.type === 'tool' && e.tool.kind === 'read' && e.tool.status === 'done')
    ).toBe(true)
    expect(events.some((e) => e.type === 'usage' && e.usage.costUsd === 0.002)).toBe(true)
  })

  it('parses plain text lines and normalizes tool kinds', () => {
    const parser = createTextParser()
    expect(parser.feed('hello')).toEqual([{ type: 'text', delta: 'hello\n' }])
    expect(normalizeToolKind('Bash')).toBe('shell')
    expect(normalizeToolKind('view_file')).toBe('read')
    expect(normalizeToolKind('replace_file_content')).toBe('edit')
    expect(normalizeToolKind('write_to_file')).toBe('write')
    expect(normalizeToolKind('grep_search')).toBe('search')
    expect(normalizeToolKind('WebFetch')).toBe('web')
    expect(normalizeToolKind('Task')).toBe('task')
  })
})
