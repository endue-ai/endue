---
status: accepted
date: 2026-12-11
decision-makers: Team endue
---

# Computer use on Linux goes through AT-SPI, the desktop portal on Wayland and XTest on X11

## Context and Problem Statement

`desk-computer` (ADR 0120) answered `unsupported` for every call on Linux. Eris must read and operate
other apps there as far as the session allows, and say what it does not allow (#1125, part of #1094).
Linux has two display stacks: on X11 any client may capture and inject input; on Wayland a client sees
nothing of others except through the XDG desktop portal, which asks the person. Interface trees come
from the accessibility bus (AT-SPI) in both. How does the driver reach each, and what does it keep?

## Decision Drivers

* Pure Rust, no C libraries to build against, no `unsafe` outside the macOS module
* No second copy of a crate the workspace already has (`deny.toml` bans duplicates)
* The portal asks once, not at every start
* Every refusal in words the person can act on
* The same `Control`, guard, rate limit and stop key as on macOS

## Considered Options

* `atspi` and `ashpd` crates (zbus 5, async-std or tokio) for AT-SPI and the portals
* zbus 6 (already in the lock through desk-sys) spoken directly, on a Tokio runtime of the driver's own
* libatspi and libportal through FFI
* Screenshots on Wayland from the ScreenCast stream (PipeWire) or the Screenshot portal
* Input on X11 through XTest (x11rb), or through the portal there too

## Decision Outcome

Chosen: zbus 6 directly, the Screenshot portal, and XTest on X11.

* **Session.** `WAYLAND_DISPLAY` is Wayland (with `DISPLAY` too: that is XWayland), else `DISPLAY` is
  X11, unless `XDG_SESSION_TYPE=x11`. With neither, every call answers `unsupported` naming both.
* **D-Bus.** zbus 6 with its `tokio` feature, as desk-sys uses it, on one worker thread the driver
  starts and keeps; a blocking call hands its future over and waits, at most 1.5 s per message (6 s a
  step, 3 minutes for a portal dialog). The `atspi` and `ashpd` crates would bring zbus 5 beside 6.
* **Tree.** AT-SPI's registry lists the apps (pid from the bus); paths are child indexes below the
  application, as on macOS. Roles, actions and states read in AX words, the AT-SPI role as subrole.
* **Wayland input.** A RemoteDesktop session with a ScreenCast source (absolute motion needs a
  stream), persist mode 2. Its restore token is kept in the desk's data folder,
  `$XDG_DATA_HOME/ai.endue.desktop/computer-portal-token` (mode 0600), beside the app's other state
  (`desk_ipc::data_dir`); a refused token is forgotten. Keys and text are keysyms.
* **Wayland screen.** The Screenshot portal, not interactive; its file is read and deleted. Displays
  are the session's streams; windows come from AT-SPI; one window alone cannot be captured.
* **X11.** x11rb (already in the lock through winit): RandR, EWMH, GetImage and XTest. Text a layout
  lacks is typed on a spare keycode mapped for the moment, as xdotool does. GTK 4 answers frames
  relative to its window there; a window at the origin with the size of one of its app's X windows is
  moved onto it, with everything below it.
* **Permissions.** `Permissions` keeps its two fields: Accessibility is the bus reachable with
  assistive technologies on and input available; Screen Recording is X11, or the Screenshot portal
  present. `request` turns assistive technologies on and starts the portal session; `open_settings`
  answers in words, since Linux has no one page for these.

### Consequences

* Good, because nothing new is compiled: zbus, x11rb and tokio were in the lock; no C library, no `unsafe`.
* Good, because the portal asks once per person and desktop, and revoking it there works.
* Bad, because without PipeWire a screenshot on Wayland goes through a file and may show the desktop's
  own dialog the first time; GNOME saves it in Pictures before the driver deletes it.
* Bad, because on Wayland Hide and Quit answer `unsupported`, `pointer_position` is unknown, and
  frames may be relative or zero where the compositor hides window positions.
* Bad, because typing a character the keyboard layout lacks depends on the compositor mapping its
  keysym on Wayland; that is a manual check (`docs/qa/computer-linux.md`).
* `Command` is Super, `Option` is Alt, as the Windows driver has them (#1124).

## More Information

Issue #1125; ADR 0120 (desk-computer), ADR 0123 (grants and approvals); `docs/qa/computer-linux.md`.
