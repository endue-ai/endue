---
status: accepted
date: 2026-12-12
decision-makers: Team endue
---

# Eris picks the sound output, the input source and what plays, and the rest of the menu bar answers with its pane

## Context and Problem Statement

ED-30 (#1324 of #1094) audited the menu bar and Control Center against `system.*`. Volume, mute,
appearance, the radios, brightness, do-not-disturb and the power acts had commands (ADR 0465,
ADR 0470, ADR 0471). The sound output device, the keyboard input source and the media keys had none,
and the keyboard's backlight, Night Shift, True Tone and Low Power Mode gave no answer at all.
`specs/bridge/v0/system.schema.json` still said every call was unsupported off macOS, which has
been wrong since Linux and Windows implemented it (ADR 0492). How does an agent reach these
controls, at which tier (#716), and what does it say where the system has no way?

## Decision Drivers

* One system for the page, the palette and every agent (ADR 0465, ADR 0470)
* Only public interfaces and the system's own programs, by full path with fixed arguments (ADR 0461,
  ADR 0471); never a private framework or a third-party tool
* A card only where it protects something (#716): these all can be taken back
* What the desk cannot do answers `unsupported` and offers the system's own pane

## Considered Options

* Private frameworks (MediaRemote for what plays, CoreBrightness for Night Shift and True Tone, the
  keyboard backlight's private client, `pmset` under an administrator for Low Power Mode)
* Third-party tools (SwitchAudioSource, `im-select`, `nowplaying-cli`) found on PATH
* Public calls for what has them, the pane for the rest

## Decision Outcome

Chosen option: public calls for what has them, the pane for the rest.

`system.state` gains `outputs` (the devices with an output stream that the system does not hide,
each by id and name, and the current one) and `inputSources` (the enabled keyboard input sources the
person can pick, and the current one), each absent where the system cannot list them. `system.set`
gains `output` (sound group) and `inputSource` (appearance group: no new group, so no grant changes;
the input source is how the computer takes the person's typing, as the appearance is how it shows
itself). An id the system does not list is `not_found` and nothing changes. `system.act` gains
`play-pause`, `next` and `previous` (sound group). `SystemPane` gains `sound` (sound), `keyboard`
(appearance) and `battery` (power). An `unsupported` answer for a pick or a key names its pane.

`endue.system` adds `output`, `input-source` (with Undo through `restore`, which puts back only what
the change moved), `play-pause`, `next` and `previous` (a notice offers the key that takes it back),
and `keyboard-backlight`, `night-shift`, `true-tone` and `low-power`, which answer
`{ unsupported: true, pane }` (keyboard, displays, displays, battery) on every system and call
nothing. Tiers: none of them waits. A pick is tier 2: no card, a notice with Undo. A media key is
tier 1 when the person's line names it and tier 2 otherwise; both run without a card, and the app's
notice for an agent's key offers the key back.

### macOS, per control

| Control | How |
| --- | --- |
| Output devices, read and set | Core Audio's HAL (`kAudioHardwarePropertyDevices`, the device's UID and name, `kAudioHardwarePropertyDefaultOutputDevice`), a public C API |
| Input sources, read and set | Text Input Sources (`TISCreateInputSourceList`, `TISSelectInputSource`) in `osascript -l JavaScript`: TIS must run on a main thread, which osascript has and the bridge's threads do not; the id is an argument, never script |
| Media keys | A system-defined event of subtype 8 with the keyboard's own key numbers (play 16, fast 19, rewind 20) posted to the HID tap, in `osascript -l JavaScript`, under the desk's Accessibility grant; the system routes it to whatever app plays now |
| Keyboard backlight, Night Shift, True Tone | No public interface: `unsupported`, the Keyboard or Displays pane |
| Low Power Mode | Only `pmset` as an administrator: `unsupported`, the Battery pane |
| Sound, Keyboard and Battery panes | `open x-apple.systempreferences:` with each pane's extension id |

Linux and Windows answer `unsupported` for the picks and the keys until they implement them; the
default `System` methods say so, and the app offers the pane.

### Consequences

* Good, because Eris moves sound to the headphones, switches to the Korean keyboard or pauses
  whatever plays in one step, and the person can take each back.
* Good, because nothing depends on an interface Apple can move without notice.
* Bad, because the keyboard's backlight, Night Shift, True Tone and Low Power Mode take the person's
  click in the pane; a Shortcuts adapter (ADR 0640) is the way the person can hand them over.
* Bad, because the media keys and the input source go through osascript: about a tenth of a second
  each, and the keys need the Accessibility grant the brightness keys already need.

### Confirmation

`crates/desk-sys/tests/system.rs` and the unit tests of `system::mac_keys` and `system::mac_audio`,
`crates/desk-core/tests/system_devices.rs`, `apps/system/tests/devices.test.ts`. A by-hand run of
`a_mac_picks_and_reads_back_the_output_and_the_input_source` on a Mac switches the output and the
input source, reads them back and puts them back, and pauses and resumes what plays.
