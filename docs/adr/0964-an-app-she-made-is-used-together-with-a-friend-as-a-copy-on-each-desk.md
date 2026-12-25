---
status: accepted
date: 2026-12-24
decision-makers: Team endue
---

# An app she made is used together with a friend, as a copy on each desk

Builds on [ADR 0807](0807-eris-makes-apps-and-sketches-with-the-desks-own-tools.md) (she makes apps) and
[ADR 0963](0963-two-erises-find-a-time-over-endue-ais-relay-and-both-people-say-yes.md) (the friends' link).

## Context and Problem Statement

"Make a shopping list and let Minji use it too." She makes the list in seconds, but it stays on one computer. How
does a friend get it without installing anything, how do both see what either changes while they type, and what may
an app that came from somebody else do on this computer?

## Decision Drivers

* The person knows what the app does and cannot do before it leaves, and before a friend's opens
* A page from a friend reaches nothing here but its own data
* What somebody is typing is never lost or moved, and nobody's change is dropped in silence
* Works with a router in between and with one of the two away

## Considered Options

* The friends' link of ADR 0963: a copy of the app on each desk, what it keeps goes back and forth
* A page on a server that both open in a browser
* One desk serves, the other only looks

## Decision Outcome

Chosen option: "a copy on each desk over the friends' link". Both have a desk and an Eris that know each other, and
nothing new listens or is hosted. A guest without endue would need a page served by endue AI, which there is no
public contract for.

* **Four more closed shapes** in `FriendMessage`: `app.open` (the page and what it keeps), `app.said`, `app.change`
  (what it keeps now, its number and the last number of the other's in it) and `app.stop`. Every field has a
  bound; there is none for permissions or commands, so none can be asked for.
* **Two questions.** The owner is asked with "What this app does / What it cannot do" as facts, on the island and in
  the card over the talk line. The friend is asked with the first things in it; before the yes nothing is saved or run.
  "Open it" counts there as a yes.
* **What may go.** Only an app Eris made that asks for no permission; one that reaches the calendar, files or sites
  is refused with the reason. Commands it has stay on this desk.
* **What comes** is saved as `local.shared-…`, without permissions and with the friend's name in its title, and goes
  away when either stops.
* **Both change at once.** Each side merges three states: what both had, its own and the other's
  (`friends/apps/merge.ts`). Lists merge by row, texts by line, other values whole; where both changed the same
  value the owner's stands. The page draws a change where it is (`desk.watch`), never while letters are being
  composed, and says which state it has drawn, so that a save is known to build on it.
* **Pace.** A change goes at most once a second, once in 5 s after 20 in an hour and in 30 s after 100, since each
  counts against the week of the account. Only the newest state goes. With the friend away it is tried after 30 s,
  2 and 10 minutes, then each hour, for seven days.
* **Limits.** 60 KiB of what it keeps, 12 pairs of app and friend. Past the size the app goes on here and the person
  is told once.
* **What is seen.** A row either changed is lit in her gold for 1.4 s, and a friend's keeps their name; who uses it
  stands under the title ([a page two people use together](../design/together.md)). The checklist has its name on
  top, a line under each row and the field to add at its end.

### Consequences

* Good, because each has the app when the other is away, and both come together later.
* Good, because a page from a friend is held by what holds every app: no network, no files, its own data.
* Bad, because a friend needs endue and an endue ID; there is no link for a phone's browser.
* Bad, because the relay carries what the app keeps and is not encrypted from end to end.
* Bad, because a long session of many small changes gets slower on purpose.
* Bad, because an app made before this draws a friend's change by loading its page again.

### Confirmation

`packages/runtime/src/friends/apps/*.test.ts`: two desks from the request to the stop, both changing the same list
in every order with restarts between (seeded), a friend away, a lost and a repeated message, sizes and paces at
their edges. `crates/desk-friends/tests/messages.rs`: every field's bound. `e2e/app-together.spec.ts`: the page with
somebody typing. By hand: two computers with two endue IDs, and how long a change takes.
