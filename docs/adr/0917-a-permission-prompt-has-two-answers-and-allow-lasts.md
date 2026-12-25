---
status: accepted
date: 2026-12-23
decision-makers: Team endue
---

# A permission prompt has two answers, and Allow lasts

Supersedes [ADR 0636](0636-a-permission-prompt-has-three-answers-and-recommends-always-allow.md).

## Context and Problem Statement

A permission prompt (`perm.prompt`: the microphone, a folder, a host…) offered Always allow, Allow once
and Don't allow. Two of the three allow, and the person had to tell them apart at every card, the
microphone's included. Allow once also brought the same question back at the next call, so the card the
person had just answered came again. ADR 0636 weighed "two answers, with Allow meaning always" and kept
three; in use, the person asked for one Allow.

## Decision Drivers

* One way to allow: the card never asks how long.
* A request the person accepts never comes back.
* A broad request (CORE-03: a shell, the home folder, a whole disk, `perm:manage`…) is never nudged.
* Refusal stays the safe default for the keys, and every grant can still be taken back.

## Considered Options

* Two answers, Allow and Don't allow, with Allow lasting until revoked.
* Keep three answers (ADR 0636).
* Two answers, with Allow lasting the session the caller asked for.

## Decision Outcome

Chosen option: "two answers, Allow lasting until revoked", because it is the one choice that never asks
again. The prompt shows Allow, the primary button marked "Recommended", then Don't allow at the far end
of the row. Allow grants `always`, whatever duration the caller asked for; the parent folder's offer
("Allow all of <folder>") and Allow on a refusal in the list grant `always` too. A broad request shows
the same two answers with its warning, its Allow a plain button without the mark. Every card says that
the grant stays until it is revoked in Permissions. Don't allow keeps the initial focus and the arming
delay (ADR 0335). The core's `once` and `session` durations stay in the contract, so callers, other
answerers and stored grants keep working.

An agent's approval of an irreversible act (ADR 0641, ADR 0621) is not a permission prompt and is
unchanged: it still asks before what sends, deletes or runs.

### Consequences

* Good, because the card has one way to allow, and an allowed request is asked once.
* Good, because Permissions lists every grant, and revoking one asks again next time.
* Bad, because a one-off is no longer possible from the card: a person who wants one call allows and
  revokes, or refuses.
* Bad, because a broad request allowed stays allowed: its warning is the only brake.

## More Information

* `apps/permissions/ui/controller.js` (the answer), `ui/view.js` and `ui/index.html` (the card).
* Tests: `apps/permissions/tests/{prompt,arming.dom,refusals}.test.ts`,
  `e2e/specs/permission-prompt.spec.ts`.
