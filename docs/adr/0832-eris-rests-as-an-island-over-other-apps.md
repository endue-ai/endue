---
status: accepted
date: 2026-12-19
decision-makers: Team endue
---

# Eris rests as an island over other apps, and the desk opens from her

## Context and Problem Statement

Since ADR 0280 the desk is a window like any other. Over other apps nothing of endue shows but her
HUD during a spoken turn (ADR 0604), and the way to her from another app is a shortcut the person
has to know. The person asked to turn this around: the Mac stays the screen, Eris stays in sight
at its top as a small island, the desk opens around her when she is pressed, and closing it, or
going on in another app, leaves her there. How does she stay in sight without the panel ADR 0280
removed coming back, and how does the desk open from her?

## Decision Drivers

* In sight from any app and Space without taking the focus, and out of the desk's own way
* One sentence at rest; nothing moves on its own but her ring while she is at work
* No second place to answer: questions and approvals stay the desk's (ADR 0190, ADR 0280)
* The page over every app still reaches nothing of the core
* No new window, bridge method or event

## Considered Options

* Her HUD stays at rest as the island, and a press on it opens the desk
* Bring back the Island of ADR 0204: a panel with an input, and the asks answered on it
* A menu bar extra

## Decision Outcome

Chosen option: "her HUD stays at rest", because its window, its place per display, its focus rule
and the veil while the screen is shared (ADR 0630) are there and proven, and what ADR 0280 removed
(the input, the answering, a second conversation through storage) stays removed. A menu bar extra
cannot be placed and is not where the person looks.

* **At rest** (`packages/runtime/src/eris/island.ts`). With `desk.eris.island` on, the default, and
  `desk.eris.hud` not off, the HUD shows a view when her turn, her promises and her marks show
  none: `rest: true`, with her ring `rest`, `working` while a task of hers runs or work she handed
  to an agent goes, or `asking` while her questions wait (`waiting`). Listening has no say in it.
  A turn's card closed goes back to rest. Off, the HUD hides at rest as before.
* **One sentence** (`standingOf`, `standingLine`). The view's `line` says how she stands, made in
  one place so that the desk's own page says the same where it shows her: she rests; who works,
  by the names of the agents her handed work goes to (more than two are counted) or she herself,
  with how much of that work has ended after it (`detail`); whose question waits when it is one
  and an agent's or a routine's (`Ask.from`), else how many.
* **Its page** (`apps/eris/ui/hud.*`) shows that sentence as a capsule on the theme's primary
  surface, just as wide as the sentence: it tells the shell its width with `hud_size`, and the
  window stays centred on the spot the HUD at its full width stands on, which is the place kept
  per display. A press that never became a drag sends `hud_open`, as does Open endue, which is
  there for assistive technology; a drag still moves it; her ring turns only while she is at work.
* **Opening** (`desktop/desk/shell/src/eris_hud.rs`). `hud_open` brings the main window forward,
  from hidden too (ADR 0225), and the shell's event `eris://hud` says `{ act: "open", from }`: her
  centre in the points of the desk's page. The HUD goes as the desk gets the focus, as before, and
  now keeps out of the search window's way too.
* **From her** (`packages/runtime/src/shell/bloom.ts`, `bloom.css`). The desk's chrome, the parts
  `away.ts` names, comes out from `from` once, the nearest part first, in the theme's times;
  reduced motion leaves it still. With no place named it is the top centre of the page. Where the
  desk keeps a seat for her at its top (ADR 0841) she is what arrives: the seat comes from `from`
  first and as it is, neither small nor clear, the rest comes out after it, and her gold stays
  around the seat until it has arrived and fades from there, at no other time. A part that is not
  drawn (the rail beside her seat, the seat with other edges) takes no turn.
* **Back.** Nothing new: the red button hides the desk (ADR 0225) and another app takes the focus,
  and the island shows whenever the desk is not in front.
* `hud_unmark` joins the commands the HUD's page may use: the sender's list refused Clear on the
  marks that stay (ADR 0787).

### Consequences

* Good, because Eris is in sight and one press away from any app, with no shortcut to know.
* Good, because work that goes and questions that wait show without opening the desk.
* Good, because the page's reach grows by one command that only brings the desk forward.
* Bad, because a window of endue stands over other apps all the time again. The setting turns it
  off, the veil hides it while the screen is shared, and it is small.
* Bad, because the windows show at once while the chrome opens: they are the compositor's, and a
  motion for them needs a measurement under the motion gate (ADR 0208).
* Bad, because it stands under the middle of the menu bar, where a display's notch is; standing
  beside the notch is left for later.
* Neutral, because typing to her on the island and folding the desk when she is handed work in
  another app are not decided here.

## More Information

Amends [ADR 0280](0280-eris-opens-in-the-desk.md): something of Eris shows over other apps at
rest, and everything else it decided stands. Amends
[ADR 0604](0604-a-small-hud-over-other-apps-shows-what-eris-heard.md): the HUD no longer hides at
rest where the island is on. Design source: `docs/ko/desk-structure.md`, "데스크가 앞에 없을 때".
Code: `packages/runtime/src/eris/island.ts`, `hud.ts`, `hud-mount.ts`;
`packages/runtime/src/shell/bloom.ts`; `apps/eris/ui/hud.*`; `desktop/desk/shell/src/eris_hud.rs`,
`eris_hud/place.rs`; `crates/desk-web/src/sender/hud.rs`.

Amended by ADR 0846: the island is no capsule under the menu bar but a black panel hung from the
top of the display, Eris herself and dots at rest and the sentence under the pointer; nothing moves
it; and the desk's chrome comes out of her where she arrives on the desk, not from where she stood.

Amended by ADR 0872: the island also lists what goes on and says whether Listening hears, and a line
to her is typed on it, without the desk coming forward.
