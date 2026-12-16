---
status: accepted
date: 2026-12-16
decision-makers: Team endue
---

# Enter opens the talk line from the desk

Changes the key of [ADR 0254](0254-eris-rests-in-the-talk-line-by-default.md) (Eris rests in the talk
line). Leaves [ADR 0121](0121-eris-floats-over-the-os-while-the-desk-is-inactive.md) (Option+Enter
summons her from any app) as it is.

## Context and Problem Statement

The talk line opened with `Alt+Space` (⌥Space), and its pill showed the two keys. The person asked
for Enter instead. A bare Enter is also what presses a button, follows a link, picks a menu row and
sends a field: bound for the whole desk page, it would take that from every control there. Which
Enter opens the line, and which stays with the control?

## Decision Drivers

* The pill shows one key, Enter (↩ on macOS), and pressing it on the desk opens the line
* Keyboard use of the shell's own controls does not change: a focused button, link or row keeps its
  Enter and Space
* A field keeps its Enter (the talk line sends with it); an app window keeps every plain key
* The person can still bind another key in Settings › Keyboard

## Considered Options

* `Enter` as the default binding of `desk.shell.talk`, with the shortcut router leaving Enter and Space
  to a focused control
* Enter handled only by the talk line's own "typing opens the line" listener, `Alt+Space` kept as the
  binding
* `Alt+Enter` for the desk too, the key that already summons her from other apps

## Decision Outcome

Chosen option: "Enter as the default binding, with the control's Enter and Space left to it",
because the pill, Settings › Keyboard and the binding then say the same key, and the person can
rebind it. A listener of its own would leave the pill showing a key the keymap does not hold;
`Alt+Enter` is not the key the person asked for.

* `core/keys.ts`: `desk.shell.talk` defaults to `Enter`.
* `input.ts`: a plain Enter or Space whose target is a control (a button, a link, a summary, an
  element with a pressable role, anything in the tab order) is the control's; fields keep every plain
  key as before; a chord with Meta, Control or Alt still reaches the desk's bindings.
* The compositor asks the desk's keymap only for chords (`input/keys.rs`), so Enter in an app window
  stays the app's. The terminal no longer hands `Alt+Space` to the desk (`apps/terminal/ui/keys.js`).
* From another app the line still opens with Option+Enter (ADR 0121).
* The onboarding's picture of the talk line and the README show the new key.

### Consequences

* Good, because the line opens with the key the person asked for, and the pill shows one keycap.
* Good, because a focused control keeps its keys: the rule holds for any later binding of Enter or
  Space too.
* Bad, because Enter opens the line only while the desk itself has the focus; inside an app window
  the way is Option+Enter or a press on the pill.
* Bad, because `Alt+Space` no longer opens the line; a person used to it can bind it again in
  Settings › Keyboard.

### Confirmation

`packages/runtime/src/input-press.test.ts`, `shell/TalkChrome.test.ts`, `apps/terminal/tests/keys.test.ts`,
e2e `talk-find.spec.ts`, `talk-question.spec.ts`, `desk-wallpaper.spec.ts` (Enter on an app's button stays
the app's) and the shell snapshots.
