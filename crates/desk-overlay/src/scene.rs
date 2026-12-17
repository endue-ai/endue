//! A display's plan as a desk-compositor scene, in that display's pixels, on a clear background:
//! outlined grid cells, pill badges with their numbers, the ring with a soft glow outside it (never
//! inside, so what it rings shows through), the caption's box with its words, the teaching marks
//! drawn the same with their step's round badge and the dotted arrows between steps (ADR 0787), and
//! the hand: a thin gold ring round the pointer's tip and the agent's name on a gold pill beside it.
//! Under them all, her threads to windows outside the desk (ADR 0790): a thin rim outside each
//! window's frame with a soft glow outward, whole or in the pieces no window in front covers, her
//! still dots, and the ticks in the window's margin (ADR 0792), in the thread's colour.

use desk_compositor::glam::Vec2;
use desk_compositor::{
    Color, Fill, Rect, RectNode, Scene, Shadow, Stroke, TextAlign, TextNode, TextStyle, Wallpaper,
};

use crate::layout::{Plan, Ringed, Strung};
use crate::look::Look;
use crate::marks::Frame;

/// Line widths and corner radii, in points.
const CELL_LINE: f64 = 2.0;
const CELL_RADIUS: f64 = 6.0;
const RING_LINE: f64 = 3.0;
const RING_RADIUS: f64 = 10.0;
const CAPTION_RADIUS: f64 = 10.0;
const HALO_LINE: f64 = 2.0;
/// Text sizes, in points.
const NUMBER: f64 = 12.0;
const CELL_NUMBER: f64 = 18.0;
const CAPTION: f64 = 14.0;
const NAME: f64 = 12.0;
const STEP_NUMBER: f64 = 13.0;
/// A rim's corners, and how clear her dots are outside the desk (calm, ADR 0790): a grey thread's
/// fainter, as on the desk.
const RIM_RADIUS: f64 = 10.0;
const DOTS: f32 = 0.55;
const GREY_DOTS: f32 = 0.35;
/// How clear a tick is, where she wrote and where she read, and an earlier read's dot, as on the
/// desk (`thread-ticks.ts`).
const TICK_WRITE: f32 = 1.0;
const TICK_READ: f32 = 0.85;
const TICK_EARLIER: f32 = 0.5;

/// The scene for `plan` on a window of `size` pixels, `scale` pixels a point.
pub fn scene(plan: &Plan, size: (u32, u32), scale: f64, look: &Look) -> Scene {
    let mut scene = Scene::new(size.0, size.1);
    scene.set_wallpaper(Wallpaper::Solid(Color::TRANSPARENT));
    let px = |v: f64| desk_compositor::convert::single(v * scale);
    let rect = |f: &Frame| Rect::new(px(f.x), px(f.y), px(f.width), px(f.height));
    let root = scene.root();
    let add = |scene: &mut Scene, node: desk_compositor::Node| {
        // The root takes any number of children: an insert under it does not fail.
        let _ = scene.insert(root, node);
    };
    for strung in &plan.strands {
        strand(&mut scene, strung, look, &rect, &px);
    }
    for cell in &plan.cells {
        let node = RectNode {
            stroke: Some(Stroke {
                width: px(CELL_LINE),
                color: look.badge.fade(0.85),
            }),
            radius: px(CELL_RADIUS),
            ..RectNode::new(rect(cell), Color::TRANSPARENT)
        };
        add(&mut scene, node.into());
    }
    for badge in &plan.badges {
        let frame = rect(&badge.frame);
        let node = RectNode {
            radius: frame.height / 2.0,
            shadow: Some(Shadow {
                offset: Vec2::new(0.0, px(1.0)),
                blur: px(4.0),
                spread: 0.0,
                color: Color::new(0.0, 0.0, 0.0, 0.35),
            }),
            ..RectNode::new(frame, Fill::from(look.badge))
        };
        add(&mut scene, node.into());
        let size = if badge.cell { CELL_NUMBER } else { NUMBER };
        let style = text(px(size), 700, look.number);
        add(
            &mut scene,
            TextNode::new(frame, &badge.number.to_string(), style).into(),
        );
    }
    // The arrows first, so a ring's caption covers a dot that crosses it.
    for dot in &plan.dots {
        let frame = rect(dot);
        let node = RectNode {
            radius: frame.height / 2.0,
            ..RectNode::new(frame, Fill::from(look.ring))
        };
        add(&mut scene, node.into());
    }
    for ringed in plan.ring.iter().chain(&plan.kept) {
        ring(&mut scene, ringed, look, &rect, &px);
    }
    if let Some(hand) = &plan.hand {
        let halo = rect(&hand.halo);
        let node = RectNode {
            stroke: Some(Stroke {
                width: px(HALO_LINE),
                color: look.hand.fade(0.8),
            }),
            radius: halo.height / 2.0,
            shadow: Some(Shadow {
                offset: Vec2::ZERO,
                blur: px(6.0),
                spread: 0.0,
                color: look.hand.fade(0.45),
            }),
            ..RectNode::new(halo, Color::TRANSPARENT)
        };
        add(&mut scene, node.into());
        let (name, frame) = &hand.name;
        let frame = rect(frame);
        let node = RectNode {
            radius: frame.height / 2.0,
            shadow: Some(Shadow {
                offset: Vec2::new(0.0, px(1.0)),
                blur: px(4.0),
                spread: 0.0,
                color: Color::new(0.0, 0.0, 0.0, 0.35),
            }),
            ..RectNode::new(frame, Fill::from(look.hand))
        };
        add(&mut scene, node.into());
        let style = text(px(NAME), 600, look.hand_text);
        add(&mut scene, TextNode::new(frame, name, style).into());
    }
    scene
}

/// A ring round what she points at, its caption, and its step's round badge.
fn ring(
    scene: &mut Scene,
    ringed: &Ringed,
    look: &Look,
    rect: &impl Fn(&Frame) -> Rect,
    px: &impl Fn(f64) -> f32,
) {
    let root = scene.root();
    let add = |scene: &mut Scene, node: desk_compositor::Node| {
        let _ = scene.insert(root, node);
    };
    let node = RectNode {
        stroke: Some(Stroke {
            width: px(RING_LINE),
            color: look.ring,
        }),
        radius: px(RING_RADIUS),
        shadow: Some(Shadow {
            offset: Vec2::ZERO,
            blur: px(10.0),
            spread: px(1.0),
            color: look.ring.fade(0.55),
        }),
        ..RectNode::new(rect(&ringed.ring), Color::TRANSPARENT)
    };
    add(scene, node.into());
    if let Some((words, frame)) = &ringed.caption {
        let frame = rect(frame);
        let node = RectNode {
            radius: px(CAPTION_RADIUS),
            shadow: Some(Shadow {
                offset: Vec2::new(0.0, px(2.0)),
                blur: px(8.0),
                spread: 0.0,
                color: Color::new(0.0, 0.0, 0.0, 0.3),
            }),
            ..RectNode::new(frame, Fill::from(look.caption))
        };
        add(scene, node.into());
        let inset = px(12.0);
        let words_box = Rect::new(
            frame.x + inset,
            frame.y,
            (frame.width - 2.0 * inset).max(1.0),
            frame.height,
        );
        let style = text(px(CAPTION), 500, look.caption_text);
        add(scene, TextNode::new(words_box, words, style).into());
    }
    if let Some((step, frame)) = &ringed.step {
        let frame = rect(frame);
        let node = RectNode {
            radius: frame.height / 2.0,
            shadow: Some(Shadow {
                offset: Vec2::new(0.0, px(1.0)),
                blur: px(4.0),
                spread: 0.0,
                color: Color::new(0.0, 0.0, 0.0, 0.35),
            }),
            ..RectNode::new(
                frame,
                Fill::from(Color {
                    a: 1.0,
                    ..look.ring
                }),
            )
        };
        add(scene, node.into());
        let style = text(px(STEP_NUMBER), 700, look.step_text);
        add(scene, TextNode::new(frame, &step.to_string(), style).into());
    }
}

/// A thread to a window outside the desk: its rim and its dots.
fn strand(
    scene: &mut Scene,
    strung: &Strung,
    look: &Look,
    rect: &impl Fn(&Frame) -> Rect,
    px: &impl Fn(f64) -> f32,
) {
    let root = scene.root();
    let add = |scene: &mut Scene, node: desk_compositor::Node| {
        let _ = scene.insert(root, node);
    };
    let colour = look.thread(strung.hue);
    let level = strung.level.clamp(0.0, 1.0);
    match &strung.pieces {
        None => {
            let node = RectNode {
                stroke: Some(Stroke {
                    width: px(crate::strands::RIM_LINE),
                    color: colour.fade(level),
                }),
                radius: px(RIM_RADIUS),
                shadow: Some(Shadow {
                    offset: Vec2::ZERO,
                    blur: px(8.0),
                    spread: 0.0,
                    color: colour.fade(level * 0.6),
                }),
                ..RectNode::new(rect(&strung.rim), Color::TRANSPARENT)
            };
            add(scene, node.into());
        }
        Some(pieces) => {
            for piece in pieces {
                let node = RectNode::new(rect(piece), Fill::from(colour.fade(level)));
                add(scene, node.into());
            }
        }
    }
    let clear = if strung.hue == crate::strands::Hue::Grey {
        GREY_DOTS
    } else {
        DOTS
    };
    for dot in &strung.dots {
        let frame = rect(dot);
        let node = RectNode {
            radius: frame.height / 2.0,
            ..RectNode::new(frame, Fill::from(colour.fade(clear)))
        };
        add(scene, node.into());
    }
    for tick in &strung.ticks {
        let frame = rect(&tick.frame);
        let alpha = match (tick.now, tick.write) {
            (false, _) => TICK_EARLIER,
            (true, true) => TICK_WRITE,
            (true, false) => TICK_READ,
        };
        let node = RectNode {
            radius: frame.width.min(frame.height) / 2.0,
            ..RectNode::new(frame, Fill::from(colour.fade(alpha)))
        };
        add(scene, node.into());
    }
}

fn text(size: f32, weight: u16, color: Color) -> TextStyle {
    TextStyle {
        size,
        weight,
        color,
        line_height: 1.2,
        align: TextAlign::Center,
        ..TextStyle::default()
    }
}
