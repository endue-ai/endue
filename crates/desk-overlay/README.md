# desk-overlay

What Eris draws over other apps (ADR 0635): hands-free numbers over what can be pressed and over
the grid's cells (`voice.numbers`), a ring with a one-line caption round what she points at
(`computer.point`), teaching marks that stay, numbered with dotted arrows between steps (ADR 0787),
her hand on the pointer while an agent operates the computer (ADR 0785), and her threads to
windows outside the desk (ADR 0790). The shell puts a
see-through window that takes no clicks over each display
with something on it (`desktop/desk/shell/src/eris_overlay.rs`); this crate says what each draws.
It knows no events, and other apps' windows only as the shell lists them (`Seen`).

## Public API

- `Marks { tags, ring, kept, hand, strands, covers }` (`keep(ring)`: one per step, `KEPT` at most), `Tag`,
  `Ring { frame, caption, step }`, `Hand { at, who }`, `Frame`, `Display`, in global points.
- `Follow`: the hand's state; `heard(Doing, who, now)` for an agent's act (acting, waiting,
  ended, stopped), `looked(pointer, now)` for each read of the pointer, `next(now)` for when to read
  it (every `LOOK` while an act runs or the hand shows), `hand()`; it stays `STAYS` after an act.
- `Strand { from, to, depth, hue, level }` and `drawn(strand, covers)`: a still rim `RIM` outside
  `to`, cut where windows in front cover it, and dots every `SPACING` toward `from` off every
  window. `covers(seen, displays)` and `find(Target, seen, covers)` read the OS's window list.
- `plan(marks, displays)`: a `Plan` per display with something on it, in that display's own
  points: outlined grid `cells`, `badges` (a cell's in its middle, a control's at its top left
  corner, kept on the display), the `ring` and the `kept` marks with caption and step badge, the
  arrows' `dots` (`arrows(kept)`), the `hand` beside the pointer's tip, and `strands` (`Strung`) on
  every display they cross, each dot on its own, a rim cut at the display's edges.
- `Look::from_tokens(tokens)`: the colours from the theme's `primary`, `primaryForeground`,
  `accent`, `tooltip`, `tooltipText` and `eris` (the hand), `threads` by `Hue`, the overlay's own
  where one is missing, words kept at 4.5:1 (`contrast`).
- `scene(plan, size, scale, look)`: the plan as a desk-compositor `Scene` in the window's pixels,
  on a clear background.

## Test

```bash
cargo test -p desk-overlay
```

`tests/layout.rs`, `tests/steps.rs`, `tests/follow.rs`, `tests/look.rs`, `tests/strands.rs` and `tests/displays.rs` are plain; `tests/draw.rs` renders headless and skips where
there is neither a GPU nor a software adapter (`DESK_COMPOSITOR_REQUIRE_GPU=1` fails instead).
