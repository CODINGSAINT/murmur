import { execFileSync } from 'child_process'
import os from 'os'
import path from 'path'

/**
 * On macOS and Linux, GUI-launched Electron apps do not inherit the user's login-shell PATH,
 * so CLIs installed via Homebrew, nvm, pnpm, pipx, or ~/.local/bin are invisible.
 * This merges the login shell's PATH and common user bin directories into process.env.PATH.
 * On Windows, GUI apps already inherit user/system PATH, so this is a no-op.
 */
export function fixProcessPath(): void {
  if (process.platform === 'win32') return

  const home = os.homedir()
  const extraDirs =
    process.platform === 'darwin'
      ? [
          '/opt/homebrew/bin',
          '/opt/homebrew/sbin',
          '/usr/local/bin',
          path.join(home, '.local', 'bin'),
          path.join(home, '.npm-global', 'bin'),
          path.join(home, '.cargo', 'bin')
        ]
      : [
          path.join(home, '.local', 'bin'),
          '/usr/local/bin',
          path.join(home, '.npm-global', 'bin'),
          path.join(home, '.cargo', 'bin')
        ]

  let shellPath = ''
  const shell = process.env.SHELL || (process.platform === 'darwin' ? '/bin/zsh' : '/bin/bash')
  try {
    const marker = '__MURMUR_PATH__'
    const out = execFileSync(shell, ['-ilc', `printf '%s%s%s' '${marker}' "$PATH" '${marker}'`], {
      encoding: 'utf8',
      timeout: 3000,
      stdio: ['ignore', 'pipe', 'ignore']
    })
    const start = out.indexOf(marker)
    const end = out.lastIndexOf(marker)
    if (start !== -1 && end > start) {
      shellPath = out.slice(start + marker.length, end)
    }
  } catch {
    // Ignore shell probe failure; we still append standard user bin directories.
  }

  const parts = [
    ...(shellPath ? shellPath.split(path.delimiter) : []),
    ...(process.env.PATH ? process.env.PATH.split(path.delimiter) : []),
    ...extraDirs
  ].filter((p) => p && p.trim().length > 0)

  const seen = new Set<string>()
  const merged: string[] = []
  for (const dir of parts) {
    if (!seen.has(dir)) {
      seen.add(dir)
      merged.push(dir)
    }
  }

  process.env.PATH = merged.join(path.delimiter)
}
