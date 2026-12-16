# desk-brain-local

`LocalBrain` implements `desk_brain::Brain` on Ollama's `/api/chat` (the `local` brain, ADR 0094), the
person's own Claude Code or Codex (ADR 0109) or an OpenAI-compatible server. Layer: Rust core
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
- `OpenAiCompatible::new(OpenAiOptions::new(url, model))` (`with_key(source)`, `with_window`,
  `with_images`), for `LocalBrain::with_model`: LM Studio, llama.cpp, vLLM or a keyed service over
  `{url}/chat/completions` (#1410). The key is asked per request, sent as a bearer, never kept or
  logged; whatever keeps the server from answering is `Unreachable`. `check()` → `Checked`.
- `Brain` methods stream `turn.started`, `text.delta`, `tool.call`, `turn.completed`; `context` (ADR
  0096) is one system message for that turn, Eris's `desk.eris.*` facts first under their own heading
  (ADR 0616); calls go out one at a time. Pictures (ADR 0466): Ollama's
  `images` when `/api/show` lists `vision`; Claude Code (`--tools Read`) and Codex (`--image`) read a
  file in `folder`, removed after the run. `capabilities.images` says which. `capabilities.window`
  (ADR 0487): past 3/4 of it old results go as digests; a long conversation is folded into a summary.
- Leases as brain-echo's; `list_spaces` answers none once the model answers (`/api/version`).
- Failures: no connection, a cut stream, Claude Code missing, offline → `Unreachable`; Ollama's error
  status → `Refused` (429 `rate_limited`); output that is not the model's JSON → `Protocol`.
- Transport: std's `TcpStream` (`src/http.rs`), `std::process`, desk-brain-endue's for OpenAI.

## Testing

`cargo test -p desk-brain-local` (`--test claude_code -- --ignored`: the installed Claude Code).
Fake Ollama and OpenAI servers (`TcpListener`) and fake `claude` scripts stand in; events are checked.
