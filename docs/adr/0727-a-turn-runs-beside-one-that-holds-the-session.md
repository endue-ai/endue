---
status: accepted
date: 2026-12-13
decision-makers: Team endue
---

# A turn runs beside one that holds the session

Amends [ADR 0014](0014-the-core-holds-the-brain-conversation.md) (the core holds the brain
conversation) and [ADR 0089](0089-eris-runs-her-agentic-loop-on-the-desk.md) (Eris runs her agentic
loop on the desk).

## Context and Problem Statement

A brain session takes one turn at a time, and the core held the conversation's session for the
whole of a turn: every tool call, each up to 300 s, and every approval the call waited for. A turn
that came meanwhile waited for the lock. In one session a browser click waited five minutes for a
yes nobody saw, and a question asked after it waited the same five minutes: the desk looked hung.
The person wants Eris to take a request, hand it to its loop, and be free for the next one, with
several requests at work at once, each of which they can stop. How do turns run side by side
when a session takes one turn at a time?

## Decision Drivers

* A new line is never held up by an earlier one that waits on a tool or a person
* The conversation keeps one thread of what was said, as the person sees it (ADR 0506)
* Approvals answered "for this conversation" cover every turn of it (ADR 0464)
* No change to the brain contract (`specs/brain`): any brain that takes sessions takes this

## Considered Options

* A lane per turn that comes while the session is held: a session of its own on the same brain
* Release the session's lock during tool calls and let turns interleave on one session
* Hand every request to a background worker (`desk.eris.delegate`, ADR 0445) and keep her turn short

## Decision Outcome

Chosen option: "a lane per turn that comes while the session is held", because a session cannot
take a second turn while one is open, so interleaving would need the brain contract to change, and
the workers of ADR 0445 run under other agents' grants and reviews, which is right for work she
hands off but not for her own line.

* `conversation/lanes.rs`: when `brain.say` comes while a turn holds the session, the turn runs on
  a lane, a sibling conversation (the routines' kind, ADR 0500) with a session of its own on the
  same brain, created on its first attempt and let go when the turn ends. At most three lanes run at
  once; a turn past them waits for the session as before.
* A lane's turn reads first what was said in the conversation, the recorded lines oldest first, and
  that an earlier request still runs and is not to be done again (`Conversations::beside`). The
  conversation's own session is not primed: it heard it all.
* A lane's turns count as the conversation's for approvals: `Tools::session` is told the
  conversation's session, not the lane's, so an answer "for this conversation" covers both.
* Every turn keeps its id, its stop (`brain.stop`), its steps and its place in the conversation's
  store, wherever it runs. Turn ids stay unique across lanes (the conversation's counter).

### Consequences

* Good, because a line is answered while an earlier request waits on a tool or an approval.
* Good, because each running turn can be stopped by its id, as before.
* Bad, because a lane's brain hears the conversation as recorded lines, not as its own history:
  tool results of the turns before it are not in it.
* Bad, because two requests that touch one window or file can now act at once; their calls still
  pass the same gates and approvals one by one.

### Confirmation

`crates/desk-core/tests/eris_lanes.rs`: a turn that comes while another waits on a tool ends first
and read the conversation before it; a turn after the session is free takes it again.
