---
status: accepted
date: 2026-12-12
decision-makers: Team endue
---

# Eris offers a missing permission once a day, and walks through setup on request

## Context and Problem Statement

ADR 0643 gave the desk one list of the system's permissions and what each is for. A request that
fails for want of one still leaves the person guessing: her answer says it did not work, not what
would fix it. And a person setting the desk up has no guided way through the permissions their
features need. How does Eris say, at the moment it matters, which permission a line needed and
offer to open it, without nagging, and how does she walk the person through the rest? (#1347)

## Decision Drivers

* An offer only when a permission really is off, never a guess from the words of a line
* At most once a day per permission, kept on this computer
* Answered in words, like her other offers; granting stays the person's, in the system's own
  prompt or page
* A permission never asked has no place on the system's page yet, so opening it must ask
* No new event: what the desk already hears of a turn is enough

## Considered Options

* After the fact: a command of the turn answered an error, and system.access says a permission it
  rests on is off
* Before the fact: guess the permissions a line needs from its words and check them first
* The core publishes a new event when a call fails for want of a permission

## Decision Outcome

Chosen option: after the fact, in the runtime, because `brain.turn` already carries each command's
`tool-result` with `ok: false` (her turns and short lines alike), and system.access tells whether a
permission is really off. A guess from the words offers when nothing failed, and a new event needs
the core to tell a missing permission from every other `permission_denied`.

* **Which permissions a command rests on** is the runtime's table by command family
  (`eris/access-offer.ts`): a computer look or a screenshot, Screen Recording; other computer
  commands, Accessibility then Screen Recording; `desk.calendar.*`, Calendar; `desk.reminders.*`,
  Reminders; `desk.contacts.*`, Contacts. The first of them that system.access says is `denied` or
  `restricted` is the one she names.
* **The offer** waits until the turn ends (`completed` or `error`), so it follows her own answer:
  one line naming what failed and the permission, and one of her offers answered in words (ADR
  0625). Yes runs `system.accessOpen`. The local day of each offer is kept in the desk's storage
  (`eris-access-offered`), so a permission is offered at most once a day.
* **system.accessOpen asks for a need never asked** (`notAsked`): the source's own request shows the
  system's prompt, and the result says `asked: true`. A need asked before still opens its page.
  Settings › Eris voice › What Eris needs shows Allow for such a need.
* **"Eris 설정"** (and its five other languages, as the whole line) is a talk-line route to
  `desk.eris.setup`: she names how many permissions are off or never asked, then offers each in turn
  with what it is for. A follower (ADR 0629) reads the answer first: yes opens or asks, no or "다음"
  goes on, later stops; at the end she says what she can do now (ADR 0643). `unknown` permissions
  stay in Settings, as she cannot tell whether they are off.
* **The first time Listening is on** with the microphone allowed, she offers the walk once
  (`eris-setup-offered` in the desk's storage).

### Consequences

* Good, because the offer names the right permission only when it is the reason, and the person
  answers it in a word.
* Good, because a permission never asked is granted from the walk or Settings in one step.
* Bad, because a failure in a command family the table does not know brings no offer until a row is
  added.
* Bad, because a turn that fails twice for two permissions offers only the first; the next failure
  offers the other.
* Neutral: asking for a never-asked need blocks the call until the person answers the system's
  prompt, as `audio.capture.start` already does.

## More Information

Issue #1347. Amends [ADR 0643](0643-eris-lists-the-permissions-she-needs-and-what-each-is-for.md):
Open on a never-asked need asks for it. By-hand checks on a Mac: `docs/qa/eris-needs-mac.md`.
