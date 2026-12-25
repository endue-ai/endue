# desk-compositor

The desk's own compositor (#32 §3): a retained wgpu scene of a wallpaper, the desk's own chrome and text,
and surfaces other processes rendered, drawn into a `wgpu::TextureView` the caller owns; it routes their
input too. No windowing, no CEF: it runs inside any shell and headless.

## Public API

- `Scene::new(w, h)` (target pixels, origin top-left): `insert(parent, node)`, `set`, `remove`, `reorder`,
  `set_wallpaper`, `set_projection` (or perspective for 3D), `set_animating`, `to_screen`, `damage_since(rev)`.
- Nodes are data: `RectNode { rect, fill, stroke, radius, corners, shadow, backdrop }` (a colour or a gradient, its shadow only around it, ADR 0427; a blur of what is behind it, ADR 0426), `SurfaceNode { rect, texture, uv,
  opacity, radius, corners, grey, whole_pixels }` (one texel a pixel at rest, ADR 0209; a smaller copy at half size or less, ADR 0424), `GroupNode { transform: Mat4, opacity, clip }` (fades as one picture, ADR 0425), `TextNode { rect, text, style, wrap }`
  (one line with an ellipsis, or wrapped); `Node::with_hit(false)` lets the pointer through a subtree.
- `Compositor::new(&device, &queue, format)`; `register_texture` / `update_texture` / `remove_texture`;
  `set_fonts(Fonts::system() | Fonts::from_data(..))`, with a theme's by `themed(&[ThemeFont])` (ADR 0428); `render(&scene, &view, size) -> FrameStats` draws
  only when something was damaged or animates. One compositor can draw several scenes (one per display). `time_frame` and `gpu_times`: what a frame took the GPU (ADR 0417).
- `Frames::attach(&mut compositor, id, &SurfaceAttach, Source)`: a `specs/surface` frame into its texture (or `submit`,
  then `Submitted::wait`, ADR 0416). `faults` (ADR 0415): errors told, waits; `remake`, `clear` after a lost device.
- Text and look (ADR 0146): cosmic-text with Latin, Hangul, CJK and emoji fallback, glyphs in an atlas, about as heavy light on dark as dark on light (ADR 0428);
  `Tokens` is `theme.tokens`' flat table (follows `var()`), `ChromeTheme::from_tokens` maps it to parts;
  `Chrome` builds windows, bars, previews, toasts, cards, the spread's and the map's parts; `set_theme` restyles.
- `hit_test(&scene, point) -> Option<Hit>`; `headless`: `headless_device()`, `Target`, `read_rgba`. `stage`
  (ADR 0161): the spread's perspective and poses; `Thumbnails` (box-filtered copies), `read_texture`.
- `input` (ADR 0150): `InputRouter::handle(&scene, &Input, now) -> Vec<Out>`, winit-like events to the
  surfaces in their own pixels, the keymap (ADR 0118) first; `surface_message`; ADR 0119's broker; `decided`: the keys read the window manager's window in use (ADR 0230).
- `a11y` (ADR 0155): `DeskA11y`, the chrome and each surface's `a11y.update` grafted where drawn; `flush`, `request`.

Straight alpha, premultiplied textures. Not yet: D3D11/DMA-BUF import (#61).

## Test

```bash
cargo test -p desk-compositor   # unit, hit, snapshots (the spread's at 3.0, 8.8, 19.3 s), text, input, a11y, faults
cargo run -p desk-compositor --release --example demo  # 15 titled windows, endue → amber live
just perf-compositor            # 15 surfaces at 1440p within 4 ms, 50 at 4K (a trend), the starts (the compose bench)
```

Text tests use `tests/fonts` (OFL), looks the bridge's `theme-tokens-request*.json`; snapshots match per platform and
adapter (`tests/support/tolerance.rs`, `UPDATE_SNAPSHOTS=1` rewrites). GPU tests share a device, skip without one
(`DESK_COMPOSITOR_REQUIRE_GPU=1` fails; `DESK_COMPOSITOR_ADAPTER=software`: lavapipe, WARP).
