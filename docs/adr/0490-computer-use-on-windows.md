---
status: accepted
date: 2026-12-11
decision-makers: Team endue
---

# Computer use on Windows: UI Automation, SendInput and GDI, in physical pixels

## Context and Problem Statement

`desk_computer::os()` was the macOS driver, and every call answered `unsupported` elsewhere (ADR
0120). On Windows Eris must read and operate other apps as she does on a Mac: displays, windows,
screenshots, the pointer, keys and typed text in any language, the accessibility tree with find and
its actions, menu items, and launching, bringing forward and quitting apps (#1124, ED-24 of #1094).
Which Windows APIs carry each part, what are a "point" and an "app" on Windows, and what happens
with an app that runs as administrator?

## Decision Drivers

* The same `Computer` trait, `Control`, guard, stop flag and rate limit as macOS; nothing above changes
* One binding crate already in the tree, and `unsafe` kept to one module, as on macOS
* Typing works in every script and with any input method, Korean included
* No permission prompt, no capture border, every supported Windows 10 and 11
* Say why an act cannot happen instead of acting into nothing

## Considered Options

* Screenshots: GDI (BitBlt of the screen, PrintWindow for a window), or Windows.Graphics.Capture
* Interface tree: UI Automation (IUIAutomation), or MSAA (IAccessible)
* Coordinates: physical pixels of the virtual screen, or logical points scaled per monitor
* Elevated apps: check integrity levels first, or let calls fail as Windows makes them fail

## Decision Outcome

Chosen options: the `windows` crate 0.62 (Microsoft, MIT or Apache-2.0, already used by desk-sys)
with GDI, UI Automation, physical pixels and an integrity check, because each is the simplest
robust choice for its part.

* **Screenshots: GDI.** The screen's DC with `CAPTUREBLT` for a display or a region, and
  `PrintWindow` with `PW_RENDERFULLCONTENT` for one window without what covers it, scaled with
  halftoning. GDI needs no permission and draws no border; Windows.Graphics.Capture would need a
  D3D11 device, an async frame pool and WinRT, and draws a yellow border before Windows 11.
* **Input: SendInput.** Absolute coordinates over the virtual screen; chords as virtual keys
  (`cmd` is the Windows key, `option` is Alt, `fn` has none); text as `KEYEVENTF_UNICODE` strokes of
  each UTF-16 unit, which arrive as characters past the keyboard layout and any IME. Every input
  carries the desk's mark in `dwExtraInfo`, as macOS's events do.
* **Tree: UI Automation's control view.** Control types read as the AX roles the finder, the
  numbers and `menu_item` already match (Edit is `AXTextField`), with the UIA name as the subrole;
  patterns read as AX actions (Invoke and Toggle press, SelectionItem picks, ExpandCollapse shows a
  menu, RangeValue steps, a window raises). An app has no UIA element, so the element of a pid is
  made up: its children are the pid's top-level windows. Each child list is one cross-process call
  with every attribute cached.
* **Points are physical pixels** of the virtual screen, origin at the primary monitor's top left:
  every call makes its thread per-monitor DPI aware (and puts it back), the one space UIA, SendInput
  and GDI share. `Display::scale` is 1; there is no single logical space across monitors of
  different DPI.
* **Apps** are processes with a visible top-level window; `bundle_id` is the executable's file name
  (`notepad.exe`), which a launch names too (`notepad` works). Quit posts `WM_CLOSE`, Hide minimizes,
  Activate restores and brings forward. Nothing ends a process.
* **Permissions.** Windows grants none of this, so both read granted and `open_settings` answers
  `unsupported`. Instead, input, actions, reads of the tree and app acts first compare the target's
  integrity level with the desk's: SendInput into a higher one is dropped silently (UIPI), so the
  call answers `permission_denied` saying the app runs as administrator and the desk does not.

### Consequences

* Good, because the core, `Control` and the approval card work on Windows unchanged.
* Good, because an elevated app gets a sentence a person can act on instead of silence.
* Bad, because coordinates differ in meaning from macOS (pixels, not points); a caller that kept a
  point between machines would be wrong, though none does.
* Bad, because classic menus show their submenu items only once expanded (`AXShowMenu`), so
  `menu_item` finds the top level of a Win32 menu bar, not a whole path, without opening it.
* Bad, because `Launch::Path` still takes only `.app` paths (`apps.rs` is shared): a program
  outside App Paths and PATH cannot be launched yet.

## More Information

ADR 0120 (computer use lives in desk-computer), `docs/qa/computer-use-windows.md` (the by-hand
checklist), #1124.
