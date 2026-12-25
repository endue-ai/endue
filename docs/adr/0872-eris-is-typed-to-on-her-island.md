---
status: accepted
date: 2026-12-20
decision-makers: Team endue
---

# Eris is typed to on her island, which says what she does and grows to say it

Amended by [ADR 0968](0968-her-island-rests-folded-listening-on-or-off.md): the pointer alone brings no
field; the Type button, the shortcut and the tray do.

## Context and Problem Statement

ADR 0846 left the island to be looked at: its way to talk opened the desk. People who work in
another app asked for more of it. A line to her should be typed where they are, without the desk
coming forward. While she works, the island should say on what. It should say whether Listening
hears them. It jumped from one size to the next, which ADR 0846 had put off until measured. And it
was missing from their screenshots. How does a window that must never take the app in front away
take keys, and how does a browser's window change size smoothly?

## Decision Drivers

* The app in front stays in front, with its selection, while the person types to her
* Korean, Japanese and Chinese are composed in the field as anywhere else
* A glance says what she does; the words come whole once she answers what was typed
* The page over every app still reaches nothing of the core

## Considered Options

* The island as a panel that takes keys without activating the desk
* A key tap that reads the keyboard while the island is open
* The desk's talk line in a small window of its own

## Decision Outcome

Chosen option: "a panel that takes keys without activating the desk", because the system then routes
keys and input methods to the field itself. A key tap needs a permission and composes no Korean, and
a second talk line would be a second conversation surface (ADR 0280).

* **Typing** (`eris_hud/panel.rs`, `apps/eris/ui/hud-field.js`). On macOS the island is an
  `NSPanel` that never activates the desk, and may take keys only while the person types on it
  (`hud_type { on }`). Enter hands the line over (`hud_say { text }`, 4,000 characters at most) and
  gives the keys back at once, since what she does for it may type into the app in front. Escape, a
  press elsewhere or leaving an empty field gives them back too. Elsewhere the window takes the
  focus as any does.
* **Where the line goes** (`packages/runtime/src/eris/lines.ts`, `typeLine`). The way a line typed
  on the desk goes: the answer to her waiting question, a running task, a gesture, else her turn.
  Her answer shows on the island whole, up to 600 characters, for as long as it takes to read,
  whatever Listening says (`hud-typed.ts`). A turn that fails says so there.
* **The shortcut and the tray's Talk to Eris** open that field while the island shows, the desk's
  talk line with the desk in front, and bring the desk forward where there is no island.
* **What she does** (`island-work.ts`). At rest the strip has one line of what goes on; under the
  pointer up to four rows list it: her tasks, the newest first, then the agents at work, each with
  its step in the task panel's words, and how many more there are.
* **Listening** (`ear-state.ts`). The island says one of three things: off, on and hearing, or on
  with no microphone open for 2 seconds, which is what a refused permission or an unplugged
  microphone looks like. A button beside the field turns it on and off (`hud_listen`).
* **Growing** (`eris_hud/shape.rs`). The window takes the room both sizes need at once and the
  system moves the mask's edge over what is already drawn, in the theme's own duration and easing
  (`hud_size { width, height, ms }`). The browser is laid out once for each change, never for each
  frame. With reduced motion it takes each size at once.
* **Screenshots.** On macOS the island is no longer marked `sharingType = none`, so a screenshot has
  it as it has the menu bar. The mark never kept it off a shared screen there (ADR 0604); ADR 0630
  does, by hiding it while the screen is shared. Windows tells no app that the screen is shared, so
  there it stays out of every capture.
* **The key that ends a syllable** (`composed_key.rs`). winit 0.30 drops the text of a key that ends
  a Korean composition without being part of it (`?`, `.`, a digit), so it had to be pressed twice,
  everywhere in the desk. The shell wraps winit's view and marks that text first, as winit expects.

### Consequences

* Good, because a line to her costs no change of app, and its answer comes back to the same place.
* Good, because the island answers "what is she doing?" and "does she hear me?" without the desk.
* Bad, because the first 2 seconds of a shared Mac screen can show the island, until ADR 0630's
  signal counts.
* Bad, because what she answers can be read by whoever sees the screen, as any window's text can.
* Bad, because two classes of winit's are changed at run time: the panel stands in for its window
  class while the island's window is made, and its view is wrapped. An update of winit has to
  check both; `tests/composed_key.rs` types on a real view.
* Neutral, because on Windows and Linux it still takes each size at once.

## More Information

Amends [ADR 0846](0846-eris-island-hangs-from-the-top-of-the-display.md) (the way to talk, sizes),
[ADR 0832](0832-eris-rests-as-an-island-over-other-apps.md) (what it says at rest),
[ADR 0604](0604-a-small-hud-over-other-apps-shows-what-eris-heard.md) (screen captures) and
[ADR 0280](0280-eris-opens-in-the-desk.md) (the shortcut). Design source:
`docs/ko/desk-structure.md`, "데스크가 앞에 없을 때". Code: `desktop/desk/shell/src/eris_hud*`,
`composed_key.rs`, `eris_window.rs`; `apps/eris/ui/hud*`; `packages/runtime/src/eris/hud*.ts`,
`island-work.ts`, `ear-state.ts`, `lines.ts`; `crates/desk-web/src/sender/hud.rs`.

Amended by ADR 0873: an edge that goes out goes by a spring, a little past and back, and the window
has a little more room on a side that grows. A typed line waits in the strip, in her gold, with how
long she has been at it.
