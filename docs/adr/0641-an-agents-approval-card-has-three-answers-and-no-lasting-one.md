---
status: superseded by 0941
date: 2026-12-12
decision-makers: Team endue
---

# An agent's approval card has three answers and no lasting one

Amends [ADR 0464](0464-eris-asks-only-before-what-matters.md) (the card's Always allow) and follows
[ADR 0636](0636-a-permission-prompt-has-three-answers-and-recommends-always-allow.md).

## Context and Problem Statement

The card before an agent's irreversible call (ADR 0078) could show up to six buttons: Allow all N once,
Allow once, Allow for this conversation, Always allow, Allow in an app until I stop, and Deny. People
could not see which one was expected, and confirmation buttons should be few (ADR 0636).

## Decision Drivers

- At most three answers, one marked recommended, refusal set apart.
- What sends, deletes or runs code stays the person's to allow; no answer on this card lasts past the
  conversation.
- Eris's approval level (ADR 0464) still keeps most calls from reaching a card.

## Considered Options

- Three answers: Allow for this conversation (recommended), Allow once, Deny.
- Keep Always allow as the recommended answer, as on the permission prompt.
- Keep every answer and only mark one recommended.

## Decision Outcome

Chosen option: three answers. "Allow for this conversation" is the primary button with a
"Recommended" mark when the call has a task; then "Allow once"; then "Deny", set apart at the end of
the row and focused. "Allow all N once" stays for a review of several cards of one kind. The card no
longer offers "Always allow" or "Allow in <app> until I stop"; `perm.approve` keeps `always` and `app`
in the contract, and grants made before stay until they are revoked.

### Consequences

- Good: one obvious answer; no lasting grant for a call that sends, deletes or runs code.
- Bad: a program allowed in one conversation (`git`) asks again in the next one.
- Bad: computer use asks again per conversation instead of until it stops.
