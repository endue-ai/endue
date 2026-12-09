---
status: accepted
date: 2026-12-09
decision-makers: Team endue
---

# Eris changes the Mac by naming an operation, and a table decides what it waits for

## Context and Problem Statement

The person asked for Eris to control macOS itself, not only the apps on it. Today she operates apps
through the screen (ADR 0120, ADR 0123): look, click, type. A system setting is reached the same way,
through System Settings, one approval card per press. Hands-free use has fixed system commands for
sound, the appearance, the lock, a screenshot, restart and log out (ADR 0444), reached by a spoken
line only; brightness and Do Not Disturb have none, and another app's window can be read but not
moved. How does Eris change the system itself, what may she change unasked, and what may she never
change?

## Decision Drivers

* A change says what it is, not how: one operation, one answer, the same every time
* No text a model wrote runs as a script or a command (ADR 0432, ADR 0444)
* No model decides whether its own act is safe (ADR 0432)
* Approval only where it matters: what cannot be taken back, or cuts the person off
* One Stop for everything she does on this computer (ADR 0123)
* Testable on Linux CI with a fake; no test changes a real setting

## Considered Options

* The screen as the only way: System Settings through look and click
* Eris writes AppleScript or shell, each run reviewed on a card
* A typed `system.*` namespace of named operations, each run a fixed way, under a table of tiers
* A separate signed helper that runs as root

## Decision Outcome

Chosen option: "a typed `system.*` namespace", because a named operation can be listed, tiered,
undone and tested, and a script a model wrote can be none of these.

* **The namespace.** `system.*` in the core, its contract first (`specs/bridge/v0`). Reads take
  `system:read`, changes `system:control`; both carry the domains they cover: sound, display, windows,
  power, network, focus. The drivers live in a new crate `desk-system` (a `System` trait, `os()`, a
  fake) beside desk-computer. Every change checks the stop flag `computer.stop` raises.
* **How an operation runs.** A ladder, the most direct rung first: the system's own API in process;
  one fixed command of the system's tools by full path; a shortcut the person made and allowed by
  name; a fixed accessibility recipe kept per macOS version; last, the settings pane opened for the
  person. No rung takes text from a model.
* **Tiers.** One table in the crate decides, and what it does not know waits.
  * Reading (battery, displays, the network's state, storage): no card.
  * Reversible and seen at once (volume, mute, the output device, the appearance, brightness, another
    app's window, display sleep, keeping awake, the lock): no card once the person turned the domain
    on. Each shows one line with Undo, which restores the value read before the change (ADR 0373).
  * What cuts the person off or cannot be taken back (Wi-Fi or Bluetooth off, Focus, sleep, restart,
    shut down, log out, emptying the Trash): a card every time. Wi-Fi off also cuts Eris from her
    brain, so she could not take it back.
  * Never: Privacy & Security (her own permissions among them), passwords and the keychain, users,
    disk encryption, the firewall, installing or updating software, and anything that asks for an
    administrator's password. She opens the pane and stops.
* **The screen closes the same doors.** An agent's `computer.*` act that reaches the Privacy &
  Security pane or the system's password and consent dialogs is refused, as an act on the desk's own
  windows is (ADR 0123).
* **Other apps' windows** move through accessibility attributes (position, size, minimized, full
  screen), with the desk's halves and quarters (ADR 0128) as named places.
* **Voice.** desk-handsfree's system commands run through the same drivers. A spoken command stays
  the person's own act (ADR 0444).
* **Public APIs first.** Where macOS offers none (a brightness level, Bluetooth power, Focus), the
  operation answers `unsupported` and the line ends at the pane, until a spike has measured a way on
  every macOS the desk supports.
* **Signing.** The app declares what Apple Events take (the hardened runtime's entitlement and the
  usage description). Operations prefer APIs in process, which ask for no Automation consent.

### Consequences

* Good, because "volume to 30" is one call: no screenshot, no clicks a model chose, and the same
  operation serves a spoken line, a typed one and Eris.
* Good, because an agent that was misled gains only changes that are seen and undone in one press,
  and can write no script.
* Good, because the fake lets the core, the bridge and Eris's tools be tested without a Mac.
* Bad, because it narrows ADR 0123's "every act of an agent waits": in a domain the person turned
  on, a reversible change runs unasked. The rate limit and the stop key still hold.
* Bad, because only what is listed can be done; the rest still goes through the screen or ends at
  the pane.
* Bad, because a recipe can break with a macOS release. It is kept per version and falls back to
  opening the pane.
* Bad, because macOS asks for Automation consent the first time an operation needs System Events.
* Bad, because only macOS works.

## More Information

Follows ADR 0120, ADR 0123, ADR 0373 and ADR 0444; ADR 0461 says which path a line takes to an
operation. The design of 2026-12-09 found three gaps this closes: the app's entitlements and
Info.plist name no Apple Events, the core keeps agents off the desk's own windows only
(`crates/desk-core/src/computer/act.rs`), and `computer.ax.set` was never wired. To come:
`specs/bridge/v0/system.schema.json`, `crates/desk-system`, the core's `system.*`, tools and a page
in `apps/computer`. `docs/ko/desk-structure.md` has no section on computer use to update;
`docs/architecture.md`'s shell row gains desk-system with the change that adds the crate.
