---
status: accepted
date: 2026-12-11
decision-makers: Team endue
---

# Radios, brightness, do-not-disturb and keeping awake go through system.*, and the pane is the way where the system has none

## Context and Problem Statement

ED-05 (#1099 of #1094) asks Eris to say which network the computer is on and which devices are
connected, turn a radio on or off, set the brightness, turn do-not-disturb on and keep the computer
awake while a long run works. No code reached any of these. macOS offers a supported tool for some
of them and nothing for others: Bluetooth's power, the brightness's level and Focus have no
built-in command, and the third-party tools that do them (blueutil, brightness) use private
frameworks. What does the desk do where the system has no way, and what does each change cost the
person?

## Decision Drivers

* One system for the page, the palette and every agent (ADR 0465, ADR 0470)
* Never a private interface or a third-party binary: they break with each macOS release
* Joining a network and pairing a device stay the person's (their passwords, their devices)
* A card only where it protects something (#716): a radio off can cut Eris off mid-task
* A hold on sleep must end on its own: the run's end, a time limit, the desk quitting

## Considered Options

* Private frameworks (CoreWLAN power, IOBluetooth, DisplayServices, the Focus store)
* Third-party tools found on PATH
* Only the system's own tools, `unsupported` elsewhere, and the settings pane as the way

## Decision Outcome

Chosen option: only the system's own tools, by full path with fixed arguments (ADR 0461). A change
with no supported way is `unsupported` and changes nothing; the app's command answers
`{ unsupported: true, pane }` and the agent offers the person that pane (`open-settings`), which
never opens on its own. There is no command to join a network or pair or forget a device.

`SystemGroup` gains `radios` (Wi-Fi, Bluetooth) and `focus` (do-not-disturb); the brightness is
`display` and the awake hold `power`. Tiers: brightness, do-not-disturb, the hold and the panes need
no card. An agent's radio change names its invocation, as an act does (ADR 0470): it runs when the
line of its turn names the radio (a short English and Korean word list) or a radio change was already
approved in that turn, and waits once for the person otherwise. When the brain in use is remote
(endue AI, Claude, Codex), the Wi-Fi-off card says Eris stops answering until it is back.

A hold (`keep-awake`) has a reason, at most 720 minutes (60 by default) and optionally a run: it
shows on that run (`RunItem.awake`) and ends when the run ends. `caffeinate -w <desk pid> -t <s>`
ends with the desk too. A new hold replaces the one before.

### macOS, per act

| Act | macOS 15 and 26 | How |
| --- | --- | --- |
| Wi-Fi power, read and set | supported | `networksetup -getairportpower` / `-setairportpower` on the Wi-Fi device |
| Wi-Fi network name | supported, may be hidden | `networksetup -getairportnetwork`; macOS 15 and later can hide it, then it is absent |
| Bluetooth power and devices, read | supported | `system_profiler SPBluetoothDataType -json` |
| Bluetooth power, set | no supported way | `unsupported`; the Bluetooth pane |
| Brightness, set | supported | System Events brightness keys, the system's 16 steps (the desk's Accessibility grant) |
| Brightness, read | no supported way | absent from the state |
| Do-not-disturb, read and set | no supported way | absent; `unsupported`; the Focus pane |
| Keep awake | supported | `caffeinate -i -w <pid> -t <seconds>` |
| Settings panes | supported | `open x-apple.systempreferences:<extension id>` |

The table is what the desk does on both releases; a by-hand check on a Mac confirms it before
release. Linux and Windows (ADR 0492) answer `unsupported` for all of these for now.

### Consequences

* Good, because nothing breaks when Apple moves a private framework, and the person sees the
  system's own pane for what the desk cannot do.
* Good, because a radio off never surprises the person mid-task, and Eris says why before going
  quiet.
* Bad, because Bluetooth off and Focus take the person's click; a Shortcuts adapter (proposed, not
  decided) could do them later through a shortcut the person made.
* Bad, because the brightness keys are relative: the level lands on the nearest of 16 steps and the
  state cannot read it back.

### Confirmation

`crates/desk-sys/tests/system.rs` and `system::mac_more`'s unit tests (commands and parsers),
`crates/desk-core/tests/system_more.rs` (groups, unsupported, panes, the hold and its run, the
radio tier and the Wi-Fi-off card), `apps/system/tests/more.test.ts` and
`apps/permissions/tests/approval-offline.test.ts`.
