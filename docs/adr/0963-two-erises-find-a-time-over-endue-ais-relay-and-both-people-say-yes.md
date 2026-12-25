---
status: accepted
date: 2026-12-24
decision-makers: Team endue
---

# Two Erises find a time over endue AI's relay, and both people say yes

Builds on [ADR 0122](0122-endue-agents-are-managed-through-the-platform-api.md) (the platform's public subset) and
[ADR 0951](0951-eris-prepares-what-the-person-promises-in-a-call-while-it-goes-on.md) (a question of its own
kind on her island).

## Context and Problem Statement

"Set up dinner with Jimin next week" takes two people six messages. Both have an Eris that knows when they are
free. How do the two find each other and agree, when each runs on a person's own computer behind a router, and
without one person's calendar, or a stranger's words, reaching the other's Eris?

## Decision Drivers

* Only what the appointment needs leaves the computer, and the person knows what that is before it does
* What the other side writes is never an instruction
* Nothing is in a calendar before both people said yes
* A minute from the request to the question, with no window to open

## Considered Options

* endue AI's relay for local agents ([Local agents](https://endue.ai/docs/build/local-agent/)), as any agent on a
  person's computer uses it today
* A server of the desk's own between the two
* Mail or calendar invitations

## Decision Outcome

Chosen option: "endue AI's relay". It exists, a person has one account for it, and it needs no open port: each side
reads with one long poll that begins only once the person gives their Eris a handle in Settings. The desk uses
the public contract alone (`specs/platform`, `local-agents.openapi.yaml`).

* **Who is known.** A handle is made once and given to one computer. A friend is added by handle and has to accept;
  until then nothing of theirs is read but who asks. The relay itself is set to accept nobody new without the person.
  A friend is the address endue AI vouches for, never the name in a message. A name is its owner's to choose, so
  what nobody sees in one is taken out, and a friend who calls themselves what another does goes by the handle too.
* **What is read.** A message is one of a few closed shapes (`FriendMessage` in `specs/bridge/v0`): a request to be
  known, free times, times that suit, one time to settle, yes or no. Each field has a length and one line; a time that
  is over, a shape that is not known and any other text are turned away and logged without their words. The model never
  sees them: the runtime puts the sentences together itself.
* **What leaves.** For one kind of appointment and one stretch of days, the hours that are free, then the one time
  and the place the person named for it. Never the title, the people or the place of anything in the calendar. The person is asked first ("Shall I ask Jimin's Eris? I'll only
  tell her which evenings are free"), once for ten minutes and one friend.
* **What the other Eris may answer herself.** Which of the offered hours suit, when her person allowed that for this
  friend, ten times a day at most; else she asks her person.
* **Two yeses.** Both people are asked at the same moment for the one time and place. Each side writes its own
  calendar, and only once it knows of both answers. No is said to the other side at once, without a reason.
* **What is seen.** Her island carries the newest two lines, each 2.5 s, as a call's subtitles do; all of it is in the
  task panel with what was told and what never is. The Calendar marks the free hours in dashes
  (`endue.calendar.free`), dims the ones that fell away, and the event comes in where it was agreed.
* **When the other is away.** With their Eris not running, the offer ends at once and the person hears it. Once both
  people are asked, the message is tried on until the appointment would begin, over a restart too: her task ends with
  "waiting for Jimin's answer", and what comes of it is told when it comes.
* **A question first.** While she waits for the person, her island shows that and not what the two said.

### Consequences

* Good, because nobody opens a port or a window, and a router or a phone network in between does not matter.
* Good, because a friend whose Eris is turned to harm can only pick among hours that were offered.
* Bad, because the relay is not encrypted from end to end: endue AI carries the free hours. Settings says that they
  pass through it.
* Bad, because a handle can never be changed or used again, and one computer of a person's reads it.
* Bad, because every message counts against the account's week, on both sides.
* Bad, because the usual hours of each kind of appointment are fixed; other ones have to be said.

### Confirmation

`crates/desk-friends/tests` and `crates/desk-platform/tests/relay.rs` (two desks over the fake relay, a bad network,
strangers, repeats, restarts), `crates/desk-core/tests/friends_host.rs`, `packages/runtime/src/friends/*.test.ts`
(two runtimes from the request to both calendars, in the design's own words), `apps/calendar/tests/free.test.ts` and
`e2e/hud-friends.spec.ts` (the island). By hand: two computers with two endue IDs, on two networks.
