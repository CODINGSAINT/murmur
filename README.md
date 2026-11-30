<div align="center">

<img src="build/icon.png" alt="murmur" width="88" height="88" />

# murmur

**M**ulti-agent **U**nified **R**elay, **M**emory & **U**niversal **R**untime

**Your local AI crew and creative workspace, with a little companion beside you.**

Chat or speak. Use your existing CLI agents. Choose a computer voice or a voice from your own Narration Studio library.

[![License: MIT](https://img.shields.io/badge/License-MIT-white.svg?style=flat-square)](LICENSE)
[![Platform](https://img.shields.io/badge/Platform-Windows%20%7C%20macOS%20%7C%20Linux-222226?style=flat-square)](#-download--install)
[![Zero API Keys](https://img.shields.io/badge/API%20Keys-Zero%20Required-10b981?style=flat-square)](#-why-murmur)
[![PRs Welcome](https://img.shields.io/badge/PRs-Welcome-7c8cf8?style=flat-square)](CONTRIBUTING.md)

[Download](#-download--install) · [Features](#-whats-inside) · [Custom CLIs](#-add-any-cli-without-rebuilding) · [Architecture](docs/ARCHITECTURE.md) · [Contributing](CONTRIBUTING.md)

<br />

<img src="docs/screenshots/council.png" alt="murmur — Architecture Council & Live Activity (Dark)" width="100%" />

<details>
<summary><strong>☀️ View Light Theme</strong></summary>
<br />
<img src="docs/screenshots/council-light.png" alt="murmur — Architecture Council (Light)" width="100%" />
</details>

</div>

---

## Why murmur?

You already pay for and stay signed into **Claude Code**, **Codex CLI**, **Antigravity (`agy`)**, **Gemini CLI**, and **OpenCode**. You shouldn't have to buy separate API keys or juggle six terminal windows just to get them working together.

murmur wraps the CLIs already installed on your machine into a single native desktop OS:

- **Zero API keys, zero double-billing** — drives your existing authenticated local CLI sessions directly.
- **Chat with your agents like a team** — 1:1 direct threads, `@mention` rooms, side-by-side **Council** comparisons, sequential **Relay** chains, and **1-click Handoff** when an agent hits a rate limit or you want a second opinion.
- **Live structured execution** — streaming Markdown & Shiki syntax-highlighted diffs, collapsible thinking, live tool-call cards, and a vertical **Live Activity** timeline with raw terminal logs.
- **Shared Brain Vault** — point murmur at any local Obsidian/Markdown vault (`AGENTS.md`, `coordination/POLICY.md`, `Brain/`, `Journal/`). Every agent inherits the same rules and context automatically, with a built-in note browser.
- **Unified MCP Hub** — connect external MCP servers (**AI Awaaz**, **Canva**, or any custom HTTP/stdio MCP) **once** inside murmur, and expose **one** local murmur MCP server (`http://127.0.0.1:8787/mcp`) to every CLI agent.
- **Built-in Creator Studio** — **PostPilot** (social scheduler), **Production Desk** (video pipeline), and **Narration Studio** (voice & podcast workspace) live inside the app. Computer reply voices work without a separate voice server; trained voice synthesis uses a connected Voice Studio engine or AI Awaaz.
- **Pure frosted-glass native UI** — Windows Acrylic & macOS Vibrancy translucency, Dark & Light themes, `Ctrl/⌘+K` command palette, system tray, and unfocused OS notifications.

---

## What's Inside

### Meet your companion

<table>
  <tr>
    <td align="center" width="33%"><img src="src/renderer/src/assets/mascots/muri.png" alt="Muri, the thoughtful starling and default companion" width="150" /><br /><strong>Muri</strong><br />The thoughtful starling · Default</td>
    <td align="center" width="33%"><img src="src/renderer/src/assets/mascots/pip.png" alt="Pip, the quiet pebble companion" width="150" /><br /><strong>Pip</strong><br />The quiet companion</td>
    <td align="center" width="33%"><img src="src/renderer/src/assets/mascots/fold.png" alt="Fold, the little paper bird organiser" width="150" /><br /><strong>Fold</strong><br />The little organiser</td>
  </tr>
</table>

**Muri**, the thoughtful starling, is murmur’s default companion. Click its face beside the app name to ask for a new look, or ask in any crew chat:

- `murmur, switch to Pip` — the quiet pebble companion.
- `murmur, switch to Fold` — the little paper organiser.
- `murmur, use my own GIF as my mascot` — choose a local animated GIF.
- `/mascot muri` — return to Muri.

Your choice is remembered on this computer. GIFs up to 5 MB and 2048 × 2048 pixels are saved inside murmur; moving the original file won’t break them. Mascot commands run locally without a model call. Your crew names, models, and individual avatars stay yours.

### 1. Multi-Agent Messenger (`Crew` & `Chats`)

**Talk to murmur:** the composer’s microphone records up to one minute and transcribes it locally using Windows English speech recognition. Review the transcript before sending. The headphones button opens voice replies: use a voice available on your computer (the default source), or select one from your Narration Studio library. Hear the latest reply, or opt into reading new replies aloud. Recording and playback stop when you change chats. Council replies are played manually.

**Trained voice playback:** start your local Voice Studio on `127.0.0.1:7860`, choose “Narration Studio voices” in the voice panel, connect its folder, and refresh voices. Select the voice you want from your own library; personal voices are never product defaults. The local API token stays in the main process. The adapter verifies the selected voice against the live library without changing Studio’s selected voice or training anything. AI Awaaz voices remain available through the existing MCP connection. Voice generation may take a moment; an offline engine shows an actionable error. `NARRATION_STUDIO_DIR` is also supported for local setup.

| Mode | How it works |
|---|---|
| **Direct (1:1)** | Ongoing conversation with native CLI session resume (`--resume`, `codex exec resume`, `--conversation`, `--session`) and automatic transcript fallback. |
| **Mention (`@handle`)** | Group room where only `@mentioned` agents respond. |
| **Council** | Every participant answers in parallel, displayed in side-by-side comparison cards — with **automatic per-agent `git worktree` isolation** (inline Diff, Merge, and Discard) so parallel edits never collide. |
| **Relay** | Agents respond sequentially, each reading the previous agent's output. |
| **1-Click Handoff** | Pass any unfinished or rate-limited turn (plus tool history & log tail) straight to another agent. |

Supported out of the box: **Claude Code**, **Codex CLI**, **Antigravity (`agy`)**, **Gemini CLI**, and **OpenCode** — plus **any custom CLI** via YAML.

---

### 2. Unified MCP Hub
Connect external MCP services once and let every built-in Studio module and CLI agent share them through a single local endpoint.

<img src="docs/screenshots/mcp-hub.png" alt="murmur Unified MCP Hub" width="100%" />

- **Inbound murmur MCP Server** (`http://127.0.0.1:8787/mcp`): exposes `postpilot_*`, `production_*`, `narration_*`, `brain_*`, and `murmur_*` tools with copyable 1-line connect commands for Claude Code, Codex, and Antigravity.
- **Outbound MCP Connections**: configure **AI Awaaz**, **Canva**, or any custom HTTP/stdio MCP server with live connection testing and tool discovery.

---

### 3. Built-in Creator Studio

<table>
  <tr>
    <td width="50%">
      <strong>Production Desk</strong><br />
      Channel presets (16:9 Broadcast &amp; 9:16 Manga/Shorts), script folder watcher, Scene JSON editor, 5-step resumable FFmpeg/SRT pipeline, inline MP4 player, and 1-click scheduling into PostPilot.
      <br /><br />
      <img src="docs/screenshots/production-desk.png" alt="Production Desk" width="100%" />
    </td>
    <td width="50%">
      <strong>Narration Studio</strong><br />
      Reels, Long-form, and Multi-speaker Podcast (<code>Speaker: line</code>) studio with AI Awaaz MCP + optional local GPU engine, voice library, inline audio playback, and editable pronunciation/rupee rules.
      <br /><br />
      <img src="docs/screenshots/narration-studio.png" alt="Narration Studio" width="100%" />
    </td>
  </tr>
</table>

- **PostPilot (Built-in Social Scheduler):** Multi-brand profiles, YouTube / Instagram Reels / X / LinkedIn / WhatsApp Business handles, 5-week visual calendar, queue with 60s background scheduler, and SHA-256 published-video memory to prevent duplicate uploads.
- **Shared Brain Vault:** Auto-detects `~/development/brain` (or any folder you choose), injects `AGENTS.md` and `coordination/POLICY.md` into every agent prompt, and provides a categorized Markdown reader.

---

## Download & Install

Grab the latest native installer from **[Releases](https://github.com/codingsaint/murmur/releases)**:

| Platform | Installer |
|---|---|
| **Windows** | `murmur-x.y.z-setup.exe` (NSIS installer) or `murmur-x.y.z-portable.exe` |
| **macOS** | `murmur-x.y.z.dmg` (Apple Silicon & Intel) |
| **Linux** | `murmur-x.y.z.AppImage` or `murmur-x.y.z.deb` |

> **Prerequisite:** Have at least one supported agent CLI installed and signed in on your machine (e.g., `claude`, `codex`, `agy`, `gemini`, or `opencode`).

---

## Run From Source

Requires **Node.js 20+**.

```bash
git clone https://github.com/codingsaint/murmur.git
cd murmur
npm install
npm run dev
```

### Build & Test

```bash
npm run typecheck      # Node + Web TypeScript checks
npm test               # Vitest unit tests (parsers, engine, brain, MCP & Studio)
npm run build:win      # Windows NSIS + portable .exe
npm run build:mac      # macOS .dmg
npm run build:linux    # Linux .AppImage + .deb
```

---

## Add Any CLI Without Rebuilding

Open **Settings → Runtimes → Custom Runtimes (YAML)** or edit `<userData>/runtimes.yaml`:

```yaml
- id: aider
  name: Aider
  vendor: Aider
  color: '#22c55e'
  executables: ['aider']
  args: ['--yes', '--no-auto-commits']
  modelArgs: ['--model', '{model}']
  promptMode: arg
  promptArgs: ['--message', '{prompt}']
  parser: text
  installHint: pip install aider-chat
```

---

## Keyboard Shortcuts

| Shortcut | Action |
|---|---|
| `Ctrl/⌘ + K` | Open Command Palette (jump to chats, agents, Studio modules, settings) |
| `Enter` / `Shift + Enter` | Send message / newline |
| `@handle` in composer | Mention specific agent(s) |
| `/council` `/relay` `/mention` `/handoff @x` | Switch room strategy or hand off right from the composer |

---

## Security & Privacy

- **100% local-first:** Conversations, logs, studio queues, and credentials live locally in your OS userData directory (`%APPDATA%/murmur`, `~/Library/Application Support/murmur`, or `~/.config/murmur`).
- **Localhost-only MCP server:** Bound strictly to `127.0.0.1`.
- **Credential masking:** Saved social/MCP secrets are masked before ever reaching the renderer UI.

---

## Contributing & License

Contributions, new CLI runtime adapters, and bug reports are welcome! Read [CONTRIBUTING.md](CONTRIBUTING.md) and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) to get started.

Licensed under the [MIT License](LICENSE).
