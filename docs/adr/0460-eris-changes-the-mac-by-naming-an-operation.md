---
status: accepted
date: 2026-12-09
decision-makers: Team endue
---

# Eris changes the Mac by naming an operation, and its privacy and security settings stay the person's

## Context and Problem Statement

The person asked for Eris to control macOS itself, not only the apps on it. The desktop epic (#1094)
gives her named operations: `system.state`, `system.set` and `system.act` (#1097), the commands of
`endue.system` over them (#1098, #1099) and other apps' windows (#1101). Those tasks decide the
names, the groups and the tiers. They leave three things open. What happens to a setting no
operation covers? May she reach it through the screen instead, where ADR 0123 lets her press through
System Settings one card at a time and the core keeps agents off the desk's own windows only? And
may a model write a script for what is missing?

## Decision Drivers

* A change says what it is, not how: one operation, the same every time
* No model decides whether its own act is safe (ADR 0432)
* What guards the computer must not be changed by what it guards against
* A person without hands still reaches every setting by voice (ADR 0444)
* An operation that is missing shows as missing, and is not worked around

## Considered Options

* The screen for whatever no operation covers, one card per press
* A script Eris writes (AppleScript or shell), each run reviewed on a card
* Named operations only; for the rest she opens the pane, and the panes and dialogs that guard the
  computer are closed to every agent

## Decision Outcome

Chosen option: "named operations only", because an operation can be listed, tiered, undone and
tested, and a script a model wrote, or a walk through System Settings, can be none of these.

* **Named operations only.** A change to the system is one of the operations the bridge names. Each
  runs a fixed way: an API in process, or one fixed command of the system's tools by full path, as
  #1097 lists per act. No text a model wrote runs as a script or a command, on a card or without one.
* **No operation, so the pane.** Where macOS offers no supported way, or no operation exists yet,
  Eris says so and opens the settings pane for the person, as #1099 has it for radios, brightness
  and Focus. No private interface is used.
* **Never hers.** Privacy & Security (her own permissions among them), passwords and the keychain,
  users, disk encryption, the firewall, installing or updating software, and anything that asks for
  an administrator's password. She may open the pane; the change is the person's.
* **The screen closes the same doors.** An agent's `computer.*` act that reaches the Privacy &
  Security pane or the system's password and consent dialogs is refused, as an act on the desk's own
  windows is (ADR 0123). A spoken command is the person's own act (ADR 0444) and is not refused.
* **Signing.** The app declares what Apple Events take: the hardened runtime's entitlement and the
  usage description. Restart, shut down and log out need them (#1097), and today's entitlements and
  Info.plist name neither.

### Consequences

* Good, because an agent that was misled can neither write a script nor give itself a permission.
* Good, because what Eris cannot do is said, with the pane one press away.
* Good, because the spoken path keeps every setting in reach of a person without hands.
* Bad, because only what is listed can be done: the long tail of settings ends at the pane.
* Bad, because an agent can no longer help inside the Privacy & Security pane at all, not even to
  point at the switch; it can only open the pane.
* Bad, because the closed panes and dialogs are told apart by what macOS calls them, which a macOS
  release can change. Until the check is brought up to date it then refuses too little.
* Bad, because macOS asks for Automation consent the first time an operation needs Apple Events.

## More Information

Epic #1094; names, groups and tiers are #1097, #1098, #1099 and #1101's, and this page decides none
of them. ADR 0461 (#1132) says which path a line takes to an operation. Found on 2026-12-09: the app's
entitlements and Info.plist name no Apple Events, and the core's only closed windows are the desk's
own (`crates/desk-core/src/computer/act.rs`). Not decided here: running a shortcut the person made.
`docs/ko/desk-structure.md` has no section on computer use to update.
