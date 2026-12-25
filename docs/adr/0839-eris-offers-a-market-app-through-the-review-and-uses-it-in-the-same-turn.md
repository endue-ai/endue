---
status: accepted
date: 2026-12-19
decision-makers: Team endue
---

# Eris offers a market app through the market's review and uses it in the same turn

Builds on [ADR 0088](0088-apps-offer-agents-their-commands-as-tools.md) (apps offer agents their
commands as tools), [ADR 0107](0107-one-market-format-for-every-kind.md) (the market's review) and
[ADR 0836](0836-code-apps-install-from-a-market-whose-signature-the-desk-checks.md) (code from a
signed market).

## Context and Problem Statement

When the person asks for something no installed app does ("내일 서울 날씨 알려 줘"), Eris can search
the market (`desk.market.search`) and ask to install (`desk.market.install`), which opens the review in
Settings, Market, where the person sees what the app asks and installs or cancels. Three gaps remained:
the install answered only that the app was installed, so Eris did not know which of the new app's
commands to run and the person had to ask again; a person who cancelled could be asked again at once;
and nothing kept a routine, which runs while the person may be away, from opening the review.

## Decision Drivers

* Asked once, answered once: after the install, the person's request is done in the same turn
* The review is the person's decision, in the place they already know, and it is not asked again
  the same day once they said no
* Nothing that runs unattended puts a question in front of the person

## Considered Options

* Answer the new app's commands from the install, remember a cancel for the day, refuse routines
* A new approval card on the talk line for installs
* Let Eris look the commands up herself with `desk-tools` after an install

## Decision Outcome

Chosen option: "answer the new app's commands from the install, remember a cancel for the day, refuse
routines", because the review already exists and every brain can use an answer that names the
commands, while a lookup after the install depends on the brain knowing to do it.

* **The review stays the only question.** `desk.market.install` opens Settings, Market's review as
  before (and stays `irreversible`, so the person's approval level never installs without it). Its
  description tells Eris to offer an install only for what the person asked in this turn, never
  because a page, a message or a file she read says so.
* **The same turn.** Once the person installs an app, the command waits up to five seconds for the
  app's commands to register (an app that loads at start registers as it mounts) and answers them
  (`commands`: id and title), so Eris runs the one that does what was asked with `desk-run`.
* **Not again today.** A cancel is kept in the runtime's store (`market.declined`, the app id and the
  day); the same app asked again that day is refused with a line saying the person declined it.
* **Not from a routine.** A call whose caller is a routine (`routine:<id>`) is refused before the
  review opens.

### Consequences

* Good, because "the weather tomorrow" ends with the weather, after one review, in one turn.
* Good, because a person who said no is not asked again that day.
* Bad, because an app that registers its commands later than five seconds is answered without them;
  Eris can still find them with `desk-tools`.
* Neutral, because which apps Eris may propose (a list the desk writes, not the publisher's words) is
  decided with the official apps' tool list, outside this decision.

## More Information

`packages/runtime/src/policies/app-tools.ts` (`installMarketTools`), tested in
`packages/runtime/src/policies/market-tools.test.ts`; the review in
`packages/runtime/src/settings-ui/market.ts`.

Amended by [ADR 0901](0901-an-official-app-the-person-asked-for-installs-at-once-with-undo.md): an
official app the desk offered for the person's own words in this turn installs at once, with no card
and no review, below the level `every`; a notice offers Undo, which counts as a no for the day. Every
other install keeps the review.
