---
status: accepted
date: 2026-12-25
decision-makers: Team endue
---

# The first run asks one thing at a time, in the talk line, with the design system's parts

Amends [ADR 0809](0809-one-press-in-the-first-run-sets-up-what-eris-suggests.md) (one press answered the microphone
and the card together) and builds on [ADR 0605](0605-the-first-run-shows-the-shells-eris.md) (the first run draws the
desk's own frame). The look is [ADR 0265](0265-the-endue-look-follows-endue-ai-design.md)'s.

## Context and Problem Statement

A hands-on pass of the first run on 2026-12-25 found that it asked more than it had to, and in places of its own:

* The microphone question carried the card of what Eris would switch on. "Use my microphone" was also "Start as
  suggested", and "Not now" threw every choice of the card away, the login item and the briefing among them.
* The first task was typed into a form under her, while the frame's talk line, drawn right below it, looked like a
  second field and took nothing.
* Her question about two meetings that overlap was answered along the bottom edge, far from the card naming the two.
* It asked the person's name, which endue ID gives once they sign in.
* Its controls were its own: buttons sized by the page, a gold fill for a chosen card, a row of dots for progress,
  boxes for switches, while the desk has one design system.

How does the first run ask only what it must, where the person will answer Eris afterwards, in the desk's own parts?

## Decision Drivers

* One question, one answer: no press decides two things
* The person learns the one place they will talk to Eris in
* An answer stands where the eye already is
* Nothing is asked that the desk comes to know anyway
* One filled button a question, and no control the kit does not have

## Considered Options

* Keep the one press and add a third answer, "microphone only"
* The microphone and the card as two questions
* A form under her for the first task, with the talk line dimmed
* The talk line takes the answers
* The name asked only of a person who does not sign in

## Decision Outcome

Chosen options: "two questions" and "the talk line takes the answers", because a third answer still makes one press
mean two things, and a dimmed line still shows two places to type. The name is not asked at all: a person who stays
local is "Local user" on the bar, as before they had typed anything.

* **The microphone, then the card** (`meet.js`, `flow.js`). The scene `setup` follows `microphone` and comes before
  `hey`. "Start as suggested" is the filled button and keeps the card as it stands, "Start with these" once a switch
  was turned; "Switch nothing on" sends every switch off, her name too. Her name's row is offered only where the
  microphone was allowed. A desk that serves no survey has no card and the scene passes. Her question is a line of
  its own, `say.setup`, recorded in English and Korean like the rest.
* **No name.** The state keeps none. A finished first run greets by the endue ID's display name once signed in, by
  the name an older first run kept, else by the hour alone (`main.js`). Subtitles know the person by the account's
  name too. A first run that an older desk quit at its name question picks up at `setup` (`resumeAt`). The
  recordings `say.ask` and `say.nice.plain` are gone, and `say.yours.plain` is `say.yours`.
* **The talk line** (`line.js`). Asleep it is disabled and reads "Talk to Eris". A question wakes it with its own
  accessible name and an example as placeholder, and gives it the focus; Enter answers; with the microphone on, what
  she hears fills it. The examples are chips just above it. One text field is on the screen, never two.
* **Answers in the card.** "Move 10:30" (filled) and "Leave it" (quiet) stand in the overlap card.
* **The kit's parts.** Every button is `.desk-btn`, one `primary` a question and `quiet` the way out; examples are
  `.desk-chip`; the card is two `.desk-list` columns whose switches are `.desk-check` with `role="switch"` in
  `.desk-setting` rows; a source's state is a `.desk-badge` and a chosen source takes the hover surface; found files
  are `.desk-row`s in a `.desk-popover`; progress is `.desk-stages`; a built screen is a `.desk-card`; notes are
  `.desk-hint`. The way on from the sources is quiet "Later" until something is chosen, then the filled
  "Connect 2 and continue".
* **Words.** The card's headings say what they list in the desk's six languages ("Agents on this computer",
  "Features to turn on"), in place of a spoken aside. In Korean her question about the layout says "창 배치" and
  "저장", and is recorded again.

### Consequences

* Good, because Not now on the microphone keeps the login item, the briefing and the permissions walk.
* Good, because the first thing a person types into is the thing they will type into every day.
* Good, because a theme or a design system restyles the first run with the rest of the desk.
* Bad, because a person who wants everything presses twice where one press did.
* Bad, because a person who never signs in is not greeted by name.

## More Information

`docs/ko/first-run-scenario.md` scenes 3 and 4 (the microphone, the name) and scene 8 (the first task) describe the
flow before this decision and are to be brought in line by its owners. Tests: `apps/onboarding/tests`,
`packages/runtime/e2e/onboarding.spec.ts` and `first-run-*.spec.ts`.
