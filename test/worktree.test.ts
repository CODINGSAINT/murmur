import { execFileSync } from 'child_process'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  cleanupWorktree,
  createAgentWorktree,
  inspectWorktreeChanges,
  mergeWorktreeIntoMain,
  resolveGitRepoRoot
} from '../src/main/engine/worktree'

const tmpDirs: string[] = []

function createTempGitRepo(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'murmur-wt-test-'))
  tmpDirs.push(dir)
  execFileSync('git', ['init'], { cwd: dir, windowsHide: true })
  execFileSync('git', ['config', 'user.email', 'test@murmur.dev'], { cwd: dir, windowsHide: true })
  execFileSync('git', ['config', 'user.name', 'Murmur Test'], { cwd: dir, windowsHide: true })
  fs.writeFileSync(path.join(dir, 'README.md'), '# Repo\n', 'utf8')
  execFileSync('git', ['add', '-A'], { cwd: dir, windowsHide: true })
  execFileSync('git', ['commit', '-m', 'init'], { cwd: dir, windowsHide: true })
  return dir
}

afterEach(() => {
  for (const d of tmpDirs.splice(0)) {
    try {
      fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
    } catch {
      // ignore Windows transient locks
    }
  }
})

describe('Git Worktree Isolation (Council parallel edits)', () => {
  it('isolates two parallel agents into separate branches without touching main checkout, then merges cleanly', async () => {
    const repo = createTempGitRepo()
    expect(await resolveGitRepoRoot(repo)).toBeTruthy()

    const wtAda = await createAgentWorktree(repo, 'ada', 'msg_111111')
    const wtCodey = await createAgentWorktree(repo, 'codey', 'msg_222222')
    expect(wtAda).not.toBeNull()
    expect(wtCodey).not.toBeNull()
    expect(wtAda!.path).not.toBe(wtCodey!.path)
    expect(wtAda!.branch).toMatch(/^murmur\/ada-/)
    expect(wtCodey!.branch).toMatch(/^murmur\/codey-/)

    // Both agents edit separate files in parallel
    fs.writeFileSync(path.join(wtAda!.path, 'ada-plan.md'), 'Expand & Contract\n', 'utf8')
    fs.writeFileSync(path.join(wtCodey!.path, 'codey-impl.ts'), 'export const ok = true\n', 'utf8')

    // Main checkout stays completely clean & untouched
    expect(fs.existsSync(path.join(repo, 'ada-plan.md'))).toBe(false)
    expect(fs.existsSync(path.join(repo, 'codey-impl.ts'))).toBe(false)

    // Inspect diffs
    const adaDiff = await inspectWorktreeChanges(wtAda!.path)
    expect(adaDiff.files).toContain('ada-plan.md')
    expect(adaDiff.diff).toContain('Expand & Contract')

    // Merge Ada into main checkout
    const merged = await mergeWorktreeIntoMain(wtAda!.path, wtAda!.repoPath, wtAda!.branch)
    expect(merged.ok).toBe(true)
    expect(fs.existsSync(path.join(repo, 'ada-plan.md'))).toBe(true)
    expect(fs.existsSync(wtAda!.path)).toBe(false)

    // Discard Codey worktree cleanly
    await cleanupWorktree(wtCodey!.path, wtCodey!.repoPath, wtCodey!.branch)
    expect(fs.existsSync(wtCodey!.path)).toBe(false)
    expect(fs.existsSync(path.join(repo, 'codey-impl.ts'))).toBe(false)
  })

  it('returns null gracefully for non-git directories', async () => {
    const plain = fs.mkdtempSync(path.join(os.tmpdir(), 'murmur-nongit-'))
    tmpDirs.push(plain)
    expect(await resolveGitRepoRoot(plain)).toBeNull()
    expect(await createAgentWorktree(plain, 'ada', 'msg_999')).toBeNull()
  })
})
