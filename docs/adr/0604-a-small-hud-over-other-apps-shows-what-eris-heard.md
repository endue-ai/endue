---
status: accepted
date: 2026-12-12
decision-makers: Team endue
---

# A small HUD over other apps shows what Eris heard and did

## Context and Problem Statement

With Listening on, the person can run commands by voice from any app (ADR 0444, ADR 0503, ADR
0601). Since ADR 0280 removed the Island, nothing of Eris shows over other apps: the person cannot
see what she heard, whether a command ran, or the number to say before sending, paying or
deleting, which is drawn nowhere. How do they see her spoken turn without opening the desk, and
without the panel ADR 0280 removed coming back?

## Decision Drivers

* Seen from any app and Space, full-screen ones too, without taking the focus from the app in front
* Small, out of the way, and only while there is something to see
* The person decides where it stands, on every display
* Its page reaches nothing of the core: a window over every app is a target
* No new bridge method or event: the contract stays as it is

## Considered Options

* Bring the Island back behind a setting
* OS notifications for each spoken command
* A small HUD window of the shell, shown only during a spoken turn

## Decision Outcome

Chosen option: "a small HUD window", because it shows a spoken turn as it happens (notifications
come late, stack up and cannot show words heard so far), and it is not the Island: no input, no
agent activity, no permission answers, nothing at rest.

* What it shows and when is the runtime's (`packages/runtime/src/eris/hud.ts`): hidden at rest and
  while Listening or `desk.eris.hud` is off; shown when her ear opens for a turn the person started,
  with the words heard so far, while she thinks and speaks, and through the follow-up window. A
  result stays 3 s, a line that waits for a yes or a number 20 s, then it hides on its own timer.
  Hands-free use's numbered list (`voice.list`) shows as choices; a choice pressed is heard as its
  number. The confirmation number itself is never pressed: it is said, as ADR 0444 has it.
* The runtime tells the shell through a shell command, `eris_hud`, which only the main window's
  page may use (as `eris_voice`); the shell sends the person's picks and closes back as its event
  `eris://hud`. No bridge method or event changes.
* The shell's window is a floating one like the computer-use banner (ADR 0120): every Space and
  full-screen Space, shown without activating the desk, hidden while the desk's own window has the
  focus. Its page, `apps/eris/ui/hud.html` on the shared app host, has no bridge: in the HUD's
  window it is `Sender::Hud`, with no caller and only `hud_ready`, `hud_move`, `hud_drop`,
  `hud_size`, `hud_pick`, `hud_close` and `hud_reset`.
* Moving it: a frameless CEF window has no drag region, so the page moves its own window: from a
  press it sends the window's place in screen points, one per frame, and once more on release.
  On release the shell keeps the place for that display in `desk.eris.hud-places` (`{ last, places
  }`); it opens on the last display used while connected, else on the main one, at its kept place
  held inside the display, else at the top centre. A double-click on it, the palette's
  `desk.eris.hud.reset` and Settings › Eris voice put it back at the top centre. After a drag, a
  pick or a close on macOS the desk gives the focus back to the app in front.
* It asks to be left out of screen captures (`sharingType = none` on macOS,
  `WDA_EXCLUDEFROMCAPTURE` on Windows).

### Consequences

* Good, because a spoken command shows where the person is, with the number to say.
* Good, because the page can only move and size its own window and pass on two acts.
* Bad, because macOS 15.4 and later still capture windows marked `sharingType = none` through
  ScreenCaptureKit, so a shared Mac screen can show the HUD and its number; hiding it while the
  screen is shared is left for later.
* Bad, because the page moves its window by messages, which can lag a fast drag by a frame.
* Bad, because Undo is not shown yet: no spoken act reports how to undo it.
* Neutral, because on Windows with displays of different scales the logical points of two
  displays do not line up exactly; a kept place may land a little off there.

## More Information

Issue #1262. Partly amends [ADR 0280](0280-eris-opens-in-the-desk.md): a window over other apps
comes back, for Eris's spoken turn only; everything else ADR 0280 decided stands. Completes ADR
0603's last consequence: Settings › Eris voice has the HUD's switch and its row back to the top.
Code: `packages/runtime/src/eris/hud.ts`, `hud-mount.ts`; `apps/eris/ui/hud.*`;
`desktop/desk/shell/src/eris_hud.rs`, `eris_hud/place.rs`; `crates/desk-web/src/sender/hud.rs`.

Amended by ADR 0846: the HUD hangs from the top centre of the main display as her island. Nothing
moves it and no place is kept: `hud_move`, `hud_drop`, `hud_reset`, `desk.eris.hud-places`,
`desk.eris.hud.reset` and the row back to the top in Settings are gone.

Amended by ADR 0871: the same view of her spoken turn reaches the desk's own page, without the
Listening gate and without a window's picture, and her seat at the top centre says it.

Amended by ADR 0872: on macOS the HUD is in screen captures, so a screenshot has it; ADR 0630 takes it
away while the screen is shared.

Amended by ADR 0873: while she thinks or works with nothing to show yet, the turn stays in the
menu bar's strip instead of coming down.
