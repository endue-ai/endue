# desk-overlay

What Eris draws over other apps (ADR 0635): hands-free numbers over what can be pressed and over
the grid's cells (`voice.numbers`), a ring with a one-line caption round what she points at
(`computer.point`), teaching marks that stay, numbered with dotted arrows between steps (ADR 0787),
her hand, a small soft light where an agent acts, in the system arrow's place (ADR 0925), that goes
along with a window it moved or opened (ADR 0970) and is slow enough to follow (ADR 1006), her threads to windows outside the desk (ADR 0790) with
ticks in their margins (ADR 0792). The shell puts a see-through window that takes no clicks over each
display with something on it (`desktop/desk/shell/src/eris_overlay.rs`); this crate says what each draws.
It knows no events, and other apps' windows only as the shell lists them (`Seen`).

## Public API

- `Marks { tags, ring, kept, hand, strands, covers }` (`keep(ring)`: one per step, `KEPT` at most), `Tag`,
  `Ring { frame, caption, step }`, `Hand { at, who, acting }`, `Frame`, `Display`, in global points.
- `Follow`: the light's state; `heard(Doing, who, place, now)` for an agent's act, `looked(&Read, now)`
  for each read of its place, the pointer and the person's hands, `next(now)` for when to read (every
  `LOOK` while it matters), `hand()`, and `hides()`: whether the arrow makes way.
- `Strand { from, to, depth, hue, level, regions }` and `drawn(strand, covers)`: a still rim `RIM`
  outside `to`, cut where windows in front cover it, dots every `SPACING` toward `from` off every
  window, and `ticks` beside each `Region` (`MARGIN` out, a `SPOT` for an earlier read).
  `covers(seen, displays)` and `find(Target, seen, covers)` read the OS's window list.
- `plan(marks, displays)`: a `Plan` per display with something on it, in that display's own
  points: outlined grid `cells`, `badges` (a cell's in its middle, a control's at its top left
  corner, kept on the display), the `ring` and the `kept` marks with caption and step badge, the
  arrows' `dots` (`arrows(kept)`), the `hand`'s light (`LIGHT` its radius; a name beside another
  agent's, none beside Eris's), and `strands` (`Strung`) on every display they cross.
- `Look::from_tokens(tokens)`: the colours from the theme's `primary`, `primaryForeground`,
  `accent`, `tooltip`, `tooltipText` and `eris` (the hand), `threads` by `Hue`, the overlay's own
  where one is missing, words kept at 4.5:1 (`contrast`).
- `scene(plan, size, scale, look)`: the plan as a `Scene` in the window's pixels, clear behind.

## Test

```bash
cargo test -p desk-overlay
```

`tests/draw.rs` renders headless and skips with neither a GPU nor a software adapter
(`DESK_COMPOSITOR_REQUIRE_GPU=1` fails instead); the other tests are plain.
