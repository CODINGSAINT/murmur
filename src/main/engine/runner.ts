import fs from 'fs'
import path from 'path'
import { spawn } from 'cross-spawn'
import treeKill from 'tree-kill'
import type { RuntimeDefinition } from '../../shared/types'
import { createParser, type ParsedEvent } from '../parsers'

export interface BuildInvocationOptions {
  runtime: RuntimeDefinition
  executablePath: string
  prompt: string
  promptFilePath: string
  cwd: string
  model?: string
  permission?: string
  sessionId?: string
  extraDirs?: string[]
}

export interface CliInvocation {
  executable: string
  args: string[]
  stdin?: string
  displayCommand: string
}

function expandGroup(template: string[] | undefined, vars: Record<string, string | undefined>): string[] {
  if (!template || template.length === 0) return []
  const result: string[] = []
  for (const part of template) {
    let missing = false
    const replaced = part.replace(/\{([a-zA-Z0-9_]+)\}/g, (_, key: string) => {
      const val = vars[key]
      if (!val) {
        missing = true
        return ''
      }
      return val
    })
    if (missing) return []
    result.push(replaced)
  }
  return result
}

function redactForDisplay(exe: string, args: string[], prompt: string): string {
  const exeName = path.basename(exe)
  const redacted = args.map((arg) => {
    if (prompt.length > 120 && arg === prompt) {
      return `<prompt:${prompt.length} chars>`
    }
    if (arg.length > 160) {
      return arg.slice(0, 140) + `…<${arg.length} chars>`
    }
    return /\s/.test(arg) ? JSON.stringify(arg) : arg
  })
  return [exeName, ...redacted].join(' ')
}

export function buildInvocation(opts: BuildInvocationOptions): CliInvocation {
  const { runtime, executablePath, prompt, promptFilePath, cwd, model, permission, sessionId } = opts
  const extraDirs = (opts.extraDirs ?? []).filter((d) => d && d.trim().length > 0 && fs.existsSync(d))

  const vars: Record<string, string | undefined> = {
    prompt,
    promptFile: promptFilePath,
    model: model?.trim() || undefined,
    permission: permission?.trim() || undefined,
    cwd,
    sessionId: sessionId?.trim() || undefined
  }

  // Special case: Codex `exec resume` has a distinct subcommand syntax and does NOT accept `-s` or `--add-dir`
  if (runtime.id === 'codex' && vars.sessionId) {
    const args: string[] = ['exec', 'resume', '--json', '--skip-git-repo-check']
    if (vars.model) args.push('-m', vars.model)
    args.push(vars.sessionId, '-')
    return {
      executable: executablePath,
      args,
      stdin: prompt,
      displayCommand: redactForDisplay(executablePath, args, prompt)
    }
  }

  const args: string[] = [...runtime.args]

  // Model args
  args.push(...expandGroup(runtime.modelArgs, vars))

  // Permission args:
  // - If template contains `{permission}`, substitute it (skip when value is empty or 'default' for flag-only CLIs).
  // - If template is a boolean flag like `['--auto']` or `['--yolo']` (no `{permission}` placeholder),
  //   emit it only when permission matches the flag name (e.g. 'auto' for '--auto', 'yolo' for '--yolo').
  if (runtime.id === 'antigravity' && vars.permission === 'skip-permissions') {
    args.push('--dangerously-skip-permissions')
  } else if (runtime.permissionArgs && runtime.permissionArgs.length > 0) {
    const hasPlaceholder = runtime.permissionArgs.some((a) => a.includes('{permission}'))
    if (hasPlaceholder) {
      args.push(...expandGroup(runtime.permissionArgs, vars))
    } else if (vars.permission) {
      const flag = runtime.permissionArgs[0].replace(/^-+/, '').toLowerCase()
      if (vars.permission.toLowerCase() === flag) {
        args.push(...runtime.permissionArgs)
      }
    }
  }

  // Resume args
  if (vars.sessionId && runtime.resumeArgs) {
    args.push(...expandGroup(runtime.resumeArgs, vars))
  }

  // Extra dirs (e.g., shared memoryDir)
  const effectiveExtraDirs = [...extraDirs]

  // Prompt delivery
  let stdin: string | undefined
  let promptArgsToEmit: string[] = []

  if (runtime.promptMode === 'stdin') {
    stdin = prompt
    promptArgsToEmit = expandGroup(runtime.promptArgs, vars)
  } else if (runtime.promptMode === 'file') {
    fs.mkdirSync(path.dirname(promptFilePath), { recursive: true })
    fs.writeFileSync(promptFilePath, prompt, 'utf8')
    promptArgsToEmit = expandGroup(runtime.promptArgs, vars)
  } else if (runtime.promptMode === 'arg') {
    // Antigravity / long arg safeguard (> 20k chars): write to file and reference it with --add-dir
    if (prompt.length > 20_000) {
      fs.mkdirSync(path.dirname(promptFilePath), { recursive: true })
      fs.writeFileSync(promptFilePath, prompt, 'utf8')
      const promptDir = path.dirname(promptFilePath)
      if (!effectiveExtraDirs.includes(promptDir)) {
        effectiveExtraDirs.push(promptDir)
      }
      const fileInstruction = `Read and follow the instructions in ${promptFilePath}`
      promptArgsToEmit = expandGroup(runtime.promptArgs, { ...vars, prompt: fileInstruction })
    } else {
      promptArgsToEmit = expandGroup(runtime.promptArgs, vars)
    }
  }

  if (runtime.extraDirArgs && runtime.extraDirArgs.length > 0) {
    for (const dir of effectiveExtraDirs) {
      args.push(...expandGroup(runtime.extraDirArgs, { ...vars, dir }))
    }
  }

  args.push(...promptArgsToEmit)

  return {
    executable: executablePath,
    args,
    stdin,
    displayCommand: redactForDisplay(executablePath, args, prompt)
  }
}

export interface RunCliOptions {
  invocation: CliInvocation
  runtime: RuntimeDefinition
  cwd: string
  timeoutMs: number
  onParsedEvent: (event: ParsedEvent) => void
  onLog: (line: string, stream: 'stdout' | 'stderr' | 'system') => void
}

export interface RunCliResult {
  exitCode: number | null
  timedOut: boolean
  cancelled: boolean
  spawnError?: NodeJS.ErrnoException
  rawOutput: string
  durationMs: number
}

export interface ActiveRunHandle {
  promise: Promise<RunCliResult>
  cancel: () => void
}

function killTree(pid: number | undefined, child: ReturnType<typeof spawn>): void {
  if (pid) {
    treeKill(pid, 'SIGKILL', () => {
      try {
        child.kill('SIGKILL')
      } catch {
        // ignore
      }
    })
  } else {
    try {
      child.kill('SIGKILL')
    } catch {
      // ignore
    }
  }
}

export function startCliRun(opts: RunCliOptions): ActiveRunHandle {
  const { invocation, runtime, cwd, timeoutMs, onParsedEvent, onLog } = opts
  const parser = createParser(runtime.parser)
  const startedAt = Date.now()

  let cancelled = false
  let timedOut = false
  let childRef: ReturnType<typeof spawn> | undefined
  let settled = false

  const cancel = (): void => {
    if (cancelled || settled) return
    cancelled = true
    onLog('[murmur] Cancellation requested — terminating CLI process tree…', 'system')
    if (childRef) {
      killTree(childRef.pid, childRef)
    }
  }

  const promise = new Promise<RunCliResult>((resolve) => {
    let rawOutput = ''
    let stdoutBuf = ''
    let stderrBuf = ''
    let spawnError: NodeJS.ErrnoException | undefined

    const appendRaw = (line: string): void => {
      if (rawOutput.length < 120_000) {
        rawOutput += line + '\n'
      }
    }

    const handleStdoutLine = (line: string): void => {
      appendRaw(line)
      onLog(line, 'stdout')
      const events = parser.feed(line)
      for (const ev of events) {
        onParsedEvent(ev)
      }
    }

    const handleStderrLine = (line: string): void => {
      appendRaw(line)
      onLog(line, 'stderr')
    }

    const env: NodeJS.ProcessEnv = {
      ...process.env,
      PYTHONUTF8: '1',
      PYTHONIOENCODING: 'utf-8'
    }

    const safeCwd = fs.existsSync(cwd) ? cwd : process.cwd()
    onLog(`[murmur] $ ${invocation.displayCommand}`, 'system')
    onLog(`[murmur] cwd: ${safeCwd}`, 'system')

    let child: ReturnType<typeof spawn>
    try {
      child = spawn(invocation.executable, invocation.args, {
        cwd: safeCwd,
        env,
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true
      })
      childRef = child
    } catch (err) {
      settled = true
      resolve({
        exitCode: null,
        timedOut: false,
        cancelled: false,
        spawnError: err as NodeJS.ErrnoException,
        rawOutput,
        durationMs: Date.now() - startedAt
      })
      return
    }

    const timer = setTimeout(() => {
      if (settled) return
      timedOut = true
      onLog(`[murmur] Run timed out after ${Math.round(timeoutMs / 60000)}m — terminating…`, 'system')
      killTree(child.pid, child)
    }, timeoutMs)

    // Write stdin payload if needed, then close stdin so the CLI runs to completion
    if (child.stdin) {
      child.stdin.on('error', () => {
        // Ignore EPIPE if process exits before consuming stdin
      })
      if (invocation.stdin != null) {
        child.stdin.write(invocation.stdin, 'utf8')
      }
      child.stdin.end()
    }

    child.stdout?.on('data', (chunk: Buffer | string) => {
      stdoutBuf += chunk.toString('utf8')
      let nl = stdoutBuf.indexOf('\n')
      while (nl !== -1) {
        const line = stdoutBuf.slice(0, nl).replace(/\r$/, '')
        stdoutBuf = stdoutBuf.slice(nl + 1)
        handleStdoutLine(line)
        nl = stdoutBuf.indexOf('\n')
      }
    })

    child.stderr?.on('data', (chunk: Buffer | string) => {
      stderrBuf += chunk.toString('utf8')
      let nl = stderrBuf.indexOf('\n')
      while (nl !== -1) {
        const line = stderrBuf.slice(0, nl).replace(/\r$/, '')
        stderrBuf = stderrBuf.slice(nl + 1)
        handleStderrLine(line)
        nl = stderrBuf.indexOf('\n')
      }
    })

    child.on('error', (err) => {
      spawnError = err as NodeJS.ErrnoException
      onLog(`[murmur] spawn error: ${err.message}`, 'stderr')
    })

    child.on('close', (code) => {
      if (settled) return
      settled = true
      clearTimeout(timer)

      if (stdoutBuf.length > 0) {
        handleStdoutLine(stdoutBuf.replace(/\r$/, ''))
        stdoutBuf = ''
      }
      if (stderrBuf.length > 0) {
        handleStderrLine(stderrBuf.replace(/\r$/, ''))
        stderrBuf = ''
      }
      for (const ev of parser.end()) {
        onParsedEvent(ev)
      }

      onLog(`[murmur] exited with code ${code ?? 'null'} (${Date.now() - startedAt}ms)`, 'system')
      resolve({
        exitCode: code,
        timedOut,
        cancelled,
        spawnError,
        rawOutput,
        durationMs: Date.now() - startedAt
      })
    })
  })

  return { promise, cancel }
}
