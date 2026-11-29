import type { Message, RuntimeDefinition } from '../../shared/types'

export type MessageError = NonNullable<Message['error']>

const AUTH_PATTERN =
  /authenticat|oauth|log ?in|sign ?in|unauthorized|401\b|invalid.?api.?key|session expired|not logged in/i
const RATE_LIMIT_PATTERN =
  /rate.?limit|usage.?limit|quota|429\b|hit your limit|too many requests|credit balance|out of tokens|limit reached/i
const NOT_FOUND_PATTERN =
  /ENOENT|not recognized as an internal|command not found|executable.*not found/i
const SESSION_NOT_FOUND_PATTERN =
  /session.*not found|conversation.*not found|thread.*not found|unknown.*session|invalid.*session|no such session|cannot resume|failed to resume/i

export function isSessionResumeError(output: string): boolean {
  return SESSION_NOT_FOUND_PATTERN.test(output)
}

function firstMeaningfulLine(text: string): string {
  const line = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => l.length > 0 && !l.startsWith('at '))
  if (!line) return ''
  return line.length > 220 ? line.slice(0, 219) + '…' : line
}

export function classifyError(opts: {
  output: string
  exitCode?: number | null
  runtime?: RuntimeDefinition
  timedOut?: boolean
  timeoutMinutes?: number
  spawnError?: NodeJS.ErrnoException
}): MessageError {
  const { output, exitCode, runtime, timedOut, timeoutMinutes, spawnError } = opts
  const combined = [spawnError?.message, output].filter(Boolean).join('\n')

  if (timedOut) {
    return {
      kind: 'timeout',
      message: `Timed out after ${timeoutMinutes ?? 30} minutes.`,
      hint: 'You can hand off this run to another agent or increase the timeout in Settings.'
    }
  }

  if (spawnError?.code === 'ENOENT' || NOT_FOUND_PATTERN.test(combined)) {
    return {
      kind: 'not-found',
      message: runtime
        ? `${runtime.name} CLI was not found on this machine.`
        : 'CLI executable was not found.',
      hint: runtime?.installHint
        ? `Install with: ${runtime.installHint}`
        : 'Check that the CLI is installed and on your PATH, then rescan runtimes.'
    }
  }

  if (AUTH_PATTERN.test(combined)) {
    return {
      kind: 'auth',
      message: firstMeaningfulLine(output) || 'Authentication required or session expired.',
      hint:
        runtime?.loginHint ||
        (runtime ? `Run \`${runtime.executables[0]}\` in a terminal to sign in.` : undefined)
    }
  }

  if (RATE_LIMIT_PATTERN.test(combined)) {
    return {
      kind: 'rate-limit',
      message: firstMeaningfulLine(output) || 'Rate or usage limit reached.',
      hint: 'Hand off this turn to another agent in your crew to keep moving.'
    }
  }

  if (exitCode != null && exitCode !== 0) {
    const snippet = firstMeaningfulLine(output)
    return {
      kind: 'crash',
      message: snippet ? `${snippet} (exit ${exitCode})` : `CLI exited with code ${exitCode}.`,
      hint: 'Check the Activity log for details, or hand off to another agent.'
    }
  }

  return {
    kind: 'other',
    message: firstMeaningfulLine(combined) || 'An unexpected error occurred.',
    hint: 'Check the Activity log for details.'
  }
}
