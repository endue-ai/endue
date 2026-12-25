---
status: accepted
date: 2026-12-13
decision-makers: Team endue
---

# Eris's brains are connections the person adds, with a work brain, a fallback always there and a way back

Amends ADR 0094 (the choice and its fallback) and ADR 0405 (the order, and "no key in the desk").

## Context and Problem Statement

Eris thinks with one of five brains: endue AI, the person's Codex or Claude Code, Ollama, or the
echo brain. People run models on servers that speak OpenAI's chat completions (LM Studio,
llama.cpp, vLLM, MLX) and hold keys for services that do (OpenRouter, OpenAI, Gemini, Groq); the
desk cannot use either for Eris. They also want her agentic loop, which reads their files and
screen, to run on a model on their computer while she talks with endue AI. And a brain set wrong
should never leave her without an answer, nor leave the person without a way back. Where do these
brains, their keys and their roles live, and what does a turn do when one of them cannot answer?

## Decision Drivers

* The person chooses in settings, init.yaml and by asking her; an app cannot change it
* A key never sits in settings, init.yaml, an answer, a notice or the log
* A turn always has a next brain, and a brain on this computer never reaches out
* A change can be undone, and a value that names nothing never breaks a turn

## Considered Options

* Connections and roles in the runtime's settings, keys in the OS keychain, a bridge method per change
* A brain per provider (OpenAI, OpenRouter, Gemini) in the core, each with its own client
* An app of its own that holds the connections and answers the brain contract itself

## Decision Outcome

Chosen option: "connections and roles in the runtime's settings", because settings already layer
init.yaml under what the runtime sets and are read on every turn (ADR 0094), one OpenAI-compatible
client covers every server above (#1410), and the keychain already keeps the desk's other secrets
(ADR 0239, 0311, 0564).

* **Connections.** `brain.connections` maps an id to `{ kind: openai-compatible, name, url, model,
  window, images, key }`; `key` names the key's keychain entry, `brain/<key>`. desk-boot makes each
  a `LocalBrain` on desk-brain-local's `OpenAiCompatible`, which reads the key for each request.
  `BrainName` gains `custom`; brain.status names the connection beside it.
* **Roles.** `brain.use` (talk) and `brain.work` name a brain or `connection:<id>`. A turn the talk
  brain cannot run goes to the work brain before anything else: today endue AI, which does not run
  the desk's tools, hands every turn that offers them there. A talk brain that runs tools runs its
  own loop; handing an errand from talk to work while she keeps talking is a follow-up.
* **A fallback always there.** A turn that cannot be answered goes to the work brain, then
  `brain.fallback`, then the desk's own order (endue, Codex, Claude Code, local), each once. A brain on
  this computer (Ollama, a connection on a loopback address) falls only to brains on this computer;
  `brain.local-only` keeps every role and every fallback there. Whatever keeps a connection from
  answering (a refused key, a missing model, a limit) is `Unreachable`, so the next brain answers;
  ADR 0094's "a refusal is not a fallback" stays for endue AI. (Since ADR 0884 endue AI's models
  run the desk's tools, and what endue AI refuses, signed out, plan, model or credits, goes on too.)
* **A way back.** Before the runtime changes a `brain.*` setting, the values it had set are kept
  (the last 20, `brain-settings-history.json`); `brain.revert` puts the last back. A value that names
  nothing is skipped, the default answers, and the desk says so once.
* **Bridge.** `brain.connections.list` (with the servers found on 11434, 1234 and 8080),
  `.set` (with a key, or `forgetKey`), `.delete` (refused while a role names it), `.check` and
  `brain.revert`, for the runtime alone.

### Consequences

* Good, because any OpenAI-compatible server or key the person holds can be Eris's brain, and her
  loop can stay on their computer while she talks with endue AI.
* Good, because a wrong setting costs one notice, never a turn, and one revert undoes a change.
* Bad, because a connection off this computer receives what Eris sees (the screen in words, files,
  tool results) under the person's key; the settings say so before it takes a role.
* Bad, because revert puts back settings, not keys: a key forgotten with its connection is gone.
* Bad, because the work role only takes turns the talk brain cannot run; with a talk brain that
  runs tools, it answers only when that brain cannot be reached.
* Neutral: Anthropic's own Messages API is not a kind yet; OpenRouter reaches Claude meanwhile.

### Confirmation

`crates/desk-core/tests/brain_connections.rs`, `crates/desk-core/src/brain_roles_tests.rs`,
`crates/desk-boot/src/brain_connections.rs` (`a_connection_is_made_with_its_key_from_the_keychain`),
`crates/desk-brain-local/tests/openai.rs` and the `brain-connections-*` and `brain-revert-*`
vectors in `specs/bridge/v0/vectors/`.
