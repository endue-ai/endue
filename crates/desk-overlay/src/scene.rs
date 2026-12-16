//! A display's plan as a desk-compositor scene, in that display's pixels, on a clear background:
//! outlined grid cells, pill badges with their numbers, the ring with a soft glow outside it (never
//! inside, so what it rings shows through), the caption's box with its words, and the hand: a thin
//! gold ring round the pointer's tip and the agent's name on a gold pill beside it.

use desk_compositor::glam::Vec2;
use desk_compositor::{
    Color, Fill, Rect, RectNode, Scene, Shadow, Stroke, TextAlign, TextNode, TextStyle, Wallpaper,
};

use crate::layout::Plan;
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
    if let Some(ringed) = &plan.ring {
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
        add(&mut scene, node.into());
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
            add(&mut scene, node.into());
            let inset = px(12.0);
            let words_box = Rect::new(
                frame.x + inset,
                frame.y,
                (frame.width - 2.0 * inset).max(1.0),
                frame.height,
            );
            let style = text(px(CAPTION), 500, look.caption_text);
            add(&mut scene, TextNode::new(words_box, words, style).into());
        }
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
