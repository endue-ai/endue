# The tray, the clipboard, native apps and work areas on Linux and Windows

What #1128 (ADR 0494) checks automatically, and what a person checks by hand on each OS. The CI
runners have no desktop session, so the OS tests below are ignored or run only on their system.

## Automatic

| What | Where | Runs |
| --- | --- | --- |
| Which display server to try, text targets, KDE's hint, Latin-1 and UTF-8 | `crates/desk-sys/src/clipboard/linux.rs` unit tests | `cargo test -p desk-sys --features clipboard --lib`, every OS |
| X11 clipboard: write, read, count, marks, another client's copy watched | `crates/desk-sys/tests/clipboard_linux.rs` (ignored) | `xvfb-run cargo test -p desk-sys --features clipboard --test clipboard_linux -- --ignored x11`, `WAYLAND_DISPLAY` unset |
| Wayland clipboard: write, read, count, marks, watch | the same file (ignored) | in Sway or KDE: `... -- --ignored wayland` |
| A native app starts with its two connections, calls as itself, stops, is killed after its grace | `crates/desk-core/tests/native_app.rs` (`process`) | `cargo test -p desk-core --test native_app` on Linux, macOS and Windows |
| A display clipped to `_NET_WORKAREA` | `desktop/desk/shell/src/displays/area.rs` unit tests | `just check-shell` |

## By hand: Linux

- [ ] KDE Plasma (Wayland): the endue icon is in the tray. Its menu reads Search endue, Talk to
      Eris, Open endue, Quit endue in the desk's language; each does what it says.
- [ ] Change the desk's language in Settings: the tray's menu changes with it, without a restart.
- [ ] With an update staged, the menu offers "Restart to update (<version>)".
- [ ] GNOME with the AppIndicator extension: the same. Without it there is no icon and the shell
      log says why; the shortcuts still work.
- [ ] Open a file dialog (Open file, Save as) after the tray is up: it opens and answers.
- [ ] Clipboard on KDE Wayland, on GNOME (Xwayland) and on an X11 session: copy in another app and
      paste in the desk; copy in the desk and paste in another app; Klipper keeps no entry for a
      password the desk copies.
- [ ] A window placed by the desk on X11 (GNOME on Xorg, Xfce) stays clear of the panels.

## By hand: Windows

- [ ] `cargo test -p desk-core --test native_app` passes, including `process::*`.
- [ ] A window placed by the desk stays clear of the taskbar on each display, the taskbar on the
      left or top included.
