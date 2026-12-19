# apps/local-agents

`endue.local-agents`, the agent programs installed on this computer, asked through their
non-interactive modes, on the public SDK only. It knows Claude Code (`claude`), Codex (`codex`),
Gemini CLI (`gemini`), Grok CLI (`grok`), Qwen Code (`qwen`), Copilot CLI (`copilot`), Cursor
Agent (`cursor-agent`) and OpenCode (`opencode`), finds which are there by their `--version`, and
reads each one's own output: stream-json (Claude, Cursor, Gemini), JSON lines (Codex, Grok), plain
text (the rest). Five views (`1`–`5`): **Agents** (found, versions, how each is held read-only, and
the command to copy for the missing), **Chat** (all saved conversations and optional native history in the shared
session reader, with source-aware resume and related-session previews), **Compare** (one question to several
agents, answers side by side), **Board** (a kanban of cards To do → Running → Done / Failed; drag,
`[` `]`, or Run; `endue.local-agents.parallel` at once) and **Activity** (every run and its answer).
See ADR 0084; **Open Agents** in the header opens the Agents Home (`apps/agents`, ADR 0112).
The app is `autoload`: installed but off until the person turns it on (the first-run rule: Claude
and Codex are not on by default). Programs run through `proc.spawn` without a shell; the prompt is one
argument a leading dash cannot turn into an option. With `endue.local-agents.access` `read-only` (the default)
Claude runs in plan mode and Codex in its read-only sandbox; the desk asks once before running a program nothing
holds read-only. No flag widens a program's permissions; `endue.local-agents.confined` (macOS, ADR 0590) runs each
in the desk's sandbox, Codex's own off. Agents can read `detect`, `list`, `board`, `activity` and a `transcript`;
`ask` is read-only, `work` waits for approval, `stop` is for owned work runs, `add-card` prepares a card (ADR 0381).

| Permission | Why |
| --- | --- |
| `agents:manage` | Open native history on request, import a session or continue it |
| `proc:spawn` (the eight programs) | Find them by their version and ask them; one grant covers all |
| `cmd:invoke` (`desk.palette.pick`, `desk.apps.open`) | Ask for a prompt, an agent or a model; confirm an unguarded program; open Agents |

| File | Purpose |
| --- | --- |
| `ui/catalog.js` | The programs: arguments, resume, model, read-only flags, install lines |
| `ui/parse.js`, `ask.js`, `run.js`, `detect.js` | Output readers; one question with its second tries; the runner; versions |
| `ui/agents.js`, `talk.js`, `tasks.js`, `runs.js` | The controller; chat, compare, ask; the board's queue; the runs |
| `ui/chat.js`, `board.js`, `store.js`, `settings.js` | Conversations and cards kept under 64 KiB per key; settings |
| `ui/model.js`, `commands.js`, `schemas.js`, `app.js` | The view model; `endue.local-agents.*` with schemas; wiring |
| `ui/view*.js`, `agent-rows.js`, `key*.js`, `dom.js`, `*.css` | The five views, keys, key line and card; theme tokens only |

```bash
pnpm exec vitest run apps/local-agents
cargo run -p desk-cli -- app validate apps/local-agents
```
