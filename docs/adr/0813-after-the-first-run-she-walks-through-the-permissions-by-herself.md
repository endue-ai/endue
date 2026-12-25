---
status: accepted
date: 2026-12-18
decision-makers: Team endue
---

# After the first run she walks through the permissions by herself

Builds on [ADR 0644](0644-eris-offers-a-missing-permission-once-a-day-and-walks-through-setup.md)
("Eris 설정", the walk asked for in words) and
[ADR 0809](0809-one-press-in-the-first-run-sets-up-what-eris-suggests.md) (one press in the first
run).

## Context and Problem Statement

The first run asks for the microphone only. Accessibility, Screen Recording and the calendar are
never asked, so her work on the screen and with the calendar fails the first time, then offers
the permission once a day. "Eris 설정" walks through them, but each step waits for a yes and
moves on as soon as the page opens, before the person turned the switch, and says nothing when it
is on. Screen Recording ends with the system's "Quit & Reopen", after which the walk is gone. The
person wants one press to set the desk up, and to be taken through the rest.

## Decision Drivers

* The press of "Start as suggested" is the yes to the walk; no yes per step
* The system's switches stay the person's: she opens the page, never clicks it (the system ignores
  input that is not the person's)
* What a permission gives is said the moment it is on
* A restart the system asks for does not lose the walk

## Considered Options

* A walk that starts after the first run, opens each page, waits for the system's answer and goes
  on by itself, kept across a restart
* Ask the permissions inside the first run, as the microphone is
* Keep "Eris 설정" and offer it after the first run

## Decision Outcome

Chosen option: "a walk that starts after the first run", because the first run stays short and
the walk happens with the desk in view, where what each permission gives can be tried at once.

* The survey names the permissions the walk would go through (`walk`): accessibility, Screen
  Recording, calendar, reminders and notifications, those denied, restricted or never asked. The
  card shows "Afterwards, set up permissions with me (n)", on by default.
* Kept, `desk.setup.finish` marks her offer of "Eris 설정" as made and runs `desk.eris.setup.guide`
  two seconds later, once the first run has closed (`packages/runtime/src/eris/setup-guide.ts`).
  With "Get developer tools" kept too (ADR 0809), the walk waits for the group's review in Settings ›
  Market and starts once `desk.market.get` answered or failed, so no system page opens over the
  review and no "Quit & Reopen" cuts a download.
* Each step: she says what it is for and opens it (`system.accessOpen`: the page, or the system's
  prompt for one never asked), reads `system.access` every 1.5 s, and on "granted" says what she
  can do now and goes on. "다음", "next" or no skips it; later stops. Three minutes without an
  answer ends the walk with how to go on ("Eris 설정").
* Where the walk is, with when its step began, is kept (`eris-setup-guide`). A start within 30
  minutes goes on: a permission now on is said and the walk moves on; otherwise its page opens again.
* `desk.eris.setup.guide` answers the desk and the person (palette) only.

### Consequences

* Good, because one press in the first run ends with the screen, the calendar and reminders working
* Good, because the walk survives the system's "Quit & Reopen"
* Bad, because a page left open without an answer leaves the walk after three minutes
* Bad, because a first run that learned none of her name's sayings has Listening ask for them while
  the walk starts; both speak in the same minute

## More Information

Pointing at the switch over the system's settings (her marks over other apps, ADR 0635) is a later
step; the system's page has no stable place to point at across versions.
