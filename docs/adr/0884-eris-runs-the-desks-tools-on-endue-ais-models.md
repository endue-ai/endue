---
status: accepted
date: 2026-12-21
decision-makers: Team endue
---

# Eris runs the desk's tools on endue AI's models, with Codex and Claude Code as delegates

Changes [ADR 0794](0794-a-turn-with-the-desks-tools-goes-straight-to-a-brain-that-runs-them.md)
(endue AI answered in words only, so every turn with the desk's tools went to Codex) and
[ADR 0712](0712-erises-brains-are-connections-with-a-work-brain-and-a-way-back.md) (a refusal from
endue AI was not a fallback).

## Context and Problem Statement

endue AI is Eris's default brain, but the `endue` brain was the person's Eris on endue AI
(FT-01), which runs none of the desk's tools. Every turn that offered them, "quit Finder" included,
went to the person's Codex: on a signed-in Mac that turn took six rounds and about 31 seconds, and a
desk without Codex or Claude Code could not act at all. endue AI also serves its models behind an
OpenAI-compatible API (`/api/v1/llm`, tool calls passed through, billed to the account's credits,
for paid plans). How does Eris act on the desk with endue AI alone, keep Codex and Claude Code as
helpers when the person has them, and never break or nag when they do not?

## Decision Drivers

* A desk with endue AI and nothing else installed acts on what the person asks.
* Codex and Claude Code are used when they are here, and nothing asks for them when they are not.
* A turn endue AI refuses (signed out, plan, model, credits) never hangs and never loops: another
  brain answers, or Eris says in one sentence why and what fixes it.
* The person picks the model; the endue ID token stays in the desk and never shows in a failure.

## Considered Options

* The desk's own loop on endue AI's model API.
* Desk tools over endue AI's Eris (client tools in her runs on endue AI).
* Keep endue AI in words and send tool turns to Codex or Claude Code (ADR 0794 as it was).

## Decision Outcome

Chosen: the desk's own loop on endue AI's model API, because it works today with the API endue AI
already serves and runs every desk tool with the desk's own approvals.

* **The endue brain.** `EndueModel` is a desk-brain-local `Model` on
  `OpenAiCompatible` at `<endue AI>/api/v1/llm` (`DESK_ENDUE_PLATFORM_URL` moves it, as for the agent
  bar). It carries the person's endue ID token, read for each request, and renews a refused token
  once before it gives up. desk-core runs her loop with it exactly as with Codex: the same tools,
  the same approvals, lanes and checks. `with_endue` replaces `with_endue_words`, and the
  words-only `EndueEris` is gone.
* **The model.** The runtime's `brain.endue-model` names it, read each turn; empty or unset is
  `anthropic/claude-sonnet-5.5`. The brain popover offers Sonnet 5.5, Haiku 5.5 and Opus 5.5;
  `desk.eris.model` takes any id endue AI lists (`openai/gpt-5.5`, or `endue:<id>`), and
  `brain.revert` puts it back like the other brain keys.
* **What endue AI refuses.** 401 (after one renewal) is signed out, 402 is no credits, 403
  `plan_required` is a plan without its models, 403 `model_not_allowed` and 404 `model_not_found`
  are a model not on the plan. Each is `Unreachable` with a reason desk-brain names
  (`Unavailable`), so the turn goes down the fallback order to a brain that is here, as any
  unreachable brain does. With none, the turn ends at once with her line for it
  (`unavailable_line`, in the desk's six languages) and the reason `signed_out` or `no_brain`, whose
  card offers Sign in or Choose a brain. Anything else (offline, 5xx) stays a plain `Unreachable`:
  she asks again with a doubling wait and ends with the offline line after `give_up`, as before.
* **Delegates.** The commands that hand work to a local agent (`desk.agents.ask`, `.work`,
  `.dispatch` and the Local Agents app's `ask` and `work`) are offered to a turn only while Codex or
  Claude Code is installed where the desk looks and has its home folder. Without them Eris never
  reaches for a delegate, and her lines never ask the person to install one.

### Consequences

* Good, because a desk signed in to endue AI acts with nothing else installed, and a tool turn is
  one brain's loop, not a refusal and a hand-over.
* Good, because Codex and Claude Code still answer when endue AI cannot, and take handed work when
  the person asks for them.
* Neutral, because her turns are billed to the account's endue credits, and the plan gates them.
* Bad, because the person's Eris on endue AI (her memory there, her own tools) no longer answers on
  the desk; the desk's memory and tools stand in. Bringing her endue AI memory in is a follow-up.
* Bad, because the screen, files and tool results a turn reads go to endue AI's model provider
  under the person's account, as they went to Codex's.

### Confirmation

`crates/desk-brain-local/tests/endue_model.rs`: the path, the token and the model set; each refusal
becomes its reason and never carries the token; 503 and a closed port stay `Unreachable`; signed out
asks nothing; a refused token is renewed once. `crates/desk-core/tests/eris_endue_brain.rs`: a
refused turn goes to Codex when it is here; with no delegate it ends at once with its line, endue AI
asked once; offline she asks again with a growing wait and ends within the give-up time; endue AI
runs the tools itself with Codex here; the model is the runtime's setting; the hand-over commands
are offered only with Codex or Claude Code here. `packages/runtime/src/eris/model.test.ts` and
`packages/runtime/src/shell/brain-model.test.ts`: endue AI's models are named, set and shown.

## Pros and Cons of the Options

### The desk's own loop on endue AI's model API

* Good, because every desk tool and approval works unchanged, and the API exists today.
* Bad, because her endue AI memory and tools stay on endue AI.

### Desk tools over endue AI's Eris

* Good, because her memory and endue AI's tools stay with her.
* Bad, because endue AI has no client-tool round trip for her runs yet (ADR 0405's follow-up).

### Keep endue AI in words and send tool turns to a local agent

* Good, because it needs no change.
* Bad, because a desk without Codex or Claude Code cannot act, and every tool turn pays a hand-over.

## More Information

endue AI's model API: `POST /api/v1/llm/chat/completions` (OpenAI-compatible, streamed, tools
passed through), `GET /api/v1/llm/models` (the catalog, without a token). Its errors are OpenAI's
shape, `{ "error": { "message", "type", "code" } }`.
