//! The agents' links to the windows they look at (ADR 0407, continued by ADR 0460): a dashed curve
//! from an agent's face, Eris's figure or a floating profile, to each window it looks at, laid
//! against the frame actually drawn (ADR 0211). A round face sends it from its rim.
use desk_compositor::glam::{Mat4, Vec2};
use desk_compositor::{
    ChromeTheme, GroupNode, Node, NodeId, Rect, RectNode, Scene, SceneError, Stroke,
};

use super::super::draw::rect;
use super::super::report::TalkLink;

fn centre(r: Rect) -> Vec2 {
    r.min() + Vec2::new(r.width, r.height) * 0.5
}

/// The point on a box facing the other end; from inside, the nearest edge.
fn border(r: Rect, toward: Vec2) -> Vec2 {
    let mid = centre(r);
    let delta = toward - mid;
    let half = mid - r.min();
    if delta.abs().cmple(half).all() {
        let left = toward.x - r.x;
        let right = r.x + r.width - toward.x;
        let top = toward.y - r.y;
        let bottom = r.y + r.height - toward.y;
        let nearest = left.min(right).min(top).min(bottom);
        if left == nearest {
            return Vec2::new(r.x, toward.y);
        }
        if right == nearest {
            return Vec2::new(r.x + r.width, toward.y);
        }
        if top == nearest {
            return Vec2::new(toward.x, r.y);
        }
        return Vec2::new(toward.x, r.y + r.height);
    }
    mid + delta / (delta.abs() / half).max_element()
}

/// Where a link leaves its source `from` toward `window`: on the rim of the circle inscribed in
/// `from`, facing the window's centre, when the source is `round`; else on its box.
fn source(from: Rect, round: bool, window: Rect) -> Vec2 {
    let toward = centre(window);
    if !round {
        return border(from, toward);
    }
    let mid = centre(from);
    let radius = from.width.min(from.height) * 0.5;
    // A window centred on the face: from the top of its rim.
    let facing = (toward - mid).try_normalize().unwrap_or(Vec2::NEG_Y);
    mid + facing * radius
}

/// One link, from its agent's face to `window` as drawn, under `parent`: nothing for a face or a
/// window of no size. At full strength when `lit`, softer when not.
pub(super) fn draw(
    scene: &mut Scene,
    parent: NodeId,
    theme: &ChromeTheme,
    link: &TalkLink,
    window: Rect,
) -> Result<(), SceneError> {
    let face = rect(link.from);
    if [face.width, face.height, window.width, window.height]
        .iter()
        .any(|v| *v <= 0.0)
    {
        return Ok(());
    }
    let from = source(face, link.round, window);
    let to = border(window, from);
    let length = from.distance(to);
    if !length.is_finite() {
        return Ok(());
    }
    let alpha = if link.lit { 1.0 } else { 0.6 };
    let ink = theme.window.subtitle.color.fade(alpha);
    let lift = (length / 6.0).min(48.0);
    // A quadratic bowed upward, as the page's SVG drew it (ADR 0407). Bound work for windows far
    // outside the viewport.
    let point = |t: f32| from.lerp(to, t) - Vec2::Y * (4.0 * lift * t * (1.0 - t));
    let dashes = (length / 8.0).ceil().clamp(1.0, 2048.0);
    for i in 0..dashes as u32 {
        let a = point(i as f32 / dashes);
        let b = point((i as f32 + 0.5) / dashes);
        let d = b - a;
        let group = GroupNode {
            transform: Mat4::from_translation(a.extend(0.0))
                * Mat4::from_rotation_z(d.y.atan2(d.x)),
            ..GroupNode::default()
        };
        let group = scene.insert(parent, Node::from(group).with_hit(false))?;
        let dash = RectNode {
            radius: 0.75,
            ..RectNode::new(Rect::new(-0.75, -0.75, d.length() + 1.5, 1.5), ink)
        };
        scene.insert(group, dash)?;
    }
    for (p, radius, fill, stroke) in [
        (from, 2.5, ink, None),
        (
            to,
            4.0,
            theme.bar.fill.fade(alpha),
            Some(Stroke {
                color: ink,
                width: 1.5,
            }),
        ),
    ] {
        let at = Rect::new(p.x - radius, p.y - radius, 2.0 * radius, 2.0 * radius);
        let node = RectNode {
            radius,
            stroke,
            ..RectNode::new(at, fill)
        };
        scene.insert(parent, Node::from(node).with_hit(false))?;
    }
    Ok(())
}

#[cfg(test)]
#[path = "talk_link_tests.rs"]
mod tests;
