import { execFile } from 'child_process'
import fs from 'fs'
import path from 'path'
import { promisify } from 'util'

const execFileAsync = promisify(execFile)

export interface WorktreeInfo {
  path: string
  repoPath: string
  branch: string
  baseBranch: string
}

export interface WorktreeDiffResult {
  files: string[]
  diff: string
}

async function runGit(cwd: string, args: string[], timeoutMs = 15_000): Promise<string> {
  const { stdout } = await execFileAsync('git', args, {
    cwd,
    timeout: timeoutMs,
    maxBuffer: 4 * 1024 * 1024,
    windowsHide: true
  })
  return stdout.trim()
}

export async function resolveGitRepoRoot(dir: string): Promise<string | null> {
  if (!dir || !fs.existsSync(dir)) return null
  try {
    const root = await runGit(dir, ['rev-parse', '--show-toplevel'])
    return root ? path.resolve(root) : null
  } catch {
    return null
  }
}

function ensureWorktreeExcluded(repoRoot: string): void {
  try {
    const excludePath = path.join(repoRoot, '.git', 'info', 'exclude')
    if (!fs.existsSync(excludePath)) return
    const content = fs.readFileSync(excludePath, 'utf8')
    if (!content.split(/\r?\n/).some((l) => l.trim() === '.murmur-worktrees/')) {
      const prefix = content.endsWith('\n') || content.length === 0 ? '' : '\n'
      fs.appendFileSync(excludePath, `${prefix}.murmur-worktrees/\n`, 'utf8')
    }
  } catch {
    // Non-fatal
  }
}

export async function createAgentWorktree(
  workspaceDir: string,
  agentHandle: string,
  messageId: string
): Promise<WorktreeInfo | null> {
  const repoRoot = await resolveGitRepoRoot(workspaceDir)
  if (!repoRoot) return null

  try {
    const baseBranch = (await runGit(repoRoot, ['rev-parse', '--abbrev-ref', 'HEAD'])) || 'HEAD'
    // Ensure repo has at least one commit (HEAD valid)
    await runGit(repoRoot, ['rev-parse', '--verify', 'HEAD'])

    ensureWorktreeExcluded(repoRoot)

    const safeHandle = agentHandle.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 20) || 'agent'
    const shortId = messageId.replace(/[^a-zA-Z0-9]/g, '').slice(-6) || String(Date.now()).slice(-6)
    const slug = `${safeHandle}-${shortId}`
    const branch = `murmur/${slug}`
    const wtRoot = path.join(repoRoot, '.murmur-worktrees')
    fs.mkdirSync(wtRoot, { recursive: true })
    const wtPath = path.join(wtRoot, slug)

    await runGit(repoRoot, ['worktree', 'add', '-b', branch, wtPath, 'HEAD'])

    return {
      path: wtPath,
      repoPath: repoRoot,
      branch,
      baseBranch
    }
  } catch {
    return null
  }
}

export async function inspectWorktreeChanges(worktreePath: string): Promise<WorktreeDiffResult> {
  if (!worktreePath || !fs.existsSync(worktreePath)) {
    return { files: [], diff: '' }
  }
  try {
    const statusOut = await runGit(worktreePath, ['status', '--porcelain'])
    const files = statusOut
      ? statusOut
          .split(/\r?\n/)
          .filter(Boolean)
          .map((line) => line.slice(3).trim())
      : []

    let diff = ''
    try {
      diff = await runGit(worktreePath, ['diff', 'HEAD'])
    } catch {
      diff = ''
    }

    // Append untracked file previews (capped) so diff viewer shows new files too
    if (files.length > 0 && diff.length < 30_000) {
      const untracked = statusOut
        .split(/\r?\n/)
        .filter((l) => l.startsWith('?? '))
        .map((l) => l.slice(3).trim())
      for (const rel of untracked.slice(0, 10)) {
        const full = path.join(worktreePath, rel)
        try {
          if (fs.existsSync(full) && fs.statSync(full).isFile()) {
            const raw = fs.readFileSync(full, 'utf8').slice(0, 4000)
            const lines = raw.split(/\r?\n/).map((l) => `+${l}`).join('\n')
            diff += `\n--- /dev/null\n+++ b/${rel}\n${lines}\n`
          }
        } catch {
          // ignore binary/unreadable
        }
      }
    }

    if (diff.length > 80_000) {
      diff = diff.slice(0, 80_000) + '\n... (diff truncated)\n'
    }

    return { files, diff: diff.trim() }
  } catch {
    return { files: [], diff: '' }
  }
}

export async function mergeWorktreeIntoMain(
  worktreePath: string,
  repoPath: string,
  branch: string
): Promise<{ ok: boolean; message: string }> {
  if (!fs.existsSync(worktreePath)) {
    return { ok: false, message: 'Worktree folder no longer exists.' }
  }
  try {
    const statusOut = await runGit(worktreePath, ['status', '--porcelain'])
    if (statusOut.length > 0) {
      await runGit(worktreePath, ['add', '-A'])
      await runGit(worktreePath, [
        '-c',
        'user.name=murmur Agent',
        '-c',
        'user.email=murmur@local',
        'commit',
        '-m',
        `murmur: apply changes from ${branch}`
      ])
    }

    try {
      await runGit(repoPath, ['merge', '--no-ff', branch, '-m', `Merge ${branch} into working branch`])
    } catch (mergeErr) {
      try {
        await runGit(repoPath, ['merge', '--abort'])
      } catch {
        // ignore if not in merge state
      }
      const msg = mergeErr instanceof Error ? mergeErr.message : String(mergeErr)
      return {
        ok: false,
        message: `Merge conflict or error (aborted safely — your main checkout is untouched): ${msg}`
      }
    }

    await cleanupWorktree(worktreePath, repoPath, branch)
    return { ok: true, message: `Merged ${branch} cleanly and removed temporary worktree.` }
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : String(err)
    }
  }
}

export async function cleanupWorktree(
  worktreePath: string,
  repoPath: string,
  branch?: string
): Promise<void> {
  try {
    if (fs.existsSync(worktreePath)) {
      await runGit(repoPath, ['worktree', 'remove', '--force', worktreePath])
    }
  } catch {
    try {
      fs.rmSync(worktreePath, { recursive: true, force: true })
      await runGit(repoPath, ['worktree', 'prune'])
    } catch {
      // non-fatal
    }
  }
  if (branch) {
    try {
      await runGit(repoPath, ['branch', '-D', branch])
    } catch {
      // non-fatal
    }
  }
}
