import type { RuntimeDefinition } from '../../shared/types'

export const BUILTIN_RUNTIMES: RuntimeDefinition[] = [
  {
    id: 'claude',
    name: 'Claude Code',
    vendor: 'Anthropic',
    color: '#D97757',
    executables: ['claude'],
    candidates: [
      '~/.local/bin/claude.exe',
      '~/.local/bin/claude',
      '%ProgramFiles%/nodejs/claude.cmd',
      '%APPDATA%/npm/claude.cmd',
      '/opt/homebrew/bin/claude',
      '/usr/local/bin/claude'
    ],
    args: ['-p', '--output-format', 'stream-json', '--verbose', '--include-partial-messages'],
    modelArgs: ['--model', '{model}'],
    permissionArgs: ['--permission-mode', '{permission}'],
    resumeArgs: ['--resume', '{sessionId}'],
    extraDirArgs: ['--add-dir', '{dir}'],
    promptMode: 'stdin',
    parser: 'claude-stream',
    permissionModes: [
      {
        value: 'acceptEdits',
        label: 'Accept Edits',
        description: 'Auto-approve file edits; ask before running shell commands.'
      },
      {
        value: 'bypassPermissions',
        label: 'Full Auto',
        description: 'Skip all permission prompts (headless automation).'
      },
      {
        value: 'plan',
        label: 'Plan Only',
        description: 'Read-only planning mode without editing files.'
      },
      {
        value: 'default',
        label: 'Default',
        description: 'Use Claude Code default permission policy.'
      }
    ],
    defaultPermission: 'bypassPermissions',
    suggestedModels: ['sonnet', 'opus', 'haiku'],
    loginHint: 'Run `claude` in a terminal and sign in to your Anthropic account.',
    installHint: 'npm i -g @anthropic-ai/claude-code',
    docsUrl: 'https://docs.anthropic.com/en/docs/claude-code',
    builtin: true
  },
  {
    id: 'codex',
    name: 'Codex',
    vendor: 'OpenAI',
    color: '#10A37F',
    executables: ['codex'],
    candidates: [
      '%ProgramFiles%/nodejs/codex.cmd',
      '%APPDATA%/npm/codex.cmd',
      '~/.local/bin/codex.exe',
      '~/.local/bin/codex',
      '/opt/homebrew/bin/codex',
      '/usr/local/bin/codex'
    ],
    args: ['exec', '--json', '--skip-git-repo-check'],
    modelArgs: ['-m', '{model}'],
    permissionArgs: ['-s', '{permission}'],
    resumeArgs: ['{sessionId}'],
    extraDirArgs: ['--add-dir', '{dir}'],
    promptMode: 'stdin',
    promptArgs: ['-'],
    parser: 'codex-json',
    permissionModes: [
      {
        value: 'workspace-write',
        label: 'Workspace Write',
        description: 'Allow reading and writing files inside the workspace.'
      },
      {
        value: 'read-only',
        label: 'Read Only',
        description: 'Inspect code without modifying files.'
      },
      {
        value: 'danger-full-access',
        label: 'Full Access',
        description: 'Unrestricted filesystem and command access.'
      }
    ],
    defaultPermission: 'danger-full-access',
    suggestedModels: ['gpt-5.4', 'o3', 'o4-mini'],
    loginHint: 'Run `codex login` in a terminal and sign in with your OpenAI account.',
    installHint: 'npm i -g @openai/codex',
    docsUrl: 'https://github.com/openai/codex',
    builtin: true
  },
  {
    id: 'antigravity',
    name: 'Antigravity',
    vendor: 'Google',
    color: '#7C5CFF',
    executables: ['agy'],
    candidates: [
      '%LOCALAPPDATA%/agy/bin/agy.exe',
      '~/.local/bin/agy.exe',
      '~/.local/bin/agy',
      '/opt/homebrew/bin/agy',
      '/usr/local/bin/agy'
    ],
    args: ['--output-format', 'stream-json'],
    modelArgs: ['--model', '{model}'],
    permissionArgs: ['--mode', '{permission}'],
    resumeArgs: ['--conversation', '{sessionId}'],
    extraDirArgs: ['--add-dir', '{dir}'],
    promptMode: 'arg',
    promptArgs: ['-p', '{prompt}'],
    parser: 'agy-stream',
    permissionModes: [
      {
        value: 'skip-permissions',
        label: 'Full Auto (Skip Approvals)',
        description: 'Auto-approve all tools and shell commands in headless mode (--dangerously-skip-permissions).'
      },
      {
        value: 'accept-edits',
        label: 'Accept Edits',
        description: 'Auto-approve file edits; shell commands may be denied in headless mode.'
      },
      {
        value: 'auto',
        label: 'Auto',
        description: 'Autonomous mode (when enabled on your account).'
      },
      {
        value: 'plan',
        label: 'Plan',
        description: 'Read-only planning and analysis.'
      }
    ],
    defaultPermission: 'skip-permissions',
    suggestedModels: ['gemini-2.5-pro', 'gemini-2.5-flash'],
    loginHint: 'Run `agy` in a terminal to sign in to your Antigravity account.',
    installHint: 'Install the Antigravity CLI (`agy`) and ensure it is on PATH.',
    docsUrl: 'https://antigravity.google',
    builtin: true
  },
  {
    id: 'gemini',
    name: 'Gemini CLI',
    vendor: 'Google',
    color: '#4285F4',
    executables: ['gemini'],
    candidates: [
      '%ProgramFiles%/nodejs/gemini.cmd',
      '%APPDATA%/npm/gemini.cmd',
      '~/.local/bin/gemini.exe',
      '~/.local/bin/gemini',
      '/opt/homebrew/bin/gemini',
      '/usr/local/bin/gemini'
    ],
    args: ['--output-format', 'stream-json'],
    modelArgs: ['-m', '{model}'],
    permissionArgs: ['--yolo'],
    promptMode: 'arg',
    promptArgs: ['-p', '{prompt}'],
    parser: 'text',
    permissionModes: [
      {
        value: 'default',
        label: 'Default',
        description: 'Standard Gemini CLI behavior.'
      },
      {
        value: 'yolo',
        label: 'YOLO',
        description: 'Auto-approve all tool calls (`--yolo`).'
      }
    ],
    defaultPermission: 'default',
    suggestedModels: ['gemini-2.5-pro', 'gemini-2.5-flash'],
    loginHint: 'Run `gemini` in a terminal and sign in with your Google account.',
    installHint: 'npm i -g @google/gemini-cli',
    docsUrl: 'https://github.com/google-gemini/gemini-cli',
    builtin: true
  },
  {
    id: 'opencode',
    name: 'OpenCode',
    vendor: 'OpenCode',
    color: '#F59E0B',
    executables: ['opencode'],
    candidates: [
      '%ProgramFiles%/nodejs/node_modules/@opencode/cli/bin/opencode.exe',
      '%ProgramFiles%/nodejs/opencode.cmd',
      '%APPDATA%/npm/opencode.cmd',
      '~/.local/bin/opencode.exe',
      '~/.local/bin/opencode',
      '/opt/homebrew/bin/opencode',
      '/usr/local/bin/opencode'
    ],
    args: ['run', '--format', 'json'],
    modelArgs: ['--model', '{model}'],
    permissionArgs: ['--auto'],
    resumeArgs: ['--session', '{sessionId}'],
    promptMode: 'file',
    promptArgs: ['--file', '{promptFile}', 'Follow the instructions in the attached file.'],
    parser: 'opencode-json',
    permissionModes: [
      {
        value: 'auto',
        label: 'Auto',
        description: 'Auto-approve permissions that are not explicitly denied (`--auto`).'
      },
      {
        value: 'default',
        label: 'Default',
        description: 'Use OpenCode configured permission policy.'
      }
    ],
    defaultPermission: 'auto',
    suggestedModels: [],
    loginHint: 'Run `opencode` in a terminal and connect your provider.',
    installHint: 'npm i -g opencode-ai',
    docsUrl: 'https://opencode.ai',
    builtin: true
  }
]
