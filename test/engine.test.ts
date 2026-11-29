import fs from 'fs'
import os from 'os'
import path from 'path'
import { afterEach, describe, expect, it } from 'vitest'
import type { Agent, Conversation, Message, RuntimeInfo, Settings } from '../src/shared/types'
import {
  assembleHandoffPrompt,
  assemblePrompt,
  buildInvocation,
  classifyError,
  parseMentions
} from '../src/main/engine'
import { BUILTIN_RUNTIMES } from '../src/main/runtimes'
import { MurmurStore } from '../src/main/store'

const tempDirs: string[] = []

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'murmur-test-'))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const d = tempDirs.pop()!
    fs.rmSync(d, { recursive: true, force: true })
  }
})

describe('error classification', () => {
  const claude = BUILTIN_RUNTIMES.find((r) => r.id === 'claude')!

  it('classifies auth expired error with loginHint', () => {
    const err = classifyError({
      output: 'Failed to authenticate: OAuth session expired and could not be refreshed',
      exitCode: 1,
      runtime: claude
    })
    expect(err.kind).toBe('auth')
    expect(err.hint).toBe(claude.loginHint)
  })

  it('classifies rate limit error', () => {
    const err = classifyError({
      output: 'Error 429: You have hit your usage limit for this window',
      exitCode: 1,
      runtime: claude
    })
    expect(err.kind).toBe('rate-limit')
  })

  it('classifies timeout and ENOENT', () => {
    expect(classifyError({ output: '', timedOut: true, timeoutMinutes: 15 }).kind).toBe('timeout')
    const enoent = Object.assign(new Error('spawn claude ENOENT'), { code: 'ENOENT' })
    expect(classifyError({ output: '', spawnError: enoent, runtime: claude }).kind).toBe('not-found')
  })
})

describe('mentions & prompt assembly', () => {
  const agents: Agent[] = [
    {
      id: 'a1',
      name: 'Ada',
      handle: 'ada',
      avatar: '◆',
      color: '#D97757',
      runtimeId: 'claude',
      instructions: 'Be concise.',
      createdAt: 1,
      updatedAt: 1
    },
    {
      id: 'a2',
      name: 'Codey',
      handle: 'codey',
      avatar: '⚡',
      color: '#10A37F',
      runtimeId: 'codex',
      createdAt: 1,
      updatedAt: 1
    }
  ]

  const conv: Conversation = {
    id: 'c1',
    title: 'Crew',
    kind: 'group',
    agentIds: ['a1', 'a2'],
    strategy: 'mention',
    createdAt: 1,
    updatedAt: 1
  }

  const settings: Settings = {
    defaultWorkspace: os.homedir(),
    contextMessages: 10,
    timeoutMinutes: 30,
    theme: 'dark',
    flockIntensity: 0.7,
    sendOnEnter: true,
    onboarded: true
  }

  it('parses unique @mentions matching agents', () => {
    expect(parseMentions('Hey @codey and @ada, ask @codey again', agents)).toEqual(['a2', 'a1'])
    expect(parseMentions('email@ada.dev should not match', agents)).toEqual([])
  })

  it('assembles fresh and incremental resume prompts', () => {
    const runtimesById = new Map<string, RuntimeInfo>(
      BUILTIN_RUNTIMES.map((r) => [r.id, { ...r, status: { id: r.id, detected: true } }])
    )
    const msgs: Message[] = [
      { id: 'm1', conversationId: 'c1', role: 'user', text: 'First question', tools: [], status: 'done', createdAt: 1 },
      { id: 'm2', conversationId: 'c1', role: 'agent', agentId: 'a1', text: 'First answer', tools: [], status: 'done', createdAt: 2 },
      { id: 'm3', conversationId: 'c1', role: 'user', text: 'Follow up', tools: [], status: 'done', createdAt: 3 },
      { id: 'm4', conversationId: 'c1', role: 'agent', agentId: 'a1', text: '', tools: [], status: 'queued', createdAt: 4 }
    ]

    const fresh = assemblePrompt({
      agent: agents[0],
      conversation: conv,
      participants: agents,
      runtimesById,
      messages: msgs,
      settings,
      currentMessageId: 'm4'
    })
    expect(fresh).toContain('You are Ada (@ada)')
    expect(fresh).toContain('[@user]: First question')
    expect(fresh).toContain('New request from @user:\nFollow up')

    const incremental = assemblePrompt({
      agent: agents[0],
      conversation: conv,
      participants: agents,
      runtimesById,
      messages: msgs,
      settings,
      lastSeenMessageId: 'm2',
      currentMessageId: 'm4'
    })
    expect(incremental).not.toContain('First question')
    expect(incremental).toContain('Follow up')
  })

  it('assembles handoff prompt with tool summary and log tail', () => {
    const runtimesById = new Map<string, RuntimeInfo>(
      BUILTIN_RUNTIMES.map((r) => [r.id, { ...r, status: { id: r.id, detected: true } }])
    )
    const prompt = assembleHandoffPrompt({
      toAgent: agents[1],
      fromAgent: agents[0],
      sourceMessage: {
        id: 'm2',
        conversationId: 'c1',
        role: 'agent',
        agentId: 'a1',
        text: 'Partial progress',
        tools: [
          { id: 't1', name: 'Bash', kind: 'shell', title: 'npm test', status: 'error', startedAt: 1 }
        ],
        status: 'error',
        error: { kind: 'rate-limit', message: '429 limit' },
        createdAt: 2
      },
      originalUserRequest: 'Fix the failing tests',
      logTail: ['line 1', 'line 2'],
      note: 'Finish the last test',
      conversation: conv,
      participants: agents,
      runtimesById,
      settings
    })
    expect(prompt).toContain('handed off to you from @ada')
    expect(prompt).toContain('Finish the last test')
    expect(prompt).toContain('Fix the failing tests')
    expect(prompt).toContain('npm test')
    expect(prompt).toContain('line 2')
  })
})

describe('buildInvocation', () => {
  it('builds fresh and resumed Codex invocations properly', () => {
    const codex = BUILTIN_RUNTIMES.find((r) => r.id === 'codex')!
    const tmp = makeTempDir()

    const fresh = buildInvocation({
      runtime: codex,
      executablePath: 'codex',
      prompt: 'hi',
      promptFilePath: path.join(tmp, 'p.md'),
      cwd: tmp,
      permission: 'workspace-write',
      model: 'gpt-5.4'
    })
    expect(fresh.args).toEqual([
      'exec',
      '--json',
      '--skip-git-repo-check',
      '-m',
      'gpt-5.4',
      '-s',
      'workspace-write',
      '-'
    ])
    expect(fresh.stdin).toBe('hi')

    const resumed = buildInvocation({
      runtime: codex,
      executablePath: 'codex',
      prompt: 'next',
      promptFilePath: path.join(tmp, 'p.md'),
      cwd: tmp,
      permission: 'workspace-write',
      model: 'gpt-5.4',
      sessionId: 'thread-123'
    })
    expect(resumed.args).toEqual([
      'exec',
      'resume',
      '--json',
      '--skip-git-repo-check',
      '-m',
      'gpt-5.4',
      'thread-123',
      '-'
    ])
  })

  it('writes long Antigravity prompts (>20k chars) to a file and adds --add-dir', () => {
    const agy = BUILTIN_RUNTIMES.find((r) => r.id === 'antigravity')!
    const tmp = makeTempDir()
    const longPrompt = 'x'.repeat(25_000)
    const promptFile = path.join(tmp, 'long.md')

    const inv = buildInvocation({
      runtime: agy,
      executablePath: 'agy',
      prompt: longPrompt,
      promptFilePath: promptFile,
      cwd: tmp,
      permission: 'accept-edits'
    })
    expect(fs.existsSync(promptFile)).toBe(true)
    expect(inv.args).toContain('--add-dir')
    expect(inv.args).toContain(tmp)
    expect(inv.args[inv.args.length - 1]).toContain(promptFile)
  })
})

describe('MurmurStore', () => {
  it('seeds detected runtimes, persists atomically, and manages sessions & logs', () => {
    const dir = makeTempDir()
    const store = new MurmurStore(dir)

    const fakeRuntimes: RuntimeInfo[] = BUILTIN_RUNTIMES.map((r) => ({
      ...r,
      status: {
        id: r.id,
        detected: r.id === 'antigravity' || r.id === 'codex',
        executablePath: r.id === 'antigravity' ? 'agy' : r.id === 'codex' ? 'codex' : undefined
      }
    }))

    const { seededAgents, seededConversation } = store.seedIfEmpty(fakeRuntimes)
    expect(seededAgents).toHaveLength(2)
    expect(seededConversation?.title).toBe('Welcome')

    store.setSession(seededConversation!.id, seededAgents[0].id, 'sid-42', 'msg-1')
    store.appendRunLog('msg-1', 'hello log')

    // Reload from disk to verify persistence
    const reloaded = new MurmurStore(dir)
    expect(reloaded.listAgents()).toHaveLength(2)
    expect(reloaded.listConversations()).toHaveLength(1)
    expect(reloaded.getSession(seededConversation!.id, seededAgents[0].id)?.sessionId).toBe('sid-42')
    expect(reloaded.getRunLog('msg-1')).toEqual(['hello log'])
  })
})
