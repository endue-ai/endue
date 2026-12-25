---
status: accepted
date: 2026-12-25
decision-makers: Team endue
---

# Requests that come together are asked on one sheet, and the first run's sources are the answer

Amends [ADR 0917](0917-a-permission-prompt-has-two-answers-and-allow-lasts.md) (one card a request, two answers) and builds on
[ADR 0809](0809-one-press-in-the-first-run-sets-up-what-eris-suggests.md) (a press in the first run is the person's
yes), [ADR 0335](0335-the-person-asks-to-connect-and-a-card-arms-before-its-keys-answer.md) (a new card waits before keys answer)
and [ADR 0625](0625-eris-tells-what-matters-from-one-local-feed.md) (a no switches a source off).

## Context and Problem Statement

A person who had just finished the first run met three permission cards in a row within seconds: the calendar, the
mail and the weather's hosts, each from the desk itself, each with the same two answers. They came although the
first run had just asked "what may I see?", whatever its answer had been: a source they chose was asked for again,
and so was one they had left out. Each card named its request as the engine does ("Read your items · events",
"Runtime · desk"), and a line under the card said what the answer before had been, on top of the desk's talk line.

How are requests that belong together asked once, and what was answered in the first run not asked again, without a
press granting what the person did not see?

## Decision Drivers

* One question where the person has one decision to make
* An answer given once is not asked for again
* Nothing joins a question under the person's hand
* A request that needs weighing of its own keeps its own card

## Considered Options

* One sheet for a caller's plain requests that wait together
* A request of its own kind in the bridge, `perm.request` with several permissions
* Ask nothing until Eris needs it, in her words
* Keep one card a request, and only shorten its words

## Decision Outcome

Chosen option: "one sheet for a caller's plain requests that wait together", because it needs nothing of the caller
and no change to the bridge: what waits at the same time is what belongs together. Asking in Eris's words was the
other design shown, and was not picked.

* **The sheet** (`apps/permissions/ui/together.js`). The front prompt and the same caller's other plain prompts
  that wait, six at most, are one card: a row a request with its reason and the design system's switch, on. "Allow
  all" answers each row left on with Allow, lasting, and each one switched off with Don't allow, which is listed
  to be taken back as every refusal is. "Don't allow" and Escape refuse them all. With every row off there is
  nothing to allow.
* **What never joins.** A broad request (a shell, the home folder, every command), an app's review, a request that
  offers its parent folder, an agent's, and the two prompts a database connection reviews as one. Another
  caller's requests are another card.
* **Fixed after a moment.** A request joins a card only within two seconds of the card first showing; later ones wait
  for the next card. A card that changed where it stood (a request joined) answers nothing for 500 ms, to the
  pointer as well as to the keys, and gives the focus back to Don't allow.
* **The first run's sources** (`desk.setup.apply`, `sources`). When her question "what may I see?" is answered,
  the first run tells the desk: a source the person chose (the calendar, the mail) the desk reads from then on,
  with a lasting grant to itself as for the microphone; one they left out is switched off where it is read (the
  feed, the briefing), as a no to the desk's own question does. The note under the cards says that what is chosen
  is what Eris reads.
* **Named by what it reads.** `data:read` of named kinds is "Read your events", not "Read your items · events";
  the desk as a caller is "The desk itself", in six languages.
* **Quieter around it.** The line that says what an answer did is for a screen reader only while a card stands,
  unless it holds a button. A briefing with nothing to tell (no forecast, event, mail, run or wait) is made when it
  is asked for and never given by itself.

### Consequences

* Good, because after a first run the desk asks for the weather at most, and after a skipped one asks once.
* Good, because one switch leaves a request out without a card of its own.
* Bad, because a person who pressed "Later" at the sources finds the calendar and the mail switched off in
  Settings, where turning one on asks once.
* Bad, because requests that come more than two seconds apart are still two cards, and a card can turn into a
  sheet within its first seconds on screen.
* Bad, because a quiet day has no morning briefing unless the weather is told.

## More Information

Tests: `apps/permissions/tests/{together,sheet,sheet.dom}.test.ts`, `packages/runtime/src/eris/first-setup.test.ts`,
`packages/runtime/src/briefing/mount.test.ts`, `packages/runtime/e2e/first-run-setup.spec.ts`.
