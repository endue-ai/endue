# desk-brain-local

Local brain adapter: `LocalBrain` implements `desk_brain::Brain` on Ollama's `/api/chat` (streamed), so a
desk works without endue AI (the app's `local` brain and its offline fallback, ADR 0094), or on the
person's own Claude Code, asked without its tools (the `claude` brain, ADR 0109). Layer: Rust core
(`docs/architecture.md`). Contract: `specs/brain/v0`.

## Public API

- `LocalBrain::open(folder, options)`: Ollama. State lives in `folder/STATE_FILE` (`local-brain.json`),
  written through a temporary file on every change. `with_clock(ms)` replaces the clock, for tests.
- `LocalBrainOptions::new(model)`: `base_url` (`DEFAULT_BASE_URL`, `http://127.0.0.1:11434`), the
  `tools` offered to the model, in Ollama's format, and the `agent` its tool calls speak for, so the
  desk runs them as `agent:<id>` (ADR 0072, 0088); `with_window(tokens)`, Ollama's `num_ctx`.
- `LocalBrain::claude_code(folder, ClaudeCodeOptions::new(program))` (`with_model`, `with_timeout`,
  `with_stream`, `with_idle`): one `claude -p --tools "" --safe-mode --strict-mcp-config
  --no-session-persistence --input-format stream-json` in `folder` answers a conversation, sent only
  what is new at each step (ADR 0486), or one run per answer with `with_stream(false)`; the turn's
  tools go in the system prompt, the answer comes back through `--json-schema` (`say` or `calls`).
  `find_claude(PATH, home)`.
- `Brain` methods stream `turn.started`, `text.delta`, `tool.call`, `turn.completed`; `context` (ADR
  0096) is one system message for that turn, Eris's `desk.eris.*` facts first under their own heading
  (ADR 0616); calls go out one at a time. Pictures (ADR 0466): Ollama's
  `images` when `/api/show` lists `vision`; Claude Code (`--tools Read`) and Codex (`--image`) read a
  file in `folder`, removed after the run. `capabilities.images` says which. `capabilities.window`
  (ADR 0487): past 3/4 of it old results go as digests; a long conversation is folded into a summary.
- Leases as brain-echo's (`lease_held`, `lease_lost`, `lease_expired`); `list_spaces` answers none once the model answers (`/api/version`, `claude --version`).
- Failures: no connection, a stream cut short, Claude Code missing, offline or overloaded →
  `Unreachable`; an error status → `Refused` (429 `rate_limited`, otherwise as the status says); output
  that is not the model's JSON → `Protocol`.
- The transport is std's `TcpStream` (`src/http.rs`) and `std::process`; no HTTP crates.

## Testing

```bash
cargo test -p desk-brain-local
cargo test -p desk-brain-local --test claude_code -- --ignored   # the installed Claude Code
```

A fake Ollama (`TcpListener`) and fake `claude` scripts stand in; events are checked against the schema.
