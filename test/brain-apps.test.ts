import fs from 'fs'
import os from 'os'
import path from 'path'
import { afterEach, describe, expect, it } from 'vitest'
import type { Agent, Conversation, Message, RuntimeInfo, Settings } from '../src/shared/types'
import { buildBrainContext, getBrainSummary, readBrainNote } from '../src/main/brain/service'
import { assemblePrompt } from '../src/main/engine/prompt'
import { BUILTIN_RUNTIMES } from '../src/main/runtimes'

const tempDirs: string[] = []

function makeTempDir(prefix = 'murmur-brain-'): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

function writeFile(filePath: string, content: string, mtimeMs?: number): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  fs.writeFileSync(filePath, content, 'utf8')
  if (mtimeMs !== undefined) {
    const dt = new Date(mtimeMs)
    fs.utimesSync(filePath, dt, dt)
  }
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const d = tempDirs.pop()!
    fs.rmSync(d, { recursive: true, force: true })
  }
})

describe('BrainService', () => {
  it('returns unconfigured/inaccessible summaries appropriately', () => {
    const empty = getBrainSummary(undefined)
    expect(empty.configured).toBe(false)
    expect(empty.accessible).toBe(false)
    expect(empty.noteCount).toBe(0)

    const missing = getBrainSummary(path.join(os.tmpdir(), 'murmur-definitely-missing-vault-xyz'))
    expect(missing.configured).toBe(true)
    expect(missing.accessible).toBe(false)
    expect(missing.noteCount).toBe(0)
  })

  it('scans core, brain notes, handoffs, and journals sorted by mtime descending', () => {
    const vault = makeTempDir('murmur-vault-')
    const baseTime = Date.now() - 100_000

    writeFile(path.join(vault, 'AGENTS.md'), '# Agents\nShared rules here.', baseTime + 1_000)
    writeFile(path.join(vault, 'README.md'), '# Vault Readme', baseTime + 2_000)
    writeFile(path.join(vault, 'coordination', 'POLICY.md'), '# Policy\nAlways verify.', baseTime + 3_000)
    writeFile(path.join(vault, 'tools', 'brain_journal.py'), '#!/usr/bin/env python3\n', baseTime + 3_500)
    writeFile(path.join(vault, 'Brain', 'Architecture.md'), '# Arch', baseTime + 4_000)
    writeFile(path.join(vault, 'Brain', 'Handoff-2026-11-29.md'), '# Handoff', baseTime + 6_000)
    writeFile(path.join(vault, 'Journal', '2026', '11', '2026-11-29.md'), '# Daily Log', baseTime + 5_000)

    const summary = getBrainSummary(vault)
    expect(summary.configured).toBe(true)
    expect(summary.accessible).toBe(true)
    expect(summary.rootDir).toBe(path.resolve(vault))
    expect(summary.hasAgentsMd).toBe(true)
    expect(summary.hasPolicyMd).toBe(true)
    expect(summary.hasJournalTool).toBe(true)
    expect(summary.noteCount).toBe(5)

    // Sorted newest first: Handoff (6s) > Journal (5s) > Architecture (4s) > README (2s) > AGENTS (1s)
    expect(summary.recentNotes.map((n) => n.relativePath)).toEqual([
      'Brain/Handoff-2026-11-29.md',
      'Journal/2026/11/2026-11-29.md',
      'Brain/Architecture.md',
      'README.md',
      'AGENTS.md'
    ])
    expect(summary.recentNotes.map((n) => n.category)).toEqual([
      'handoff',
      'journal',
      'note',
      'core',
      'core'
    ])
  })

  it('caps recentNotes at 50 while reporting full noteCount', () => {
    const vault = makeTempDir('murmur-vault-many-')
    const baseTime = Date.now() - 200_000
    for (let i = 0; i < 60; i++) {
      writeFile(path.join(vault, 'Brain', `Note-${i}.md`), `Note ${i}`, baseTime + i * 1_000)
    }

    const summary = getBrainSummary(vault)
    expect(summary.noteCount).toBe(60)
    expect(summary.recentNotes).toHaveLength(50)
    expect(summary.recentNotes[0].title).toBe('Note-59')
  })

  it('reads notes safely, truncates oversized notes, and rejects path traversal', () => {
    const vault = makeTempDir('murmur-vault-read-')
    writeFile(path.join(vault, 'Brain', 'Plan.md'), '# Plan\nHello world')
    writeFile(path.join(vault, 'Brain', 'Huge.md'), 'A'.repeat(125_000))

    const ok = readBrainNote(vault, 'Brain/Plan.md')
    expect(ok.relativePath).toBe('Brain/Plan.md')
    expect(ok.content).toBe('# Plan\nHello world')

    const huge = readBrainNote(vault, 'Brain/Huge.md')
    expect(huge.content.length).toBeLessThan(121_000)
    expect(huge.content).toContain('[Truncated: note exceeded 120,000 characters')

    expect(() => readBrainNote(vault, '../secret.md')).toThrow(/traversal|escapes/i)
    expect(() => readBrainNote(vault, 'Brain/../../secret.md')).toThrow(/traversal|escapes/i)
    expect(() => readBrainNote(vault, '/etc/passwd')).toThrow(/absolute/i)
    expect(() => readBrainNote(vault, 'Brain/Missing.md')).toThrow(/not found/i)
  })

  it('builds rich shared brain context and injects it into assemblePrompt', () => {
    const vault = makeTempDir('murmur-vault-ctx-')
    writeFile(path.join(vault, 'AGENTS.md'), 'Rule 1: Always run tests before finishing.')
    writeFile(path.join(vault, 'coordination', 'POLICY.md'), 'Policy 1: Keep diffs minimal.')
    writeFile(path.join(vault, 'Brain', 'Agent Journals.md'), '# Journals Index')
    writeFile(path.join(vault, 'tools', 'brain_journal.py'), '# tool')

    const ctx = buildBrainContext(vault, 'claude')
    expect(ctx).toContain('Shared Brain Vault')
    expect(ctx).toContain(path.resolve(vault))
    expect(ctx).toContain('Rule 1: Always run tests before finishing.')
    expect(ctx).toContain('Policy 1: Keep diffs minimal.')
    expect(ctx).toContain('Brain/Agent Journals.md')
    expect(ctx).toContain('brain_journal.py')
    expect(ctx).toContain('claude')

    const agent: Agent = {
      id: 'a1',
      name: 'Ada',
      handle: 'ada',
      avatar: '◆',
      color: '#D97757',
      runtimeId: 'claude',
      createdAt: 1,
      updatedAt: 1
    }
    const conv: Conversation = {
      id: 'c1',
      title: 'Direct',
      kind: 'direct',
      agentIds: ['a1'],
      strategy: 'mention',
      createdAt: 1,
      updatedAt: 1
    }
    const settings: Settings = {
      defaultWorkspace: os.homedir(),
      memoryDir: vault,
      contextMessages: 10,
      timeoutMinutes: 30,
      theme: 'dark',
      flockIntensity: 0.7,
      sendOnEnter: true,
      onboarded: true
    }
    const msgs: Message[] = [
      { id: 'm1', conversationId: 'c1', role: 'user', text: 'Check vault rules', tools: [], status: 'done', createdAt: 1 },
      { id: 'm2', conversationId: 'c1', role: 'agent', agentId: 'a1', text: '', tools: [], status: 'queued', createdAt: 2 }
    ]
    const runtimesById = new Map<string, RuntimeInfo>(
      BUILTIN_RUNTIMES.map((r) => [r.id, { ...r, status: { id: r.id, detected: true } }])
    )

    const prompt = assemblePrompt({
      agent,
      conversation: conv,
      participants: [agent],
      runtimesById,
      messages: msgs,
      settings,
      currentMessageId: 'm2'
    })
    expect(prompt).toContain('Shared Brain Vault')
    expect(prompt).toContain('Rule 1: Always run tests before finishing.')
    expect(prompt).toContain('Policy 1: Keep diffs minimal.')
  })
})
