---
status: accepted
date: 2026-12-23
decision-makers: Team endue
---

# An official app the person asked for installs at once, with Undo

Amends [ADR 0839](0839-eris-offers-a-market-app-through-the-review-and-uses-it-in-the-same-turn.md)
(the market's review is the only question) and
[ADR 0867](0867-eris-offers-a-missing-official-app-only-for-the-persons-own-words.md) (the candidate
installs through the review). Builds on [ADR 0464](0464-eris-asks-only-before-what-matters.md)
(approval levels) and [ADR 0861](0861-official-apps-install-only-from-the-desks-own-signed-release-list.md)
(the official list).

## Context and Problem Statement

A person on a desk without Docker says "list my docker containers". ADR 0867 makes Docker the
turn's candidate, and Eris installs it, but the install still asks twice: an approval card (the
command is irreversible and runs code) and then Settings › Market's review of its permissions. The
app is the desk's own, signed with the release, and the person named what it does in their own
words. The decision card for the base apps chose: official apps install at once, followed by a
notice with Undo; market apps are confirmed once; both only when the person's own words asked.
How does the runtime know an install is that one, when anything can call `desk.market.install`?

## Decision Drivers

* Only the core knows the turn's candidates and the person's approval level
* No caller, argument or app may claim the exception
* The strictest level the person chose still asks; a market app still has its review
* The person can take it back at once, and is not offered it again that day

## Considered Options

* The core marks the call: `cmd.invoked` carries `officialAsked`, and the hold lets it pass
* The runtime checks the catalog and the turn itself
* Keep the review, preselect Install

## Decision Outcome

Chosen option: "the core marks the call", because only the core holds the turn's candidates and
the level, and a field of `cmd.invoked` set by the core, as `fileOpenGranted` is, cannot be sent by
a caller.

* **Asked.** Eris's `desk.market.install` of kind `app` and an id the desk wrote as a candidate of
  this turn (exactly), provided by the desk's runtime, while `eris.approvals` is `important` or
  `never`: the hold lets it through with no card (logged as `allowed` with reason `level`) and its
  `cmd.invoked` says `officialAsked: true`. At `every`, or for any other id, the card and the review
  are as before. Another agent's level is `every`, a brain.run turn and a routine have no candidate.
* **At once.** On `officialAsked` the runtime reads `market.list`, takes this release's listing
  (signer `release`, state `available`) and calls `app.install` with the permissions the listing
  declares and the bundle it names. Already installed: it answers so and installs nothing. The same
  app asked twice at once installs once. No network, a bundle that does not match, a full disk: it
  answers why, posts nothing, and Eris says it plainly. Another market's listing or an update: the
  person gets it in Settings › Market.
* **The notice.** The runtime's own, on its status line and in the history: it names the app in the
  desk's language (a warning when it did not start) with Undo, `desk.market.undo-install`, a desk
  command only the person runs from the notice, for an app of the catalog only: it removes
  the app (`app.remove`: folder, grants, store, secrets, lock line), asks first when a window holds
  unsaved work, and keeps the person's no for the day (`market.declined`, as a cancel does). Pressed
  again it removes nothing. Pressed from the history once the person has installed the app again
  themselves (its install's `why` is `person`, ADR 0930), it removes nothing, keeps no no, and says
  in the desk's language to remove it in Settings › Apps: that install is not the one the notice
  names (#1984).
* **Eris says so.** The install answers `official: true`; its description tells her to say the app
  is installed and that the notice can undo it.

### Consequences

* Good, because "list my docker containers" ends with the containers in one turn, with no card and
  no window, and one press takes it back.
* Good, because nothing but the core's own check can skip the review: an app, a page, a file or a
  routine still cannot lead to an install (ADR 0867's refusal stands), and `every` still asks.
* Bad, because a line that only mentions an app ("a poem about docker") makes a candidate, and a
  brain that takes it now installs it with no card; the check of that errand catches it, the notice
  undoes it, and the next task measures and lowers false offers.
* Bad, because the permissions an official app declares are granted with no one reading them; they
  are the release's, signed with the desk, and Settings › Apps shows them.
* Neutral, because `specs/bridge` gains an optional field; older runtimes ignore it and review.

## More Information

Issue #1927. Code: `crates/desk-core/src/official_tools/asked.rs`, `approval_level.rs`, `core_cmd.rs`;
`packages/runtime/src/official/asked.ts`, `policies/app-tools.ts`, `policies/market-declined.ts`.
Tests: `crates/desk-core/tests/official_at_once.rs`, `errands_offered.rs`;
`packages/runtime/src/official/asked.test.ts`, `policies/market-tools.test.ts`.
`docs/security/threat-model.md` (Markets and installs) and MKT-09 in `docs/ko/desk-requirements.md` say the
rule. `docs/ko/desk-structure.md` needs no change: the market's place in the design is the same.
