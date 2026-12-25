# desk-brain-local

`LocalBrain` implements `desk_brain::Brain` (`specs/brain/v0`) on Ollama's `/api/chat` (ADR 0094), the
person's own Claude Code or Codex (ADR 0109) or an OpenAI-compatible server. Layer: Rust core.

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
- `OpenAiCompatible::new(OpenAiOptions::new(url, model))` (`with_key`, `with_window`, `with_images`,
  `with_cache`, ADR 0972, `with_effort`), for `LocalBrain::with_model`: LM Studio, llama.cpp, vLLM or a
  keyed service over `{url}/chat/completions` (#1410), the key asked per request, never kept or logged; a
  refused forced call is asked unforced. `check()` → `Checked`. `EndueModel`: endue AI's (ADR 0884).
- `Brain` methods stream `turn.started`, `text.delta`, `tool.call`, `turn.completed`; every request
  leads with who Eris is and how she answers, and `context` comes right before the line (ADR 0975).
  Earlier lines have when they were said in place of the desk's words. Pictures (ADR 0466): Ollama's
  `images` when `/api/show` lists `vision`; Claude Code (`--tools Read`) and Codex (`--image`) read a
  file in `folder`, removed after the run. `capabilities.images` says which.
- The window (ADR 0487, 0893): `capabilities.window` is the stated one or what a refusal taught. Past 4/5 of
  it old tool answers go as digests, then the model's notes stand in for what came before; `settle(session)`
  does so between turns past half of a window of the conversation's own, 64k tokens (ADR 1011).
- `OllamaOnce::new(url, model, stop)` (ADR 1008): one question outside any conversation, answered as JSON
  by a schema until `stop`. `held(url)`: the models there. `window_for(memory)`: 32k tokens or 64k.
- Leases as brain-echo's; `list_spaces`: none once the model answers. `with_closes()`: ADR 0993.
- Failures: no connection, a cut stream, Claude Code missing, offline → `Unreachable`; Ollama's error
  status → `Refused` (429 `rate_limited`); no JSON of the model's → `Protocol`. HTTP is desk-brain-endue's.

## Testing

`cargo test -p desk-brain-local` (`--test claude_code -- --ignored`: the installed Claude Code).
Fake Ollama and OpenAI servers (`TcpListener`) and fake `claude` scripts stand in; events are checked.
