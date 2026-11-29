import fs from 'fs'
import os from 'os'
import path from 'path'
import { spawn } from 'cross-spawn'
import treeKill from 'tree-kill'
import type { RuntimeDefinition, RuntimeInfo, RuntimeStatus } from '../../shared/types'

export function expandPathTemplate(template: string): string {
  let out = template.trim()
  if (out.startsWith('~/') || out.startsWith('~\\') || out === '~') {
    out = path.join(os.homedir(), out.slice(1))
  }
  // Windows %ENV%
  out = out.replace(/%([^%]+)%/g, (_, name: string) => {
    const val = process.env[name]
    if (val) return val
    if (name.toUpperCase() === 'LOCALAPPDATA') return path.join(os.homedir(), 'AppData', 'Local')
    if (name.toUpperCase() === 'APPDATA') return path.join(os.homedir(), 'AppData', 'Roaming')
    if (name.toUpperCase() === 'PROGRAMFILES') return 'C:\\Program Files'
    return ''
  })
  // POSIX $ENV or ${ENV}
  out = out.replace(/\$\{([^}]+)\}|\$([A-Za-z_][A-Za-z0-9_]*)/g, (_, a: string, b: string) => {
    return process.env[a || b] ?? ''
  })
  return path.normalize(out)
}

function isRegularFile(filePath: string): boolean {
  try {
    return fs.statSync(filePath).isFile()
  } catch {
    return false
  }
}

export function searchPathForExecutable(
  cliName: string,
  platform: NodeJS.Platform = process.platform
): string | null {
  const pathEnv = process.env.PATH || process.env.Path || ''
  if (!pathEnv) return null
  const isWin = platform === 'win32'
  const exts = isWin ? ['.exe', '.cmd', '.bat', ''] : ['']
  const hasExt = path.extname(cliName).length > 0

  for (const rawDir of pathEnv.split(path.delimiter)) {
    const dir = rawDir.trim().replace(/^"|"$/g, '')
    if (!dir) continue
    if (hasExt) {
      const candidate = path.join(dir, cliName)
      if (isRegularFile(candidate)) return candidate
    } else {
      for (const ext of exts) {
        const candidate = path.join(dir, cliName + ext)
        if (isRegularFile(candidate)) return candidate
      }
    }
  }
  return null
}

export function resolveExecutable(
  def: RuntimeDefinition,
  platform: NodeJS.Platform = process.platform
): string | null {
  // 1. Check explicit candidate paths first
  if (def.candidates) {
    for (const raw of def.candidates) {
      // Skip obvious cross-platform mismatches so we don't accidentally hit weird paths
      if (platform !== 'win32' && (raw.includes('%') || raw.endsWith('.exe') || raw.endsWith('.cmd'))) {
        continue
      }
      if (platform === 'win32' && raw.startsWith('/')) {
        continue
      }
      const expanded = expandPathTemplate(raw)
      if (expanded && isRegularFile(expanded)) {
        return expanded
      }
    }
  }

  // 2. Search PATH for each configured executable name
  for (const exe of def.executables) {
    if (path.isAbsolute(exe) && isRegularFile(exe)) {
      return exe
    }
    const found = searchPathForExecutable(exe, platform)
    if (found) return found
  }

  return null
}

export function probeVersion(executablePath: string, timeoutMs = 4000): Promise<string | undefined> {
  return new Promise((resolve) => {
    let settled = false
    let output = ''

    const finish = (version?: string): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(version)
    }

    let child: ReturnType<typeof spawn>
    try {
      child = spawn(executablePath, ['--version'], {
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true
      })
    } catch {
      finish(undefined)
      return
    }

    const timer = setTimeout(() => {
      if (child.pid) {
        treeKill(child.pid, 'SIGKILL', () => {})
      } else {
        try {
          child.kill('SIGKILL')
        } catch {
          // ignore
        }
      }
      finish(undefined)
    }, timeoutMs)

    const onData = (chunk: Buffer | string): void => {
      if (output.length < 4096) {
        output += chunk.toString()
      }
    }

    child.stdout?.on('data', onData)
    child.stderr?.on('data', onData)

    child.on('error', () => finish(undefined))
    child.on('close', () => {
      const firstLine = output
        .split(/\r?\n/)
        .map((l) => l.trim())
        .find((l) => l.length > 0 && !l.toLowerCase().startsWith('warning:'))
      finish(firstLine ? firstLine.slice(0, 80) : undefined)
    })
  })
}

export async function detectRuntime(def: RuntimeDefinition): Promise<RuntimeInfo> {
  const exePath = resolveExecutable(def)
  if (!exePath) {
    const status: RuntimeStatus = {
      id: def.id,
      detected: false
    }
    return { ...def, status }
  }

  const version = await probeVersion(exePath, 4000)
  const status: RuntimeStatus = {
    id: def.id,
    detected: true,
    executablePath: exePath,
    version
  }
  return { ...def, status }
}

export async function detectAllRuntimes(defs: RuntimeDefinition[]): Promise<RuntimeInfo[]> {
  return Promise.all(defs.map((d) => detectRuntime(d)))
}
