import type { ParserKind } from '../../shared/types'
import { createAgyStreamParser } from './agy-stream'
import { createClaudeStreamParser } from './claude-stream'
import { createCodexJsonParser } from './codex-json'
import { createOpencodeJsonParser } from './opencode-json'
import { createTextParser } from './text'
import type { LineParser } from './types'

export * from './types'
export {
  createAgyStreamParser,
  createClaudeStreamParser,
  createCodexJsonParser,
  createOpencodeJsonParser,
  createTextParser
}

export function createParser(kind: ParserKind): LineParser {
  switch (kind) {
    case 'claude-stream':
      return createClaudeStreamParser()
    case 'codex-json':
      return createCodexJsonParser()
    case 'agy-stream':
      return createAgyStreamParser()
    case 'opencode-json':
      return createOpencodeJsonParser()
    case 'text':
    default:
      return createTextParser()
  }
}
