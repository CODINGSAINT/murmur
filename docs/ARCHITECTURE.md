# Murmur — Architecture & Build Brief

> **MURMUR** — **M**ulti-agent **U**nified **R**elay, **M**emory & **U**niversal **R**untime.
> Your local AI crew + unified Content Studio + Shared Brain + MCP Hub in one pure-black glass desktop app.
> Talk to Claude Code, Codex, Antigravity, Gemini CLI and OpenCode like contacts in a messenger. Group them,
> hand work between them, watch them think — **zero API keys**, because Murmur drives the CLIs you're already logged into.

## Unified Architecture Pillars (v1 → v2)

1. **Pure Neutral Black + Glass UI**: `#050506` obsidian canvas, translucent glass panels, subtle monochrome murmuration backdrop (no blue/cosmos tint).
2. **Shared Brain Vault (`src/main/brain/`)**: Connects to a local Obsidian/Markdown vault (`AGENTS.md`, `coordination/POLICY.md`, `Brain/Agent Journals.md`, `tools/brain_journal.py`), injects shared rules & context into every agent turn, and provides an in-app Brain browser.
3. **Unified MCP Hub (Server + Client Abstraction)**:
   - **Murmur MCP Server**: One local MCP endpoint exposing tools for all built-in Studio modules (PostPilot, Production Desk, Narration Studio, Shared Brain, Agent Relay) so every CLI agent connects once.
   - **Murmur MCP Client Connections**: External MCP integrations (AI Awaaz, Canva, etc.) are authenticated once in Murmur and abstracted/shared across all native Studio modules and agents.
4. **Built-In Content Studio Modules** (absorbing standalone tools natively inside Murmur):
   - **PostPilot** (native Node engine + calendar/queue/OAuth/published-memory UI)
   - **Production Desk** (script folder watcher, FFmpeg/Playwright renderer, MP4 player, wired to Murmur MCP Hub & PostPilot)
   - **Narration Studio** (native Murmur UI + managed local Python/CUDA worker for Chatterbox/Whisper)

Stack: **Electron + electron-vite + React 19 + TypeScript**, packaged with **electron-builder**
(Windows NSIS `.exe`, macOS `.dmg`, Linux `.AppImage`/`.deb`), auto-update via `electron-updater`.

```
src/
  shared/      types.ts, ipc.ts           ← THE CONTRACT. Both sides import it. Don't break it silently.
  main/        Electron main process = the engine
    index.ts           window, tray, app lifecycle, IPC registration
    ipc.ts             registers every API_METHODS handler, pushes MurmurEvent on 'murmur:event'
    store/             JSON persistence in app.getPath('userData')/data (atomic writes, debounced)
    runtimes/          builtin.ts (definitions), resolver.ts (PATH/candidate detection, version probe),
                       custom.ts (<userData>/runtimes.yaml loader)
    parsers/           claude-stream.ts, codex-json.ts, agy-stream.ts, opencode-json.ts, text.ts
    engine/            orchestrator.ts (routing: direct/mention/council/relay/handoff),
                       prompt.ts (context assembly), runner.ts (spawn, stream, cancel, timeout),
                       errors.ts (auth / rate-limit / not-found classification)
    env.ts             login-shell PATH fix for macOS/Linux GUI launches
  preload/     index.ts exposes window.murmur (generic, generated from API_METHODS)
  renderer/    React UI
test/          vitest; fixtures/*.jsonl are REAL captured CLI outputs
```

## Engine (main process)

### Runtimes
Built-in runtime definitions (see `RuntimeDefinition` in `shared/types.ts`). Verified flags on this machine:

| id | executable | invocation (headless) | parser |
|---|---|---|---|
| `claude` | `claude` | `claude -p --output-format stream-json --verbose --include-partial-messages [--permission-mode X] [--model M] [--resume SID] [--add-dir D]` prompt on **stdin** | `claude-stream` |
| `codex` | `codex` | `codex exec --json --skip-git-repo-check [-s read-only\|workspace-write\|danger-full-access] [-m M] [--add-dir D] -` prompt on **stdin**; resume: `codex exec resume <SID> --json ... -` (verify with `codex exec resume --help`) | `codex-json` |
| `antigravity` | `agy` | `agy --output-format stream-json [--mode accept-edits\|auto\|plan] [--model M] [--conversation SID] [--add-dir D] -p <prompt>` (prompt as **arg**; if > 20k chars write to file and pass `-p "Read and follow the instructions in <file>"` with `--add-dir <dir>`) | `agy-stream` |
| `gemini` | `gemini` | `gemini -p <prompt> --output-format stream-json [-m M] [--yolo]` (not installed here; keep definition, parser falls back to text if lines aren't JSON) | `text` or a `gemini-stream` if easy |
| `opencode` | `opencode` | `opencode run --format json [--model provider/model] [--session SID] [--auto] --file <promptFile> "Follow the instructions in the attached file."` | `opencode-json` |

Detection: configured path → known candidates (Windows: `~/.local/bin/*.exe`, `%ProgramFiles%/nodejs/*.cmd`,
`%APPDATA%/npm/*.cmd`, `%LOCALAPPDATA%/agy/bin/agy.exe`; macOS: `/opt/homebrew/bin`, `/usr/local/bin`, `~/.local/bin`;
Linux: `~/.local/bin`, `/usr/local/bin`) → PATH search. Probe `--version` with a 4s timeout.
Spawn with **cross-spawn** (handles `.cmd` shims on Windows), kill with **tree-kill**. Never use a shell string.

### Parsers → normalized events
Each parser is a pure, line-oriented state machine: `feed(line) → ParsedEvent[]`, `end() → ParsedEvent[]`.
Non-JSON lines (stderr noise, warnings) become `log` events, never crash. ParsedEvent:
`{type:'session', id}` · `{type:'text', delta}` · `{type:'thinking', delta}` · `{type:'tool', tool: ToolCall}` (upsert by id)
· `{type:'usage', usage}` · `{type:'result', text?, isError?, errorText?}` · `{type:'log', line}`.

Real samples in `test/fixtures/` (claude sample is an **auth-expired** run — great test for error classification):
- **claude**: `system/init` (session_id), `stream_event` with `content_block_delta` → `text_delta`/`thinking_delta` (when `--include-partial-messages`),
  `assistant` messages with `content[]` of `text` / `tool_use` (id, name, input), `user` messages with `tool_result` (tool_use_id, content, is_error),
  `result` (result, is_error, usage, total_cost_usd, session_id). Avoid double-emitting text: if partial deltas were seen for a message, ignore the full `text` block of that assistant message.
- **codex**: `thread.started` (thread_id), `turn.started`, `item.started|updated|completed` with item.type
  `agent_message` (text), `reasoning` (text), `command_execution` (command, aggregated_output, exit_code, status), `file_change` (changes[]), `mcp_tool_call`, `web_search`, `todo_list`; `turn.completed` (usage), `turn.failed`/`error`.
- **agy**: `init` (conversation_id), `step_update` with step_type `agent_response` (`text_delta`), `tool` (tool_name, tool_info.parameters, tool_info.output, state ACTIVE|DONE), `result` (status, response, usage).
- **opencode** `--format json`: emits JSON events per line (type `text`, `tool_use`, `step_finish`… inspect `opencode run --format json "say hi"` if unsure); fall back gracefully.

Tool kind normalization: Bash/run_command/command_execution/shell → `shell`; Read/view_file → `read`; Edit/MultiEdit/replace/file_change → `edit`;
Write/write_file → `write`; Grep/Glob/search → `search`; WebFetch/WebSearch/search_web → `web`; Task/subagent → `task`.
Title = the most human field (command, file path basename+dir, pattern, url).

### Conversation engine
- `sendMessage`: persist user message (parse `@handle` mentions), pick target agents:
  direct → the agent; group/mention → mentioned agents or first agent; council → all in parallel; relay → sequential, each sees prior replies.
  `targetAgentIds` overrides.
- One **agent message** per target, created immediately with status `queued` → `streaming` → `done|error|cancelled`.
- **Sessions**: store per (conversationId, agentId) `{ sessionId, lastSeenMessageId }`. If a native session exists and the runtime
  has `resumeArgs`, send only messages the agent hasn't seen (others' replies + new user text). Otherwise replay the last
  `settings.contextMessages` messages as a transcript. If a resume fails (non-zero quickly / "session not found"), retry once fresh.
- **Prompt assembly** (`prompt.ts`): persona header (name, instructions), "You are in Murmur, a group chat with the user and agents: @a (Claude Code), @b (Codex)…",
  optional shared-memory note (`settings.memoryDir`, also passed as `--add-dir`), transcript (each line `[@handle]: text`, tool summaries collapsed),
  then the new request. Keep under ~60k chars (trim oldest).
- **Handoff**: creates a system message "Handed off from @a to @b" + a new agent message for `toAgentId` whose prompt contains the source message's text,
  its tool summary, last 80 log lines, the original user request and the optional note. `handoffFrom` set on the message.
- Presence: `thinking` from spawn until first text/tool, `working` while streaming, back to `idle`; `error` on failure (auto-clears after 8s).
- Error classification from output: auth (`authenticat|oauth|log ?in|unauthorized|401`), rate-limit (`rate.?limit|usage limit|quota|429|hit your limit`),
  not-found (ENOENT), timeout. Attach `hint` (runtime.loginHint e.g. "Run `claude` in a terminal and sign in").
- Timeout: `settings.timeoutMinutes` (default 30). Cancellation kills the process tree.
- Persist streaming text debounced (≤ 1 write / 500ms per conversation); always persist final state. Keep run logs in `data/logs/<messageId>.log`.
- Seed on first run: one agent per **detected** runtime with a nice persona (e.g. "Ada" ◆ Claude Code — architect;
  "Codey" Codex — implementer; "Nova" Antigravity — explorer; "Gem" Gemini; "Ollie" OpenCode) and a "Welcome" group conversation.

### Desktop shell
Frameless window (`titleBarStyle: 'hidden'`, `titleBarOverlay` on Windows/Linux with dark colors; traffic lights on mac), min 960×640,
background `#07080c`, `show: false` until ready-to-show. Single-instance lock. Tray icon with "Open Murmur / Quit".
OS notification when an agent finishes while the window is unfocused. Deep-link scheme `murmur://` (optional).
`app.setAppUserModelId('dev.murmur.app')`. Content-Security-Policy keeps working.

## UI (renderer) — the "awe" brief

**Feeling:** a premium native messenger for an AI crew. Think Linear × Arc × Raycast × iMessage, dark-first, calm, fast, alive.

- **Signature: the Murmuration.** A GPU-cheap canvas boids flock (≈ 300–600 particles, 2D, `requestAnimationFrame`, pauses when hidden)
  drifting behind the UI at low opacity. Each agent owns a sub-flock in its brand colour. When an agent is `thinking`/`working`, its
  birds brighten and swirl toward the conversation pane; idle → slow lazy drift. On the empty/welcome state the flock is front-and-centre and
  forms the word or a shape before dispersing. Respect `prefers-reduced-motion` and `settings.flockIntensity`.
- **Layout (3 panes, resizable):**
  1. **Crew rail** (left, ~72px icons or 260px expanded): agent avatars with animated presence rings (idle = soft, thinking = rotating
     conic gradient, working = pulsing), conversations list with pinned/direct/group sections, unread badges, search.
  2. **Chat** (centre): header with participants' stacked avatars, strategy switcher (Mention / Council / Relay) for groups, workspace chip.
     Messages: user bubbles right; agent messages left with avatar + name + runtime badge + model; streaming markdown with Shiki-highlighted
     code blocks (copy button), collapsible **thinking**, and **tool cards** (icon by kind, title, spinner → check, expandable input/output, diff-ish
     styling for edits). Error cards with friendly hint + "Retry" + "Hand off to…". Council replies render **side-by-side columns**.
     Message actions on hover: copy, retry, hand off (agent picker popover), view raw log.
  3. **Activity pane** (right, collapsible): live timeline of the selected run — tool calls, raw terminal log (monospace, auto-scroll), duration, tokens/cost.
- **Composer:** auto-growing, `@` mention autocomplete with avatars, `/` commands (`/handoff @x`, `/council`, `/relay`, `/new`, `/clear`), Enter to send,
  Shift+Enter newline, stop button while running, workspace chip.
- **Command palette** (Ctrl/⌘+K via `cmdk`): jump to conversation, new chat with agent, new group, settings, toggle theme.
- **Agent studio** dialog: pick runtime (cards showing detected ✓ / not installed + install hint), name, handle, emoji avatar picker, colour,
  model (suggestions), permission mode (with descriptions), workspace (native folder picker), persona instructions with templates
  (Architect, Implementer, Reviewer, Tester, Researcher, Writer).
- **Onboarding** (first run): full-screen flock → "Meet your crew" → animated scan of installed CLIs (each pops in with a check) → seeded agents → start chatting.
- **Settings:** theme, flock intensity, default workspace, shared-memory folder, context size, timeout, custom runtimes YAML editor, about/version.
- **Craft:** Inter/system font, 13–14px base, 8px grid, subtle 1px borders `rgba(255,255,255,.06)`, glass panels (`backdrop-filter`), soft shadows,
  motion via `motion` (spring, 150–250ms), skeletons not spinners, keyboard-first, empty states with personality. Light theme supported.
- State: `zustand` store fed by `window.murmur.onEvent`; never poll.
