import type { HandoffInput, MurmurApi, SendMessageInput } from '../../../shared/ipc'
import type {
  Agent,
  AgentDraft,
  AgentPresence,
  BrainNoteSummary,
  BrainSummary,
  Conversation,
  ConversationDraft,
  McpConnection,
  McpHubServerStatus,
  Message,
  MurmurEvent,
  NarrationJob,
  NarrationState,
  PostPilotPost,
  PostPilotState,
  ProductionJob,
  ProductionState,
  RemoteControlStatus,
  RuntimeDefinition,
  RuntimeInfo,
  Settings,
  ToolCall
} from '../../../shared/types'
import { extractMentions } from './utils'
import { MASCOT_HELP, parseMascotRequest } from '../../../shared/mascot'

const now = Date.now()
const min = 60_000

const INITIAL_RUNTIMES: RuntimeInfo[] = [
  {
    id: 'claude',
    name: 'Claude Code',
    vendor: 'Anthropic',
    color: '#D97757',
    executables: ['claude'],
    args: ['-p', '--output-format', 'stream-json', '--verbose', '--include-partial-messages'],
    modelArgs: ['--model', '{model}'],
    permissionArgs: ['--permission-mode', '{permission}'],
    resumeArgs: ['--resume', '{sessionId}'],
    extraDirArgs: ['--add-dir', '{dir}'],
    promptMode: 'stdin',
    parser: 'claude-stream',
    permissionModes: [
      {
        value: 'default',
        label: 'Default',
        description: 'Asks before running destructive commands'
      },
      {
        value: 'acceptEdits',
        label: 'Accept Edits',
        description: 'Auto-approves file edits, prompts for shell'
      },
      {
        value: 'plan',
        label: 'Plan Only',
        description: 'Read-only analysis and architectural planning'
      },
      {
        value: 'bypassPermissions',
        label: 'Full Auto',
        description: 'Executes tools without confirmation'
      }
    ],
    defaultPermission: 'acceptEdits',
    suggestedModels: ['claude-sonnet-4-5', 'claude-opus-4-1', 'claude-haiku-3-5'],
    loginHint: 'Run `claude` in your terminal and complete the OAuth sign-in.',
    installHint: 'npm i -g @anthropic-ai/claude-code',
    docsUrl: 'https://docs.anthropic.com/en/docs/claude-code',
    builtin: true,
    status: {
      id: 'claude',
      detected: true,
      executablePath: 'C:\\Users\\dev\\.local\\bin\\claude.exe',
      version: '1.0.34'
    }
  },
  {
    id: 'codex',
    name: 'Codex',
    vendor: 'OpenAI',
    color: '#10A37F',
    executables: ['codex'],
    args: ['exec', '--json', '--skip-git-repo-check'],
    modelArgs: ['-m', '{model}'],
    permissionArgs: ['-s', '{permission}'],
    extraDirArgs: ['--add-dir', '{dir}'],
    promptMode: 'stdin',
    parser: 'codex-json',
    permissionModes: [
      { value: 'read-only', label: 'Read Only', description: 'Inspect files without writing' },
      {
        value: 'workspace-write',
        label: 'Workspace Write',
        description: 'Edit files inside workspace'
      },
      {
        value: 'danger-full-access',
        label: 'Full Access',
        description: 'Unrestricted shell and filesystem'
      }
    ],
    defaultPermission: 'workspace-write',
    suggestedModels: ['o3', 'gpt-5-codex', 'o4-mini'],
    loginHint: 'Run `codex login` in your terminal to refresh your ChatGPT session.',
    installHint: 'npm i -g @openai/codex',
    docsUrl: 'https://github.com/openai/codex',
    builtin: true,
    status: {
      id: 'codex',
      detected: true,
      executablePath: 'C:\\Users\\dev\\AppData\\Roaming\\npm\\codex.cmd',
      version: '0.28.1'
    }
  },
  {
    id: 'antigravity',
    name: 'Antigravity',
    vendor: 'Google DeepMind',
    color: '#7C8CF8',
    executables: ['agy'],
    args: ['--output-format', 'stream-json'],
    modelArgs: ['--model', '{model}'],
    permissionArgs: ['--mode', '{permission}'],
    resumeArgs: ['--conversation', '{sessionId}'],
    extraDirArgs: ['--add-dir', '{dir}'],
    promptMode: 'arg',
    promptArgs: ['-p', '{prompt}'],
    parser: 'agy-stream',
    permissionModes: [
      { value: 'plan', label: 'Plan', description: 'Read-only exploration & design' },
      { value: 'accept-edits', label: 'Accept Edits', description: 'Auto-approve file edits' },
      { value: 'auto', label: 'Autonomous', description: 'Full tool execution in workspace' }
    ],
    defaultPermission: 'accept-edits',
    suggestedModels: ['gemini-2.5-pro', 'gemini-2.5-flash'],
    loginHint: 'Run `agy auth login` in your terminal.',
    installHint: 'Download Antigravity CLI from antigravity.dev',
    builtin: true,
    status: {
      id: 'antigravity',
      detected: true,
      executablePath: 'C:\\Users\\dev\\AppData\\Local\\agy\\bin\\agy.exe',
      version: '2.4.0'
    }
  },
  {
    id: 'opencode',
    name: 'OpenCode',
    vendor: 'SST',
    color: '#38BDF8',
    executables: ['opencode'],
    args: ['run', '--format', 'json'],
    modelArgs: ['--model', '{model}'],
    resumeArgs: ['--session', '{sessionId}'],
    promptMode: 'file',
    promptArgs: ['--file', '{promptFile}', 'Follow the instructions in the attached file.'],
    parser: 'opencode-json',
    permissionModes: [
      { value: 'default', label: 'Default', description: 'Standard permissions' },
      { value: 'auto', label: 'Auto', description: 'Auto-approve edits and commands' }
    ],
    defaultPermission: 'auto',
    suggestedModels: ['anthropic/claude-sonnet-4-5', 'openai/gpt-5', 'google/gemini-2.5-pro'],
    loginHint: 'Run `opencode auth login` to connect your provider.',
    installHint: 'curl -fsSL https://opencode.ai/install | bash',
    builtin: true,
    status: {
      id: 'opencode',
      detected: true,
      executablePath: 'C:\\Users\\dev\\.local\\bin\\opencode.exe',
      version: '0.9.12'
    }
  }
]

const INITIAL_AGENTS: Agent[] = [
  {
    id: 'agent-ada',
    name: 'Ada',
    handle: 'ada',
    avatar: '◆',
    color: '#D97757',
    runtimeId: 'claude',
    model: 'claude-sonnet-4-5',
    permission: 'acceptEdits',
    workspace: 'D:\\CodingSaint\\murmur',
    tagline: 'Architect · systems & contracts',
    instructions:
      'You are Ada, a staff architect. Focus on clean contracts, reliability, and concise trade-offs.',
    createdAt: now - 120 * min,
    updatedAt: now - 10 * min
  },
  {
    id: 'agent-codey',
    name: 'Codey',
    handle: 'codey',
    avatar: '⚡',
    color: '#10A37F',
    runtimeId: 'codex',
    model: 'gpt-5-codex',
    permission: 'workspace-write',
    workspace: 'D:\\CodingSaint\\murmur',
    tagline: 'Implementer · fast diffs & tests',
    instructions:
      'You are Codey, a pragmatic implementer. Write clean TypeScript, run checks, keep diffs tight.',
    createdAt: now - 120 * min,
    updatedAt: now - 15 * min
  },
  {
    id: 'agent-nova',
    name: 'Nova',
    handle: 'nova',
    avatar: '✦',
    color: '#7C8CF8',
    runtimeId: 'antigravity',
    model: 'gemini-2.5-pro',
    permission: 'accept-edits',
    workspace: 'D:\\CodingSaint\\murmur',
    tagline: 'Explorer · deep codebase synthesis',
    instructions:
      'You are Nova, an explorer and UI craftsperson. Map systems quickly and propose crisp visual solutions.',
    createdAt: now - 110 * min,
    updatedAt: now - 20 * min
  },
  {
    id: 'agent-ollie',
    name: 'Ollie',
    handle: 'ollie',
    avatar: '⬢',
    color: '#38BDF8',
    runtimeId: 'opencode',
    model: 'anthropic/claude-sonnet-4-5',
    permission: 'auto',
    workspace: 'D:\\CodingSaint\\murmur',
    tagline: 'Reviewer · security & edge cases',
    instructions:
      'You are Ollie, a sharp code reviewer. Catch race conditions, leaks, and subtle regressions.',
    createdAt: now - 95 * min,
    updatedAt: now - 30 * min
  }
]

const INITIAL_CONVERSATIONS: Conversation[] = [
  {
    id: 'conv-council',
    title: 'Architecture Council',
    kind: 'group',
    agentIds: ['agent-ada', 'agent-codey', 'agent-nova', 'agent-ollie'],
    strategy: 'council',
    workspace: 'D:\\CodingSaint\\murmur',
    pinned: true,
    createdAt: now - 90 * min,
    updatedAt: now - 4 * min,
    lastMessagePreview: 'Compare two approaches for zero-downtime migration',
    unread: 0
  },
  {
    id: 'conv-auth',
    title: 'Auth Refactor',
    kind: 'group',
    agentIds: ['agent-ada', 'agent-codey'],
    strategy: 'mention',
    workspace: 'D:\\CodingSaint\\murmur',
    createdAt: now - 70 * min,
    updatedAt: now - 18 * min,
    lastMessagePreview: 'Session rotation middleware passes all 14 tests.',
    unread: 3
  },
  {
    id: 'conv-bugs',
    title: 'Bug Hunt',
    kind: 'group',
    agentIds: ['agent-codey', 'agent-ollie'],
    strategy: 'relay',
    workspace: 'D:\\CodingSaint\\murmur',
    createdAt: now - 55 * min,
    updatedAt: now - 35 * min,
    lastMessagePreview: '@ollie verified tree-kill cleanup on Windows.',
    unread: 1
  }
]

const INITIAL_MESSAGES: Record<string, Message[]> = {
  'conv-council': [
    {
      id: 'm-c-1',
      conversationId: 'conv-council',
      role: 'user',
      text: 'Compare two approaches for zero-downtime migration',
      tools: [],
      status: 'done',
      createdAt: now - 8 * min
    },
    {
      id: 'm-c-2',
      conversationId: 'conv-council',
      role: 'agent',
      agentId: 'agent-ada',
      thinking:
        'Expand & Contract avoids full table rewrites on PostgreSQL 15+ by adding nullable columns as metadata-only operations and creating indexes CONCURRENTLY.',
      text: `### Expand & Contract

- Add nullable column safely
- Backfill rows in small batches

\`\`\`sql
ALTER TABLE users
  ADD COLUMN role TEXT;
CREATE INDEX CONCURRENTLY
  idx_role ON users(role);
\`\`\``,
      tools: [
        {
          id: 't-ada-1',
          name: 'Read',
          kind: 'read',
          title: 'Read schema.sql',
          input: '{"path":"db/schema.sql"}',
          output: 'CREATE TABLE users (id UUID PRIMARY KEY, email TEXT UNIQUE NOT NULL);',
          status: 'done',
          startedAt: now - 7 * min,
          finishedAt: now - 7 * min + 800
        },
        {
          id: 't-ada-2',
          name: 'search',
          kind: 'search',
          title: 'Inspect indexes',
          input: "EXPLAIN ANALYZE SELECT * FROM pg_indexes WHERE tablename = 'users'",
          output: 'users_pkey (btree), users_email_key (unique btree)',
          status: 'done',
          startedAt: now - 7 * min + 850,
          finishedAt: now - 7 * min + 1950
        },
        {
          id: 't-ada-3',
          name: 'Bash',
          kind: 'shell',
          title: 'Run tests',
          input: 'migrate --check-locks && npm test',
          output: '✓ schema.sql (12ms)\n✓ 0 table locks found\n✓ 14/14 tests passed',
          status: 'done',
          startedAt: now - 7 * min + 2000,
          finishedAt: now - 7 * min + 3600
        },
        {
          id: 't-ada-4',
          name: 'Bash',
          kind: 'shell',
          title: 'Validate zero-lock',
          input: 'pg-lock-lint migrations/0042_add_role.sql',
          output: 'PASS: No ACCESS EXCLUSIVE locks acquired during migration.',
          status: 'done',
          startedAt: now - 7 * min + 3600,
          finishedAt: now - 7 * min + 4300
        }
      ],
      status: 'done',
      createdAt: now - 7 * min,
      startedAt: now - 7 * min,
      finishedAt: now - 7 * min + 4200,
      usage: { inputTokens: 1840, outputTokens: 290, cachedTokens: 1200, costUsd: 0.0064 },
      command: 'migrate --check-locks'
    },
    {
      id: 'm-c-3',
      conversationId: 'conv-council',
      role: 'agent',
      agentId: 'agent-codey',
      text: `### Shadow Table Swap

- Mirror writes to \`users_v2\`
- Atomic rename at cutover

\`\`\`sql
CREATE TABLE users_v2 (
  LIKE users INCLUDING ALL
);
ALTER TABLE users
  RENAME TO users_old;
\`\`\``,
      tools: [
        {
          id: 't-codey-1',
          name: 'command_execution',
          kind: 'shell',
          title: 'Run tests',
          input: 'npm test -- migrations/shadow-swap.spec.ts',
          output: '✓ 14/14 tests passed in 1.6s',
          status: 'done',
          startedAt: now - 7 * min + 400,
          finishedAt: now - 7 * min + 2000
        }
      ],
      status: 'done',
      createdAt: now - 7 * min,
      startedAt: now - 7 * min,
      finishedAt: now - 7 * min + 3100,
      usage: { inputTokens: 1620, outputTokens: 215, costUsd: 0.0041 },
      command: 'codex exec --json -s workspace-write -m gpt-5-codex -'
    }
  ],
  'conv-auth': [
    {
      id: 'm-a-1',
      conversationId: 'conv-auth',
      role: 'user',
      text: '@ada Check refresh token rotation edge cases on concurrent requests.',
      tools: [],
      status: 'done',
      createdAt: now - 20 * min
    },
    {
      id: 'm-a-2',
      conversationId: 'conv-auth',
      role: 'agent',
      agentId: 'agent-ada',
      text: 'Add a 15-second grace window on the previous refresh token hash so parallel browser tabs do not falsely trip reuse detection.',
      tools: [],
      status: 'done',
      createdAt: now - 18 * min,
      startedAt: now - 18 * min,
      finishedAt: now - 18 * min + 1400
    }
  ],
  'conv-bugs': [
    {
      id: 'm-b-1',
      conversationId: 'conv-bugs',
      role: 'agent',
      agentId: 'agent-ollie',
      text: 'Verified `tree-kill` cleans up grandchild CLI processes cleanly on Windows when stopping a streaming run.',
      tools: [],
      status: 'done',
      createdAt: now - 35 * min,
      startedAt: now - 35 * min,
      finishedAt: now - 35 * min + 900
    }
  ]
}

const INITIAL_LOGS: Record<string, string[]> = {
  'm-c-2': [
    '[system] $ migrate --check-locks',
    '[stdout] ✓ schema.sql (12ms)',
    '[stdout] ✓ 0 table locks found',
    '[stdout] ✓ 14/14 tests passed'
  ],
  'm-c-3': [
    '[system] $ codex exec --json -s workspace-write',
    '[stdout] ✓ shadow table DDL validated',
    '[stdout] ✓ 14/14 tests passed'
  ]
}

const INITIAL_MCP_SERVER: McpHubServerStatus = {
  running: true,
  port: 8787,
  endpoint: 'http://127.0.0.1:8787/mcp',
  exposedTools: [
    {
      name: 'postpilot_schedule_post',
      description: 'Schedule a post across connected social accounts'
    },
    {
      name: 'production_submit_script',
      description: 'Submit a structured video script to Production Desk'
    },
    { name: 'narration_generate', description: 'Generate voiceover audio via Narration Studio' },
    { name: 'brain_search_notes', description: 'Search markdown notes in the Shared Brain vault' }
  ]
}

const INITIAL_MCP_CONNECTIONS: McpConnection[] = [
  {
    id: 'mcp-aiawaaz',
    name: 'AIAwaaz Voice MCP',
    preset: 'aiawaaz',
    description: 'Hindi & English neural voice synthesis for Narration Studio',
    icon: '🎙️',
    color: '#F59E0B',
    transport: 'http',
    url: 'https://api.aiawaaz.com/mcp',
    enabled: true,
    status: 'connected',
    tools: [
      { name: 'list_voices', description: 'List available AIAwaaz voices' },
      { name: 'generate_speech', description: 'Synthesize speech audio from text' }
    ],
    updatedAt: now - 15 * min
  },
  {
    id: 'mcp-canva',
    name: 'Canva Design MCP',
    preset: 'canva',
    description: 'Thumbnails, carousel slides, and visual templates',
    icon: '🎨',
    color: '#06B6D4',
    transport: 'http',
    url: 'https://mcp.canva.com/mcp',
    enabled: true,
    status: 'disconnected',
    tools: [{ name: 'create_design', description: 'Create a Canva design from template' }],
    updatedAt: now - 45 * min
  }
]

const INITIAL_POSTPILOT: PostPilotState = {
  profiles: [
    { id: 'prof-main', name: 'DigitalYogi', color: '#818cf8', createdAt: now - 86_400_000 }
  ],
  accounts: [
    {
      id: 'acc-yt',
      profileId: 'prof-main',
      platform: 'youtube',
      handle: '@DigitalYogi',
      displayName: 'DigitalYogi YouTube',
      connected: true,
      lastCheckedAt: now - 10 * min
    },
    {
      id: 'acc-li',
      profileId: 'prof-main',
      platform: 'linkedin',
      handle: 'digitalyogi',
      displayName: 'DigitalYogi LinkedIn',
      connected: true,
      lastCheckedAt: now - 10 * min
    }
  ],
  posts: [
    {
      id: 'pp-1',
      profileId: 'prof-main',
      title: 'Zero-Downtime Migrations Explained in 60s',
      caption:
        'Expand & Contract vs Shadow Table Swap — how we ship schema changes without locking writes.',
      publishAt: now + 3_600_000 * 4,
      targets: [
        {
          accountId: 'acc-yt',
          platform: 'youtube',
          status: 'scheduled',
          options: { visibility: 'public', isShort: true }
        },
        { accountId: 'acc-li', platform: 'linkedin', status: 'scheduled' }
      ],
      createdAt: now - 30 * min,
      updatedAt: now - 30 * min
    }
  ],
  settings: { timezone: 'Asia/Kolkata', dailySlots: ['09:00', '19:00'] },
  publishedHashes: 12
}

const INITIAL_PRODUCTION: ProductionState = {
  channels: [
    {
      id: 'ch-shorts',
      name: 'Midnight Incidents Shorts',
      preset: 'manga-9x16',
      scriptDir: 'D:\\CodingSaint\\scripts\\shorts',
      autoSchedule: true,
      defaultVoice: 'aiawaaz-arjun',
      postPilotAccountId: 'acc-yt'
    }
  ],
  jobs: [
    {
      id: 'prod-job-1',
      scriptId: 'scr-001',
      channelId: 'ch-shorts',
      title: 'The 3 AM BGP Outage',
      preset: 'manga-9x16',
      status: 'completed',
      currentStep: 'schedule',
      steps: { script: 'done', voice: 'done', visuals: 'done', render: 'done', schedule: 'done' },
      outputMp4Path: 'D:\\CodingSaint\\renders\\bgp-outage.mp4',
      outputSrtPath: 'D:\\CodingSaint\\renders\\bgp-outage.srt',
      logs: [
        '[script] Parsed 6 scenes',
        '[voice] Generated 54.2s narration',
        '[render] Muxed 1080x1920 @ 30fps'
      ],
      createdAt: now - 120 * min,
      updatedAt: now - 60 * min
    }
  ],
  ffmpegAvailable: true,
  ffprobeAvailable: true
}

const INITIAL_NARRATION: NarrationState = {
  voices: [
    {
      id: 'aiawaaz-arjun',
      name: 'Arjun (Narrative)',
      engine: 'aiawaaz',
      language: 'en-IN',
      description: 'Crisp studio documentary tone'
    },
    {
      id: 'aiawaaz-meera',
      name: 'Meera (Warm)',
      engine: 'aiawaaz',
      language: 'hi-IN',
      description: 'Expressive bilingual storyteller'
    },
    {
      id: 'local-kokoro',
      name: 'Kokoro Local GPU',
      engine: 'local-gpu',
      language: 'en-US',
      description: 'Zero-latency local TTS'
    }
  ],
  jobs: [
    {
      id: 'nar-1',
      title: 'Episode 14 Cold Open',
      script: 'At 02:14 UTC, every edge router stopped answering BGP keepalives.',
      format: 'reels',
      engine: 'aiawaaz',
      voiceId: 'aiawaaz-arjun',
      voiceName: 'Arjun (Narrative)',
      expression: 0.65,
      pauseMs: 280,
      status: 'done',
      outputPath: 'D:\\CodingSaint\\audio\\ep14-cold-open.wav',
      durationSec: 6.4,
      createdAt: now - 40 * min
    }
  ],
  pronunciations: [
    { term: 'kubectl', spoken: 'kube-control', language: 'en', kind: 'technical' },
    { term: 'PostgreSQL', spoken: 'post-gres-Q-L', language: 'en', kind: 'technical' }
  ],
  outputDir: 'D:\\CodingSaint\\audio',
  expandRupees: true,
  localEngineAvailable: true,
  aiawaazConnected: true
}

const MOCK_BRAIN_NOTES: Record<string, { meta: BrainNoteSummary; content: string }> = {
  'AGENTS.md': {
    meta: {
      relativePath: 'AGENTS.md',
      title: 'AGENTS.md',
      category: 'core',
      updatedAt: now - 15 * min,
      sizeBytes: 1420
    },
    content: `# Shared Agent Roster & Conventions\n\nAll local CLI agents read this vault via \`--add-dir\`.\n\n- **@ada** — Staff Architect\n- **@codey** — Implementer\n- **@nova** — Explorer & UI Craftsperson\n- **@ollie** — Reviewer`
  },
  'POLICY.md': {
    meta: {
      relativePath: 'POLICY.md',
      title: 'POLICY.md',
      category: 'core',
      updatedAt: now - 60 * min,
      sizeBytes: 980
    },
    content: `# Workspace Policy\n\n- No API keys stored in repo.\n- Atomic writes for all local state stores.`
  },
  'journals/2026-11-29.md': {
    meta: {
      relativePath: 'journals/2026-11-29.md',
      title: '2026-11-29 Daily Studio Log',
      category: 'journal',
      updatedAt: now - 5 * min,
      sizeBytes: 1180
    },
    content: `# Daily Studio Log — 2026-11-29\n\n- Shipped murmur v2 Pure Neutral Dark & Light Glass UI.\n- Built native PostPilot, Production Desk, Narration Studio, and MCP Hub modules.`
  }
}

let idCounter = 1000
const nextId = (prefix: string): string =>
  `${prefix}-${++idCounter}-${Math.random().toString(36).slice(2, 6)}`

export function createMockApi(): MurmurApi {
  let runtimes: RuntimeInfo[] = structuredClone(INITIAL_RUNTIMES)
  let agents: Agent[] = structuredClone(INITIAL_AGENTS)
  let conversations: Conversation[] = structuredClone(INITIAL_CONVERSATIONS)
  const messagesByConv: Record<string, Message[]> = structuredClone(INITIAL_MESSAGES)
  const logsByMessage: Record<string, string[]> = structuredClone(INITIAL_LOGS)
  const presence: Record<string, AgentPresence> = {}
  for (const a of agents) presence[a.id] = 'idle'

  let mcpServer: McpHubServerStatus = structuredClone(INITIAL_MCP_SERVER)
  let mcpConnections: McpConnection[] = structuredClone(INITIAL_MCP_CONNECTIONS)
  let postPilot: PostPilotState = structuredClone(INITIAL_POSTPILOT)
  let production: ProductionState = structuredClone(INITIAL_PRODUCTION)
  let narration: NarrationState = structuredClone(INITIAL_NARRATION)

  let settings: Settings = {
    defaultWorkspace: 'D:\\CodingSaint\\murmur',
    memoryDir: 'D:\\CodingSaint\\murmur\\docs',
    contextMessages: 20,
    timeoutMinutes: 30,
    theme: 'dark',
    flockIntensity: 0.75,
    sendOnEnter: true,
    onboarded: true
  }

  const listeners = new Set<(e: MurmurEvent) => void>()
  const activeTimers = new Map<string, number[]>()

  const emit = (event: MurmurEvent): void => {
    listeners.forEach((fn) => fn(event))
  }

  const setPresence = (agentId: string, state: AgentPresence, conversationId?: string): void => {
    presence[agentId] = state
    emit({ type: 'agent.presence', agentId, presence: state, conversationId })
  }

  const pushLog = (
    messageId: string,
    line: string,
    stream: 'stdout' | 'stderr' | 'system'
  ): void => {
    if (!logsByMessage[messageId]) logsByMessage[messageId] = []
    logsByMessage[messageId].push(`[${stream}] ${line}`)
    emit({ type: 'run.log', messageId, line, stream })
  }

  const simulateAgentRun = (
    conv: Conversation,
    msg: Message,
    userPrompt: string,
    delayOffsetMs = 0
  ): void => {
    const agent = agents.find((a) => a.id === msg.agentId)
    if (!agent) return
    const runtime = runtimes.find((r) => r.id === agent.runtimeId)
    const timers: number[] = []
    activeTimers.set(msg.id, timers)

    const schedule = (ms: number, fn: () => void): void => {
      const id = window.setTimeout(fn, ms + delayOffsetMs)
      timers.push(id)
    }

    schedule(80, () => {
      msg.status = 'streaming'
      msg.startedAt = Date.now()
      msg.command = `${runtime?.executables[0] ?? 'cli'} --model ${agent.model ?? 'default'}`
      setPresence(agent.id, 'thinking', conv.id)
      emit({ type: 'message.upserted', message: structuredClone(msg) })
      pushLog(msg.id, `$ ${msg.command}`, 'system')
    })

    const toolId = nextId('tool')
    schedule(520, () => {
      setPresence(agent.id, 'working', conv.id)
      const tool: ToolCall = {
        id: toolId,
        name: agent.runtimeId === 'codex' ? 'command_execution' : 'Read',
        kind: agent.runtimeId === 'codex' ? 'shell' : 'read',
        title: agent.runtimeId === 'codex' ? 'Run tests' : 'Read schema.sql',
        input: agent.runtimeId === 'codex' ? 'npm test' : '{"path":"db/schema.sql"}',
        status: 'running',
        startedAt: Date.now()
      }
      msg.tools = [...msg.tools, tool]
      emit({ type: 'message.tool', conversationId: conv.id, messageId: msg.id, tool })
      pushLog(msg.id, `Running ${tool.title}...`, 'stdout')
    })

    schedule(1200, () => {
      const doneTool: ToolCall = {
        ...msg.tools[msg.tools.length - 1],
        status: 'done',
        output: '✓ Completed with 0 issues',
        finishedAt: Date.now()
      }
      msg.tools = msg.tools.map((t) => (t.id === toolId ? doneTool : t))
      emit({ type: 'message.tool', conversationId: conv.id, messageId: msg.id, tool: doneTool })
      pushLog(msg.id, `✓ ${doneTool.title} passed`, 'stdout')
    })

    const reply = `Here is a concise analysis from **${agent.name}** (${runtime?.name ?? agent.runtimeId}) for:\n> ${userPrompt.slice(0, 120)}\n\n- Verified local workspace state\n- Zero blocking locks detected\n\n\`\`\`ts\nexport const verified = true\n\`\`\``
    const chunks = reply.match(/.{1,24}/gs) ?? [reply]
    chunks.forEach((chunk, idx) => {
      schedule(1400 + idx * 45, () => {
        msg.text += chunk
        emit({ type: 'message.delta', conversationId: conv.id, messageId: msg.id, text: chunk })
      })
    })

    schedule(1550 + chunks.length * 45, () => {
      msg.status = 'done'
      msg.finishedAt = Date.now()
      msg.usage = { inputTokens: 920, outputTokens: 140, costUsd: 0.0028 }
      setPresence(agent.id, 'idle', conv.id)
      emit({ type: 'message.upserted', message: structuredClone(msg) })
      conv.updatedAt = Date.now()
      conv.lastMessagePreview = `${agent.name}: ${msg.text.replace(/\s+/g, ' ').slice(0, 68)}`
      emit({ type: 'conversation.upserted', conversation: structuredClone(conv) })
      activeTimers.delete(msg.id)
    })
  }

  return {
    async getAppInfo() {
      return {
        version: '2.0.0-preview',
        platform: 'win32',
        userDataDir: 'C:\\Users\\dev\\AppData\\Roaming\\murmur',
        homeDir: 'C:\\Users\\dev'
      }
    },
    async openExternal(url) {
      window.open(url, '_blank', 'noopener')
    },
    async revealPath() {},
    async pickDirectory(defaultPath) {
      return defaultPath || settings.defaultWorkspace
    },
    async pickFile() {
      return 'D:\\CodingSaint\\sample-video.mp4'
    },
    async windowControl() {},

    async listRuntimes() {
      return structuredClone(runtimes)
    },
    async rescanRuntimes() {
      emit({ type: 'runtimes.changed', runtimes: structuredClone(runtimes) })
      return structuredClone(runtimes)
    },
    async saveCustomRuntime(def: RuntimeDefinition) {
      const info: RuntimeInfo = {
        ...def,
        status: { id: def.id, detected: true, executablePath: def.executables[0] }
      }
      const idx = runtimes.findIndex((r) => r.id === def.id)
      if (idx === -1) runtimes.push(info)
      else runtimes[idx] = info
      emit({ type: 'runtimes.changed', runtimes: structuredClone(runtimes) })
      return structuredClone(runtimes)
    },
    async deleteCustomRuntime(id: string) {
      runtimes = runtimes.filter((r) => r.id !== id)
      emit({ type: 'runtimes.changed', runtimes: structuredClone(runtimes) })
      return structuredClone(runtimes)
    },

    async listAgents() {
      return structuredClone(agents)
    },
    async createAgent(draft: AgentDraft) {
      const created: Agent = {
        ...draft,
        id: nextId('agent'),
        createdAt: Date.now(),
        updatedAt: Date.now()
      }
      agents = [...agents, created]
      presence[created.id] = 'idle'
      emit({ type: 'agents.changed', agents: structuredClone(agents) })
      return structuredClone(created)
    },
    async updateAgent(id: string, patch: Partial<AgentDraft>) {
      agents = agents.map((a) => (a.id === id ? { ...a, ...patch, updatedAt: Date.now() } : a))
      emit({ type: 'agents.changed', agents: structuredClone(agents) })
      const found = agents.find((a) => a.id === id)!
      return structuredClone(found)
    },
    async deleteAgent(id: string) {
      agents = agents.filter((a) => a.id !== id)
      emit({ type: 'agents.changed', agents: structuredClone(agents) })
    },
    async getPresence() {
      return structuredClone(presence)
    },

    async listConversations() {
      return structuredClone(conversations)
    },
    async createConversation(draft: ConversationDraft) {
      const conv: Conversation = {
        id: nextId('conv'),
        title: draft.title,
        kind: draft.kind,
        agentIds: draft.agentIds,
        strategy: draft.strategy,
        workspace: draft.workspace,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        unread: 0
      }
      conversations = [conv, ...conversations]
      messagesByConv[conv.id] = []
      emit({ type: 'conversation.upserted', conversation: structuredClone(conv) })
      return structuredClone(conv)
    },
    async updateConversation(id: string, patch: Partial<Conversation>) {
      conversations = conversations.map((c) => (c.id === id ? { ...c, ...patch } : c))
      const found = conversations.find((c) => c.id === id)!
      emit({ type: 'conversation.upserted', conversation: structuredClone(found) })
      return structuredClone(found)
    },
    async deleteConversation(id: string) {
      conversations = conversations.filter((c) => c.id !== id)
      delete messagesByConv[id]
      emit({ type: 'conversation.deleted', conversationId: id })
    },
    async listMessages(conversationId: string) {
      return structuredClone(messagesByConv[conversationId] ?? [])
    },
    async markRead(conversationId: string) {
      const conv = conversations.find((c) => c.id === conversationId)
      if (conv) {
        conv.unread = 0
        emit({ type: 'conversation.upserted', conversation: structuredClone(conv) })
      }
    },

    async sendMessage(input: SendMessageInput) {
      const conv = conversations.find((c) => c.id === input.conversationId)
      if (!conv) throw new Error('Conversation not found')
      const list = messagesByConv[conv.id] ?? (messagesByConv[conv.id] = [])

      const userMessage: Message = {
        id: nextId('msg'),
        conversationId: conv.id,
        role: 'user',
        text: input.text,
        tools: [],
        status: 'done',
        createdAt: Date.now(),
        mentions: extractMentions(input.text, agents)
      }
      list.push(userMessage)
      emit({ type: 'message.upserted', message: structuredClone(userMessage) })

      let targets = input.targetAgentIds?.length ? input.targetAgentIds : []
      if (targets.length === 0) {
        if (conv.kind === 'direct') {
          targets = conv.agentIds.slice(0, 1)
        } else if (conv.strategy === 'council' || conv.strategy === 'relay') {
          targets = conv.agentIds.slice(0, 2)
        } else {
          const mentioned = extractMentions(input.text, agents).filter((id) =>
            conv.agentIds.includes(id)
          )
          targets = mentioned.length ? mentioned : conv.agentIds.slice(0, 1)
        }
      }

      const agentMessages: Message[] = targets.map((agentId) => {
        const msg: Message = {
          id: nextId('msg'),
          conversationId: conv.id,
          role: 'agent',
          agentId,
          text: '',
          tools: [],
          status: 'queued',
          createdAt: Date.now()
        }
        list.push(msg)
        emit({ type: 'message.upserted', message: structuredClone(msg) })
        return msg
      })

      agentMessages.forEach((m, idx) => {
        const delay = conv.strategy === 'relay' ? idx * 2400 : idx * 180
        simulateAgentRun(conv, m, input.text, delay)
      })

      return {
        userMessage: structuredClone(userMessage),
        agentMessages: structuredClone(agentMessages)
      }
    },

    async handoff(input: HandoffInput) {
      const conv = conversations.find((c) => c.id === input.conversationId)
      if (!conv) throw new Error('Conversation not found')
      const list = messagesByConv[conv.id] ?? (messagesByConv[conv.id] = [])
      const fromMsg = list.find((m) => m.id === input.fromMessageId)
      const msg: Message = {
        id: nextId('msg'),
        conversationId: conv.id,
        role: 'agent',
        agentId: input.toAgentId,
        text: '',
        tools: [],
        status: 'queued',
        handoffFrom: { agentId: fromMsg?.agentId ?? '', messageId: input.fromMessageId },
        createdAt: Date.now()
      }
      list.push(msg)
      emit({ type: 'message.upserted', message: structuredClone(msg) })
      simulateAgentRun(conv, msg, input.note || 'Continue handoff task')
      return structuredClone(msg)
    },

    async cancelRun(messageId: string) {
      const timers = activeTimers.get(messageId)
      if (timers) {
        timers.forEach((t) => window.clearTimeout(t))
        activeTimers.delete(messageId)
      }
      for (const list of Object.values(messagesByConv)) {
        const msg = list.find((m) => m.id === messageId)
        if (msg) {
          msg.status = 'cancelled'
          msg.finishedAt = Date.now()
          if (msg.agentId) setPresence(msg.agentId, 'idle', msg.conversationId)
          emit({ type: 'message.upserted', message: structuredClone(msg) })
          break
        }
      }
    },

    async retry(messageId: string) {
      for (const conv of conversations) {
        const list = messagesByConv[conv.id] ?? []
        const msg = list.find((m) => m.id === messageId)
        if (msg) {
          msg.text = ''
          msg.tools = []
          msg.error = undefined
          msg.status = 'queued'
          emit({ type: 'message.upserted', message: structuredClone(msg) })
          simulateAgentRun(conv, msg, 'Retry previous request')
          return structuredClone(msg)
        }
      }
      throw new Error('Message not found')
    },

    async getRunLog(messageId: string) {
      return structuredClone(logsByMessage[messageId] ?? [])
    },

    async getSettings() {
      return structuredClone(settings)
    },
    async narConnectLocalStudio() {
      throw new Error('Open the desktop app to connect a local Voice Studio.')
    },
    async transcribeVoice() {
      throw new Error('Open the desktop app to use local microphone dictation.')
    },
    async speakReply() {
      throw new Error(
        'Open the desktop app and connect your local Voice Studio to hear trained-voice replies.'
      )
    },
    async customizeMascot(request: string) {
      const command = parseMascotRequest(request)
      if (!command) return { handled: false }
      if (command.kind === 'help') return { handled: true, message: MASCOT_HELP }
      if (command.kind === 'gif')
        return {
          handled: true,
          message:
            'Open the desktop app to choose a local GIF. Your current companion is unchanged.'
        }
      settings = { ...settings, mascot: command.mascot }
      emit({ type: 'settings.changed', settings: structuredClone(settings) })
      return {
        handled: true,
        settings: structuredClone(settings),
        message: `${command.mascot[0].toUpperCase()}${command.mascot.slice(1)} is your companion now.`
      }
    },
    async updateSettings(patch: Partial<Settings>) {
      settings = { ...settings, ...patch }
      return structuredClone(settings)
    },

    // ── MCP Hub ──
    async mcpGetState() {
      return { server: structuredClone(mcpServer), connections: structuredClone(mcpConnections) }
    },
    async mcpSaveConnection(draft) {
      const saved: McpConnection = {
        ...draft,
        id: draft.id || nextId('mcp'),
        status: 'disconnected',
        tools: [],
        updatedAt: Date.now()
      }
      const idx = mcpConnections.findIndex((c) => c.id === saved.id)
      if (idx === -1) mcpConnections = [...mcpConnections, saved]
      else mcpConnections[idx] = saved
      emit({
        type: 'mcp.changed',
        server: structuredClone(mcpServer),
        connections: structuredClone(mcpConnections)
      })
      return structuredClone(saved)
    },
    async mcpDeleteConnection(id) {
      mcpConnections = mcpConnections.filter((c) => c.id !== id)
      emit({
        type: 'mcp.changed',
        server: structuredClone(mcpServer),
        connections: structuredClone(mcpConnections)
      })
    },
    async mcpTestConnection(id) {
      mcpConnections = mcpConnections.map((c) =>
        c.id === id ? { ...c, status: 'connected', lastError: undefined, updatedAt: Date.now() } : c
      )
      emit({
        type: 'mcp.changed',
        server: structuredClone(mcpServer),
        connections: structuredClone(mcpConnections)
      })
      return structuredClone(mcpConnections.find((c) => c.id === id)!)
    },
    async mcpCallTool(_serverId, toolName, args) {
      return { ok: true, tool: toolName, args, mock: true }
    },
    async mcpToggleServer(enabled, port) {
      mcpServer = {
        ...mcpServer,
        running: enabled,
        port: port ?? mcpServer.port,
        endpoint: `http://127.0.0.1:${port ?? mcpServer.port}/mcp`
      }
      emit({
        type: 'mcp.changed',
        server: structuredClone(mcpServer),
        connections: structuredClone(mcpConnections)
      })
      return structuredClone(mcpServer)
    },

    // ── PostPilot ──
    async ppGetState() {
      return structuredClone(postPilot)
    },
    async ppSaveProfile(profile) {
      const id = profile.id || nextId('prof')
      const next = {
        id,
        name: profile.name,
        color: profile.color || '#818cf8',
        createdAt: profile.createdAt || Date.now()
      }
      const idx = postPilot.profiles.findIndex((p) => p.id === id)
      if (idx === -1) postPilot.profiles.push(next)
      else postPilot.profiles[idx] = next
      emit({ type: 'postpilot.changed', state: structuredClone(postPilot) })
      return structuredClone(postPilot)
    },
    async ppDeleteProfile(id) {
      postPilot.profiles = postPilot.profiles.filter((p) => p.id !== id)
      emit({ type: 'postpilot.changed', state: structuredClone(postPilot) })
      return structuredClone(postPilot)
    },
    async ppSaveAccount(account) {
      const id = account.id || nextId('acc')
      const next = {
        id,
        profileId: account.profileId,
        platform: account.platform,
        handle: account.handle,
        displayName: account.displayName || account.handle,
        connected: account.connected ?? true,
        lastCheckedAt: Date.now()
      }
      const idx = postPilot.accounts.findIndex((a) => a.id === id)
      if (idx === -1) postPilot.accounts.push(next)
      else postPilot.accounts[idx] = next
      emit({ type: 'postpilot.changed', state: structuredClone(postPilot) })
      return structuredClone(postPilot)
    },
    async ppDeleteAccount(id) {
      postPilot.accounts = postPilot.accounts.filter((a) => a.id !== id)
      emit({ type: 'postpilot.changed', state: structuredClone(postPilot) })
      return structuredClone(postPilot)
    },
    async ppSchedulePost(input) {
      const post: PostPilotPost = {
        id: nextId('pp'),
        profileId: input.profileId,
        title: input.title,
        caption: input.caption,
        videoPath: input.videoPath,
        thumbnailPath: input.thumbnailPath,
        srtPath: input.srtPath,
        publishAt: input.publishAt,
        targets: input.targets.map((t) => ({ ...t, status: 'scheduled' })),
        createdAt: Date.now(),
        updatedAt: Date.now()
      }
      postPilot.posts = [post, ...postPilot.posts]
      emit({ type: 'postpilot.changed', state: structuredClone(postPilot) })
      return structuredClone(post)
    },
    async ppUpdatePost(id, patch) {
      postPilot.posts = postPilot.posts.map((p) =>
        p.id === id ? { ...p, ...patch, updatedAt: Date.now() } : p
      )
      emit({ type: 'postpilot.changed', state: structuredClone(postPilot) })
      return structuredClone(postPilot)
    },
    async ppPostAction(id, action) {
      if (action === 'delete') {
        postPilot.posts = postPilot.posts.filter((p) => p.id !== id)
      } else {
        postPilot.posts = postPilot.posts.map((p) => {
          if (p.id !== id) return p
          const status =
            action === 'cancel'
              ? 'cancelled'
              : action === 'post-now' || action === 'mark-published'
                ? 'published'
                : 'scheduled'
          return { ...p, targets: p.targets.map((t) => ({ ...t, status })), updatedAt: Date.now() }
        })
      }
      emit({ type: 'postpilot.changed', state: structuredClone(postPilot) })
      return structuredClone(postPilot)
    },
    async ppUpdateSettings(patch) {
      postPilot.settings = { ...postPilot.settings, ...patch }
      emit({ type: 'postpilot.changed', state: structuredClone(postPilot) })
      return structuredClone(postPilot)
    },

    // ── Production Desk ──
    async prodGetState() {
      return structuredClone(production)
    },
    async prodSaveChannel(channel) {
      const idx = production.channels.findIndex((c) => c.id === channel.id)
      if (idx === -1) production.channels.push(channel)
      else production.channels[idx] = channel
      emit({ type: 'production.changed', state: structuredClone(production) })
      return structuredClone(production)
    },
    async prodDeleteChannel(id) {
      production.channels = production.channels.filter((c) => c.id !== id)
      emit({ type: 'production.changed', state: structuredClone(production) })
      return structuredClone(production)
    },
    async prodSubmitScript(script) {
      const job: ProductionJob = {
        id: nextId('prod'),
        scriptId: script.id,
        channelId: script.channelId,
        title: script.title,
        preset: script.preset,
        status: script.hold ? 'held' : 'queued',
        steps: {
          script: 'done',
          voice: 'pending',
          visuals: 'pending',
          render: 'pending',
          schedule: 'pending'
        },
        logs: ['[script] Submitted to queue'],
        createdAt: Date.now(),
        updatedAt: Date.now()
      }
      production.jobs = [job, ...production.jobs]
      emit({ type: 'production.changed', state: structuredClone(production) })
      return structuredClone(job)
    },
    async prodJobAction(id, action) {
      if (action === 'delete') {
        production.jobs = production.jobs.filter((j) => j.id !== id)
      } else {
        production.jobs = production.jobs.map((j) =>
          j.id === id
            ? {
                ...j,
                status: 'completed',
                steps: {
                  script: 'done',
                  voice: 'done',
                  visuals: 'done',
                  render: 'done',
                  schedule: 'done'
                },
                updatedAt: Date.now()
              }
            : j
        )
      }
      emit({ type: 'production.changed', state: structuredClone(production) })
      return structuredClone(production)
    },
    async prodScanFolders() {
      emit({ type: 'production.changed', state: structuredClone(production) })
      return structuredClone(production)
    },

    // ── Narration Studio ──
    async narGetState() {
      return structuredClone(narration)
    },
    async narRefreshVoices() {
      emit({ type: 'narration.changed', state: structuredClone(narration) })
      return structuredClone(narration)
    },
    async narGenerate(input) {
      const voice = narration.voices.find((v) => v.id === input.voiceId)
      const job: NarrationJob = {
        id: nextId('nar'),
        title: input.title,
        script: input.script,
        format: input.format,
        engine: input.engine,
        voiceId: input.voiceId,
        voiceName: voice?.name ?? input.voiceId,
        expression: input.expression,
        pauseMs: input.pauseMs,
        status: 'done',
        outputPath: `${narration.outputDir}\\${input.title.toLowerCase().replace(/\s+/g, '-')}.wav`,
        durationSec: Math.max(2, Math.round(input.script.split(/\s+/).length * 0.42 * 10) / 10),
        createdAt: Date.now()
      }
      narration.jobs = [job, ...narration.jobs]
      emit({ type: 'narration.changed', state: structuredClone(narration) })
      return structuredClone(job)
    },
    async narDeleteJob(id) {
      narration.jobs = narration.jobs.filter((j) => j.id !== id)
      emit({ type: 'narration.changed', state: structuredClone(narration) })
      return structuredClone(narration)
    },
    async narSavePronunciations(items, expandRupees) {
      narration.pronunciations = items
      if (expandRupees !== undefined) narration.expandRupees = expandRupees
      emit({ type: 'narration.changed', state: structuredClone(narration) })
      return structuredClone(narration)
    },
    async narSetOutputDir(dir) {
      narration.outputDir = dir
      emit({ type: 'narration.changed', state: structuredClone(narration) })
      return structuredClone(narration)
    },

    // ── Shared Brain ──
    async getBrainSummary(): Promise<BrainSummary> {
      const notes = Object.values(MOCK_BRAIN_NOTES).map((n) => n.meta)
      return {
        configured: Boolean(settings.memoryDir),
        accessible: Boolean(settings.memoryDir),
        rootDir: settings.memoryDir,
        hasAgentsMd: true,
        hasPolicyMd: true,
        hasJournalTool: true,
        noteCount: notes.length,
        recentNotes: notes
      }
    },
    async readBrainNote(relativePath: string) {
      const found = MOCK_BRAIN_NOTES[relativePath]
      return { relativePath, content: found?.content ?? '# Note not found' }
    },

    // ── Git Worktree Isolation ──
    async worktreeDiff() {
      return { files: ['schema.sql'], diff: '+ALTER TABLE users ADD COLUMN role TEXT;' }
    },
    async worktreeMerge() {
      return { ok: true, message: 'Merged branch cleanly (preview mode).' }
    },
    async worktreeDiscard() {},

    // ── Mobile Remote Control ──
    async remoteGetStatus(): Promise<RemoteControlStatus> {
      return {
        running: false,
        protocol: 'https',
        host: '192.168.1.42',
        port: 0,
        url: '',
        qrDataUrl: '',
        pairingCode: '',
        pendingRequests: [],
        devices: []
      }
    },
    async remoteStart(): Promise<RemoteControlStatus> {
      return {
        running: true,
        protocol: 'https',
        host: '192.168.1.42',
        port: 47821,
        url: 'https://192.168.1.42:47821/?pair=preview',
        qrDataUrl: '',
        pairingCode: '4829',
        pendingRequests: [],
        devices: []
      }
    },
    async remoteStop(): Promise<RemoteControlStatus> {
      return {
        running: false,
        protocol: 'https',
        host: '192.168.1.42',
        port: 0,
        url: '',
        qrDataUrl: '',
        pairingCode: '',
        pendingRequests: [],
        devices: []
      }
    },
    async remoteApprove(): Promise<RemoteControlStatus> {
      return {
        running: true,
        protocol: 'https',
        host: '192.168.1.42',
        port: 47821,
        url: 'https://192.168.1.42:47821/?pair=preview',
        qrDataUrl: '',
        pairingCode: '4829',
        pendingRequests: [],
        devices: []
      }
    },
    async remoteDeny(): Promise<RemoteControlStatus> {
      return {
        running: true,
        protocol: 'https',
        host: '192.168.1.42',
        port: 47821,
        url: 'https://192.168.1.42:47821/?pair=preview',
        qrDataUrl: '',
        pairingCode: '4829',
        pendingRequests: [],
        devices: []
      }
    },
    async remoteDisconnect(): Promise<RemoteControlStatus> {
      return {
        running: true,
        protocol: 'https',
        host: '192.168.1.42',
        port: 47821,
        url: 'https://192.168.1.42:47821/?pair=preview',
        qrDataUrl: '',
        pairingCode: '4829',
        pendingRequests: [],
        devices: []
      }
    },
    async remoteRotateQr(): Promise<RemoteControlStatus> {
      return {
        running: true,
        protocol: 'https',
        host: '192.168.1.42',
        port: 47821,
        url: 'https://192.168.1.42:47821/?pair=preview2',
        qrDataUrl: '',
        pairingCode: '7314',
        pendingRequests: [],
        devices: []
      }
    },

    onEvent(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    }
  }
}
