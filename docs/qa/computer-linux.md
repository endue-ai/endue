# Computer use on Linux

How Eris sees and operates other apps on Linux (#1125, ADR 0491), and the checks a person runs by hand
before approving a change to `crates/desk-computer/src/linux/`. CI has no desktop session: it runs the
driver's pure parts, the no-session answers and, where `Xvfb` is installed, the practice window on a display
of its own: real clicks, drags, wheel turns, keys and pictures on X11 (`just practice`, `docs/qa/TESTING.md`).
Accessibility and Wayland are checked below alone.

## What each session uses

| Part | Wayland | X11 |
| --- | --- | --- |
| Tree, find, actions, settings, focus | AT-SPI (accessibility bus) | AT-SPI |
| Screenshots | Screenshot portal, not interactive | GetImage on the root window |
| Displays | the RemoteDesktop session's streams | RandR monitors |
| Windows | AT-SPI top-level windows | EWMH client list |
| Input | RemoteDesktop portal (ScreenCast source) | XTest |
| Activate, hide, quit an app | activate by AT-SPI focus; hide and quit `unsupported` | EWMH messages |
| Permission dialog | once; the restore token is kept | none |

The restore token is kept in `$XDG_DATA_HOME/ai.endue.desktop/computer-portal-token` (mode 0600).
Deleting it, or revoking the desk in the desktop's privacy settings, makes the portal ask again.

## Setup

- A fixture app with an accessibility tree: GNOME Text Editor (`org.gnome.TextEditor`) or gedit, and a
  GTK 3 one such as `zenity --entry`.
- Assistive technologies on (GNOME: Settings > Accessibility, or `request` turns
  `org.a11y.Status.IsEnabled` on; apps started before need a restart).
- `cargo test -p desk-computer --test linux -- --ignored --nocapture` prints what it read.

## Checklist (run in a Wayland session, then in an X11 session)

| # | Step | Expected |
| --- | --- | --- |
| 1 | Start the desk from a terminal with neither `WAYLAND_DISPLAY` nor `DISPLAY` (an SSH login) and ask Eris to look | One line: computer use needs a graphical session, naming both variables |
| 2 | In the session, the `--ignored` tests above | All pass; the apps list holds the fixture app with its desktop id |
| 3 | Wayland: request Accessibility for the first time | The desktop's "remote desktop" dialog asks once; after Allow, `permissions().accessibility` is true |
| 4 | Wayland: quit the desk, start it again, send one key | No dialog: the kept token is used |
| 5 | Wayland: revoke the desk (GNOME: Settings > Privacy > Screen sharing / the indicator's Stop), act again | `permission_denied` in words; requesting again shows the dialog |
| 6 | Wayland: request Screen Recording, then a screenshot of the main display and of a region | The PNG shows the screen; no file is left in Pictures |
| 7 | Wayland: a screenshot of one window | `unsupported`: Wayland does not let one app capture another's window |
| 8 | Read the fixture's tree; find its text field and buttons by role and title | Roles read as AX roles (`AXTextField`, `AXButton`), the AT-SPI role as the subrole |
| 9 | Press a button through its number (`numbered`) and through `perform(AXPress)` | The fixture reacts; the guard's card named the action first |
| 10 | Set the text field's value; type `안녕하세요 café 😀` into it | Both read back as written (X11: any script; Wayland: note what the compositor drops) |
| 11 | Click the text field by its frame, press `ctrl+a` then `delete` | The pointer lands on the field (X11: GTK 4 frames are moved onto the screen); the text is gone |
| 12 | Scroll a long list 3 lines down, then 3 up | It moves down, then back |
| 13 | Raise the stop key during a long `type` | It stops within a second; no key stays held |
| 14 | Launch `org.gnome.TextEditor` by its desktop id, launch it again | It starts once; the second launch brings it forward |
| 15 | X11: hide the fixture, activate it, quit it with unsaved text | Hidden, back in front, then its own "save changes?" question |
| 16 | Wayland: hide or quit the fixture | `unsupported`, in words that say to use its own menu |
| 17 | An app without a tree (`xterm`, a game) | `tree` answers that it exposes no tree and to use a screenshot and the mouse |
| 18 | A compositor without the RemoteDesktop portal (sway without xdg-desktop-portal-wlr's remote desktop) | Input answers `unsupported`, naming the portal to install |

## Seen in a session

- 2026-12-11, X11 under Xvfb with openbox and the AT-SPI bus, GTK 4 zenity 4.0 as the fixture: the
  tests above pass; the tree (18 nodes in about 50 ms), find by role, set value, typing Korean and
  accented text through XTest with a spare keycode, a click by frame, a chord, region and window
  screenshots, and `AXPress` on OK all worked. GTK 4 marks no window active and answers frames relative
  to its window: the window manager's active window and its place are used instead. GTK 4 refuses
  `GrabFocus` on its text field: `set(Focused)` answers `unsupported`, saying to click it.
- Wayland (GNOME, KDE), the portal dialog, the token kept across starts and typing through
  `NotifyKeyboardKeysym`: not yet seen on a real session; needs a person.
