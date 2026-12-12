# desk-overlay

What Eris draws over other apps (ADR 0635): hands-free numbers over what can be pressed and over
the grid's cells (`voice.numbers`), and a ring with a one-line caption round what she points at
(`computer.point`). The shell puts a see-through window that takes no clicks over each display
with something on it (`desktop/desk/shell/src/eris_overlay.rs`); this crate says what each draws.
It knows no windows and no events.

## Public API

- `Marks { tags, ring }`, `Tag { number, frame }`, `Ring { frame, caption }`, `Frame` and
  `Display { key, frame, scale }`, all in global display points.
- `plan(marks, displays)`: a `Plan` per display with something on it, in that display's own
  points: outlined grid `cells`, `badges` (a cell's in its middle, a control's at its top left
  corner, kept on the display) and the `ring` with its caption's words and box.
- `Look::from_tokens(tokens)`: the colours from the theme's `primary`, `primaryForeground`,
  `accent`, `tooltip` and `tooltipText`, the overlay's own where one is missing, words kept at
  4.5:1 (`contrast`).
- `scene(plan, size, scale, look)`: the plan as a desk-compositor `Scene` in the window's pixels,
  on a clear background.

## Test

```bash
cargo test -p desk-overlay
```

`tests/layout.rs` and `tests/look.rs` are plain; `tests/draw.rs` renders headless and skips where
there is neither a GPU nor a software adapter (`DESK_COMPOSITOR_REQUIRE_GPU=1` fails instead).
