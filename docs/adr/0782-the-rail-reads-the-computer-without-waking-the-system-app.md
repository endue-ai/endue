---
status: accepted
date: 2026-12-17
decision-makers: Team endue
---

# The rail reads the computer without waking the System app

Amends [ADR 0710](0710-the-rail-shows-live-tiles.md) (the rail shows live tiles) and
[ADR 0625](0625-eris-tells-what-matters-from-one-local-feed.md) (Eris's feed), under
[ADR 0456](0456-a-start-opens-what-was-open.md) (a start opens what was open).

## Context and Problem Statement

The rail's sound, battery and radio tiles looked at the computer by running the System app's
commands, `endue.system.state` every 30 s and `endue.system.radios` every 2 min, and Eris's feed ran
`endue.system.state` every 5 min. A command run wakes an app that starts asleep (ADR 0456), and
waking it opens its window. So the System window opened at every start, over whatever the person
had open, and opened again about 30 s after they closed it, taking the keys each time. The app
e2e checks met it as windows covered by System and keys that went to it (#1585). How does the
rail look at the computer without opening a window?

## Decision Drivers

* A look the person did not ask for opens no window and moves no keys
* The tiles still show the sound, the battery and the radios, as often as before
* No new permission that writes: reading only

## Considered Options

* The runtime reads the core's `system.state` itself, with `system:read`
* Look only while the System app has a window
* Let a command run say it needs no window, so it never wakes its app

## Decision Outcome

Chosen option: "the runtime reads the core's `system.state` itself", because the state is the
core's and the System app only passed it on; one grant to read keeps the tiles live and wakes
nothing.

* The runtime caller holds `system:read` (`crates/desk-boot/src/grants.rs`). An app without it is
  still refused.
* `shell/rail-sources.ts` reads `system.state` (and `radios: true` every 2 min); `feed/sources.ts`
  reads it for the battery and the disk. Both look only while the System app is there, as before,
  so the tiles come with it.
* A change made on a tile's card (volume, mute, Wi-Fi, light or dark) still runs the System app's
  command, which the person asked for.

### Consequences

* Good, because a start opens what was open and nothing else, and a closed System window stays
  closed.
* Good, because a look no longer loads the System app's page every 30 s.
* Bad, because the runtime holds one more grant; it reads, and changes still go through the app.
* Bad, because a change made from a card still wakes the System app and opens its window. Making
  those changes through the core needs `system:control` for the runtime, a decision of its own.

## More Information

Issue #1585. Tests: `packages/runtime/src/shell/Rail.test.ts` (a look reads the core and runs no
System command), `crates/desk-boot/tests/desk_folder.rs` (the runtime reads, an app is refused),
`e2e/specs/launch.spec.ts` (a start opens no app's window).
