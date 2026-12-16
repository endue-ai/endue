---
status: accepted
date: 2026-12-16
decision-makers: Team endue
---

# A window answers a Mac app's keys, and each can be changed

Changes the keys of [ADR 0270](0270-a-window-holds-tabs-of-its-own-app.md) (a window holds tabs of
its own app) and of [ADR 0117](0117-desktops-are-a-named-open-ended-list.md) (desktops) on macOS.

## Context and Problem Statement

Every window on the desk holds tabs of its own app (ADR 0270), and the keymap already ran New
window (⌘N), New tab (⌘D), Close (⌘W) and the next and previous tab (⌃PageDown and ⌃PageUp). The
person asked for the keys a Mac user expects inside each window, ⌘T for a new tab and ⌘N for a new
window and the like, and for every one of them to be changeable at any time. ⌘T opened Today, and
⌘1…⌘9 and ⇧⌘] [, which Safari, Chrome and Terminal use for tabs, switched desktops. Which keys does
a window answer, what moves to make room, and where does a person change them?

## Decision Drivers

* Inside a window, the keys work as in a Mac app's window: ⌘T, ⌘N, ⌘W, ⇧⌘W, ⇧⌘] [, ⌘1…⌘9
* Each acts on the window in use, whatever app it shows, and can be changed in Settings › Keyboard
* A person finds those keys in one place, and reaches it from the window itself
* No key of the shipped set clashes with another on any platform (`keyboard-defaults.test.ts`)
* Windows and Linux keep the keys they had where they already matched a browser's

## Considered Options

* A Mac app's window keys for tabs, the desktops moved to ⌃1…⌃9 and ⌃⌘→ ← on macOS
* The desktop keys kept, the tabs stepped only by ⌃PageDown and ⌃PageUp, no tab by its place
* Each app binding its own tab keys in its manifest

## Decision Outcome

Chosen option: "a Mac app's window keys, the desktops moved on macOS", because the person asked for
the keys of a Mac app's window, and ⌃1…⌃9 are the keys macOS itself gives its desktops. Keys in an
app's manifest are the whole desk's (an app's layer beats the core's), so a manifest cannot give a
key to its own windows only; the core's commands act on the window in use instead.

* **The keys** (`core/keys.ts`), macOS first and elsewhere after it:
  * New window ⌘N, Ctrl+N (`desk.display.new-surface`); New tab ⌘T, Ctrl+T (`new-tab`, was ⌘D).
  * Close ⌘W, Ctrl+W (`desk.buffers.close`, as before: a tab, the last one its window); Close
    window ⇧⌘W, Ctrl+Shift+W (`desk.display.close-window`, new: the window in use with every tab,
    also one popped out, unsaved changes asked about first).
  * Next and previous tab ⇧⌘] and ⇧⌘[, Ctrl+PageDown and Ctrl+PageUp.
  * A tab by its place ⌘1…⌘8 and the last ⌘9 (`desk.display.tab-1`…`tab-8`, `last-tab`, new);
    elsewhere Alt+1…9, as Linux browsers, since Ctrl+1…9 stay the desktops there.
  * Maximize or restore ⌃⌥↩ on every platform, as Mac window tools do. Not ⌃⌘F: AppKit adds Enter
    Full Screen to the menu bar, which takes that key for the desk's own window.
* **Desktops** (`apps/shell/app.json`): on macOS ⌃1…⌃9 and ⌃⌘→ ← (the core's ⌃1…⌃4 go, being
  these); elsewhere Ctrl+1…9 and Ctrl+Shift+] [ as before. Moving a window there keeps ⌃⇧1…9.
* **Today** gives up ⌘T and has no key of its own; the palette opens it, and a person can bind one.
* **Changing them**: Settings › Keyboard lists the window's keys first as "Windows and tabs"
  (`core/window-keys.ts`, `settings-ui/key-list.ts`), each with Change, Clear and Reset as every
  row has. A window's menu ends with "Change shortcuts…", which runs
  `desk.settings.keyboard { group: "windows" }` and opens the list at that group.
* **The terminal** hands the new keys to the desk in the browser host (`apps/terminal/ui/keys.js`):
  ⌘T and ⇧⌘W, ⌃1…⌃9, ⌃⌥↩, and Alt+1…9 outside macOS only, where Option and a digit stay typed
  characters. Ctrl+D is the shell's end of input again there.

### Consequences

* Good, because a window answers the keys a Mac user tries first, whatever app it shows.
* Good, because the window's keys are one group in Settings, one press away from every window.
* Bad, because a person used to ⌘1…⌘9 or ⇧⌘] [ for desktops has to learn ⌃1…⌃9 and ⌃⌘→ ←, or
  bind the old keys back in Settings › Keyboard.
* Bad, because macOS takes ⌃1…⌃9 itself when its own "Switch to Desktop" shortcuts are on in System
  Settings; the desk's desktops then need other keys (true of ⌃1…⌃4 before too).
* Bad, because Alt+1…9 outside macOS no longer reach an app's own page, a terminal's shell included.

### Confirmation

`packages/runtime/src/core/keys.test.ts`, `shell/commands.test.ts`, `shell/windows-tabs.test.ts`,
`desktops/window-menu.test.ts`, `settings-ui/keyboard-window-keys.test.ts`,
`settings-ui/keyboard-defaults.test.ts` (no clash), `apps/terminal/tests/keys.test.ts`,
`apps/today/tests/today.test.ts`; e2e `shell-window-keys.spec.ts`, `shell-windows.spec.ts`,
`desktops.spec.ts`, `today.spec.ts`. The app e2e on the CEF desk and a by-hand check on a Mac are
owed: the keys reach the compositor's keymap as before (`desktop/desk/src/compositor-keys.ts`).
