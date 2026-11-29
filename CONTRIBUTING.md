# Contributing to Murmur

Thanks for helping the flock grow! 🐦

## Dev setup

```bash
git clone https://github.com/codingsaint/murmur
cd murmur
npm install
npm run dev        # Electron + hot reload
npm test           # parser & engine unit tests
npm run typecheck
```

You need at least one agent CLI installed and logged in (Claude Code, Codex, Antigravity `agy`, Gemini CLI, OpenCode).

## Where things live

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Short version:

| Folder | What |
|---|---|
| `src/shared` | Typed contract between engine and UI. Changes here affect both sides. |
| `src/main/runtimes` | CLI adapters (detection + argument templates) |
| `src/main/parsers` | stdout → chat events, one parser per CLI output format |
| `src/main/engine` | routing (direct / mention / council / relay), prompts, handoffs, process runner |
| `src/renderer` | React UI |
| `test/fixtures` | Real captured CLI output — add one when you add a parser |

## Adding a new agent CLI

1. Add a `RuntimeDefinition` in `src/main/runtimes/builtin.ts` (or try it first in `<userData>/runtimes.yaml`, with no rebuild needed).
2. If it emits structured JSON, add a parser in `src/main/parsers/` plus a captured fixture and a test.
3. Open a PR with a screenshot of it chatting in Murmur.

## Pull requests

- Keep PRs focused, and write a sentence about *why*.
- `npm run typecheck && npm test` must pass.
- UI changes: include a before/after screenshot or GIF.
- Be kind. See the [Code of Conduct](https://www.contributor-covenant.org/version/2/1/code_of_conduct/).
