---
status: accepted
date: 2026-12-11
decision-makers: Team endue
---

# The tray and the clipboard reach Linux, and native apps reach Windows, without a new crate

## Context and Problem Statement

Three holes left Linux and Windows behind macOS (#1128, ED-28 of #1094): the tray was left out on
Linux because `tray-icon` needs a GTK main loop the shell does not run; `desk_sys::clipboard`
answered `unsupported` on Linux; and a native app (`kind: native`, ADR 0154) could not start on
Windows, which has no Unix socket pair. The work area of a display was also read on macOS only.
How does each close, inside the shell's winit and CEF loop, without widening the dependency tree
that `cargo deny` keeps to one version of each crate?

## Decision Drivers

* No crate the lockfile does not already hold, and none under a licence `deny.toml` lacks
* One GTK thread per process: GTK is not thread-safe, and rfd's file dialogs already use it
* `Clipboard::state` never reads the text, and its count changes on every copy, on every OS
* A native app's two connections behave as on Unix: reads and writes at once, closing asks it to
  stop, and nothing it starts outlives its grace

## Considered Options

* Tray: `ksni` (a StatusNotifierItem over D-Bus, no GTK); `tray-icon` on a GTK thread of its own
* Clipboard: `arboard`; `x11rb` and `wayland-client` with wlroots' data-control protocol directly
* Native apps: two anonymous pipes per connection; one duplex named pipe per connection, synchronous
  or overlapped

## Decision Outcome

* **Tray.** `tray-icon` stays, on a thread named `desk-tray` that initializes GTK, builds the icon,
  owns it and runs GTK's main loop; a new language or staged build reaches it through glib's main
  context. That thread then owns GTK's default context, so rfd's dialogs, which post their work to
  it, run there too. `ksni` is under the Unlicense, which `deny.toml` does not allow.
* **Clipboard.** Wayland's `zwlr_data_control_manager_v1` (wlroots, KWin) when the compositor offers
  it, else X11's `CLIPBOARD` through Xwayland or an X session. Each runs a thread that serves the
  desk's copy and counts selections: XFixes' `SetSelectionOwner` events on X11, `selection` events
  on Wayland. `state` reads the offered targets, never the text. Both clients are pure Rust and
  already locked under winit; `arboard` would add `wl-clipboard-rs` and its dependencies and cannot
  say what a copy offers without reading it. Linux has no shared mark for a password: KDE's
  `x-kde-passwordManagerHint` = `secret` is set for a concealed or a transient write and reads back
  as both.
* **Native apps on Windows.** Each connection is a duplex named pipe with a name no one can guess,
  one instance, remote clients refused, the desk's end checked to be connected to the desk's own
  process before it hands the other end on. Both ends are opened for overlapped I/O: a synchronous
  handle serializes its reads and writes, so a read waiting for the app would hold up the desk's
  answer. The app's end is inheritable only for the spawn, and `DESK_SURFACE_FD` and
  `DESK_BRIDGE_FD` hold its value. The process runs in a job object that is killed on close; once
  the grace passes the desk terminates the job, which reads as `Exit::Signal(9)` as on Unix.
* **Work area.** Windows reads `GetMonitorInfoW`'s `rcWork`; X11 clips the display to the current
  desktop's `_NET_WORKAREA`; Wayland has no portable work area, so the whole display stays.

### Consequences

* Good, because the lockfile gains no package: only edges to `gtk`, `x11rb`, `wayland-client`,
  `wayland-protocols-wlr` and `windows-sys`, which it already held.
* Good, because the clipboard watch on Linux learns of a copy from the display server, not by
  reading the clipboard.
* Bad, because GNOME offers no data-control protocol: there the clipboard goes through Xwayland,
  and a GNOME session without Xwayland has none.
* Bad, because a Windows app must do overlapped I/O on its handles (Rust's tokio
  `NamedPipeClient::from_raw_handle`, .NET's `NamedPipeClientStream` with `isAsync`), and the
  shell's native host on Windows still says `launch-failed` until it imports D3D11 frames (#61).
* Bad, because the tray on GNOME shows only with the AppIndicator extension, and the desk's copy on
  Linux is not handed to a clipboard manager when the desk quits.

### Accepted (2026-12-23)

Checked against `main` 64c98210: the decision is in the code. `desktop/desk/shell/src/tray/linux.rs`
(the `desk-tray` thread), `crates/desk-sys/src/clipboard/wayland.rs` and `x11.rs`, and
`crates/desk-core/src/native/pipe.rs` for native apps on Windows.

## More Information

Issue #1128. Builds on ADR 0053 (the tray), ADR 0154 (native apps) and ADR 0276 (the desk's
language). `specs/surface/v0/native.md` still says Windows has no transport; its table should say
that on Windows the two variables hold an inherited pipe handle's value. Manual checks:
`docs/qa/platform-holes.md`.
