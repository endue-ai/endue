---
status: accepted
date: 2026-12-12
decision-makers: Team endue
---

# Eris hides an app, empties the Trash and ejects a disk, each in its own tier

## Context and Problem Statement

A person hides an app from the Dock, empties the Trash from the Finder and ejects a disk from the
Finder's sidebar. desk-computer could already hide an app (`AppOp::Hide`) on every driver, but no
bridge method or agent command reached it, and nothing in the desk could empty the Trash or eject a
disk (#1325, ED-31 of #1094). The three acts differ in what they cost when they are wrong: a hidden
app comes back when it is shown, an ejected disk when it is connected again, and an emptied Trash
never does. #1094's tiers say who is asked for each. Where do they live, and how is the one that
cannot be taken back kept from running without the person?

## Decision Drivers

* The tiers of #716 and #1094: a change that can be taken back asks nothing (tier 2); one that
  cannot asks once per act (tier 3), and nobody approves for a person who is not there (ADR 0500)
* What the system refuses is the system's: a disk in use is not forced off
* No test empties a real Trash or ejects a real disk
* `system.*` belongs to another lane at the same time; these acts stay out of it

## Considered Options

* Put the Trash and the disks under `system.act`, as more acts of the computer itself
* Methods of their own under `computer.*`, served from desk-sys, with each tier where it already
  lives: the computer act pipeline for the hide, the command's `irreversible` flag for the Trash

## Decision Outcome

Chosen: methods of their own under `computer.*`.

* **Hide.** `computer.apps.hide` takes a running app's pid under `computer:control` for that app,
  through the same pipeline as activate and quit. It asks for no card, as a move does: showing the
  app again undoes it. It borrows activate's approval action, since it never shows a card.
  `endue.computer.hide` finds the app by name, bundle id or pid.
* **Disks.** desk-sys `volumes` (under the `system` feature) lists the disks that can be ejected
  (disk images and external or removable disks mounted under /Volumes, never the startup
  disk) through `diskutil info`, and ejects one through `diskutil eject`. `computer.volumes.list`
  reads under `computer:see`; `computer.volumes.eject` acts under `computer:control` for the Finder
  (a scope whose apps leave the Finder out may not) and asks for no card. A path that is not an
  ejectable disk now is `not_found` before the system is asked; the system's refusal is the answer
  as it said it.
* **The Trash.** `computer.trash.empty` empties it through the Finder's own Empty Trash
  (`osascript`; macOS asks the person once to let the desk control the Finder) and answers how many
  items it held. An agent never calls it itself. `endue.computer.empty-trash` is an irreversible
  command, so cmd.invoke holds every call for the person's approval with no lasting answer
  (ADR 0641), and a routine's run without the person holds it until they are back (ADR 0500). Only
  `endue.computer` may name that invocation in `computer.trash.empty`, and only once.
* **Elsewhere.** Linux and Windows answer `unsupported` for the disks and the Trash, in words that
  point at the file manager; hide works where their drivers already do it.

### Consequences

* Good, because each act asks exactly what its tier says, through mechanisms that already hold
  elsewhere: no new approval kind and no new permission.
* Good, because the tests run on `FakeVolumes`, and the macOS commands are plain functions tested
  by what they run.
* Bad, because a network share that `diskutil info` cannot describe is not listed, so it cannot be
  ejected this way yet.
* Bad, because a tier 2 act should offer Undo on a notice; hide and eject do not yet.
* Bad, because emptying the Trash needs the Automation permission for the Finder the first time.

## More Information

Issue #1325. `crates/desk-sys/src/volumes*.rs`, `crates/desk-core/src/computer/volumes.rs`,
`apps/computer/ui/disks.js`, `specs/bridge/v0/README.md` (computer.apps.hide, computer.volumes.*,
computer.trash.empty).
