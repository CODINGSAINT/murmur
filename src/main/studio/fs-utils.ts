import crypto from 'crypto'
import fs from 'fs'
import path from 'path'

export function ensureDir(dir: string): void {
  fs.mkdirSync(dir, { recursive: true })
}

export function readJsonFile<T>(filePath: string, fallback: T): T {
  try {
    if (!fs.existsSync(filePath)) return fallback
    const raw = fs.readFileSync(filePath, 'utf8')
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

export function writeJsonAtomic(filePath: string, data: unknown): void {
  ensureDir(path.dirname(filePath))
  const tmpPath = `${filePath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8')
  try {
    fs.renameSync(tmpPath, filePath)
  } catch {
    // Fallback on Windows if target is briefly locked
    fs.copyFileSync(tmpPath, filePath)
    try {
      fs.unlinkSync(tmpPath)
    } catch {
      // ignore cleanup failure
    }
  }
}

export function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`
}

export function executableExists(command: string): boolean {
  const trimmed = command.trim()
  if (!trimmed) return false

  // Direct or relative path
  if (trimmed.includes(path.sep) || trimmed.includes('/') || path.isAbsolute(trimmed)) {
    return fs.existsSync(trimmed)
  }

  const pathEnv = process.env.PATH || process.env.Path || ''
  const dirs = pathEnv.split(path.delimiter).filter(Boolean)
  const exts =
    process.platform === 'win32'
      ? (process.env.PATHEXT || '.EXE;.CMD;.BAT;.COM').split(';').filter(Boolean)
      : ['']

  for (const dir of dirs) {
    if (process.platform === 'win32') {
      const exact = path.join(dir, trimmed)
      if (fs.existsSync(exact)) return true
      for (const ext of exts) {
        const candidate = path.join(dir, `${trimmed}${ext.toLowerCase()}`)
        if (fs.existsSync(candidate)) return true
        const upper = path.join(dir, `${trimmed}${ext.toUpperCase()}`)
        if (fs.existsSync(upper)) return true
      }
    } else {
      const candidate = path.join(dir, trimmed)
      if (fs.existsSync(candidate)) return true
    }
  }

  return false
}
