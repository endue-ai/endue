---
status: accepted
date: 2026-12-19
decision-makers: Team endue
---

# Eris's island hangs from the top of the display, and the desk opens around her

## Context and Problem Statement

ADR 0832 kept her HUD in sight at rest by reusing what was there: a card as wide as one sentence,
under the menu bar, which the person could drag. Next to the design it was made from, it was not
the island: a card floating over the app instead of a part of the display's top, a ring of CSS
instead of Eris, a sentence to read at every glance, and the window's own rectangle showing behind
the card's round corners. The person asked for three things as drawn: the simplest island, an
island that says more under the pointer, and a desk that opens around her when she is pressed.
How does a window of a browser, which is never see-through, become that island?

## Decision Drivers

* It reads as part of the display's top, as a notch does; nothing but the island shows
* At rest nothing to read: she herself, and how many work and wait at a glance
* More only when the person asks for it by pointing
* The page over every app still reaches nothing of the core, and cannot move its window
* No bridge method or event

## Considered Options

* A black island hung from the top of the main display, its window clipped by the shell
* The card of ADR 0832 in a see-through window
* The island drawn off screen and composited over the display

## Decision Outcome

Chosen option: "a black island hung from the top", because it needs no pixel the page cannot have.
A browser in a window of its own paints every pixel (a clear background falls back to an opaque
one), so the card's corners can never show the app behind them; an island that is one flat colour
to its window's edge has no such corner, and only the window's outline is left to shape. Drawing
it off screen means a second compositor over other apps, under the motion gate (ADR 0208).

* **Where** (`desktop/desk/shell/src/eris_hud.rs`, `eris_hud/place.rs`). The window hangs from the
  top centre of the main display, its top edge on the display's, over the menu bar, at the size
  its page says (`hud_size { width, height }`, held within bounds). Nothing moves it: `hud_move`,
  `hud_drop`, `hud_reset`, the setting `desk.eris.hud-places`, the command `desk.eris.hud.reset`
  and its button in Settings are gone.
* **Shape** (`eris_hud/shape.rs`). The page paints its whole window black, the black of a notch,
  which no theme changes. On macOS the shell makes the window clear behind its view and rounds the
  view's two lower corners: a half circle at rest, 28 points at most come down. Elsewhere the
  island is that black rectangle.
* **At rest** (`apps/eris/ui/hud.*`). On the left she herself, the figure the desk's talk line and
  seat draw (`erisOrb`, in `vendor/figure.js`); on the right a dot for each piece of handed work
  that goes, five at most and the rest counted, and one in the warning tone while a question
  waits. The middle stays empty, as wide as the display's notch; the strip is as tall as the menu
  bar and never lower than 32 pixels. The shell says both with each view (`top`).
* **Under the pointer**, or with the keyboard on it, the island comes down: her name and that a
  press opens the desk, how many work and how many wait, the sentence of ADR 0832, and the way to
  talk to her with the shortcut in force. That last is one button, which opens the desk's talk
  line as the shortcut does (`hud_talk`). It goes back up 400 ms after the pointer left, the time
  `away.ts` gives a part to be reached. Her spoken turn takes the same island, come down.
* **Which pointer.** The page hears its own, as far as the engine passes a pointer on to a window
  that is not in front. On macOS the shell also looks where the pointer is, on the turns its event
  loop takes anyway and at most twenty times a second, and tells the page when it comes onto the
  island and leaves it (`deskHud.over`). Either one holds the island down.
* **What it is told** (`packages/runtime/src/eris/island.ts`). Every view carries `side`: the two
  counts, and her gold with its deep tone as the theme in force has them, since the page reads no
  theme of its own. The page takes a colour only when it is one.
* **Around her** (`packages/runtime/src/shell/bloom.ts`). `hud_open` says where the page drew her,
  and the desk's page hears that place as before. She is what arrives from there: her seat as it
  is (ADR 0841), else her figure growing from the island's size. The rest of the desk's chrome
  then comes out of her centre on the desk, the nearest to her first, one fast motion after her.
  With her nowhere on the desk it comes from where she stood, as ADR 0832 had it.

### Consequences

* Good, because nothing shows behind the island's corners, and it reads as the display's own.
* Good, because a glance tells how many work and wait, and the words come only when asked for.
* Good, because the page can say less to the shell than before: nothing it sends moves a window.
* Bad, because on a display without a notch it covers the middle 300 points of the menu bar, and
  an app with very many menus loses what is under it. `desk.eris.island` turns it off.
* Bad, because it is always on the main display, and the person can no longer put it elsewhere.
* Bad, because only macOS shapes it; on Windows and Linux it is a black rectangle at the top.
* Bad, because its window takes each size at once: a window resized frame by frame over other apps
  wants a measurement first.
* Neutral, because typing to her on the island, what she suggests there and undoing her last act
  are not decided here: the way to talk opens the desk.

## More Information

Amends [ADR 0832](0832-eris-rests-as-an-island-over-other-apps.md): the island's page, its place
and how the desk opens from her are as above; when it shows, its sentence and the setting stand.
Amends [ADR 0604](0604-a-small-hud-over-other-apps-shows-what-eris-heard.md): the HUD is no longer
moved or kept per display. Design source: `docs/ko/desk-structure.md`, "데스크가 앞에 없을 때".
Code: `apps/eris/ui/hud.*`; `packages/runtime/src/eris/island.ts`, `hud.ts`, `hud-mount.ts`;
`packages/runtime/src/shell/bloom.ts`, `bloom.css`; `desktop/desk/shell/src/eris_hud.rs`,
`eris_hud/place.rs`, `eris_hud/shape.rs`; `crates/desk-web/src/sender/hud.rs`.

Amended by ADR 0872: the way to talk is a field typed on in place (`hud_talk` is gone), the island
grows and shrinks instead of taking each size at once, and it lists what goes on now.

Amended by ADR 0873: while she thinks or works with nothing to show, the island stays in the strip
and widens there; listening, what she has to show and the pointer still bring it down.
