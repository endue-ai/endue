//! A window drawn sharp at rest and inside its corners (#250, ADR 0209). At rest it is drawn on
//! whole device pixels, as the window manager places it (`desk_wm::pixels`): a fill or a floating
//! window scaled with the app lands between them, and so would a place stored at another scale.
//! Its surfaces are then drawn one texel to one pixel; a window under the pointer or gliding has
//! them filtered where they are, so it moves smoothly. A surface that reaches one of the window's
//! corners, or a card over it, takes the frame's radius there, less how far in from the frame's
//! edge it starts, so it never shows past the frame's rounded corner.

use desk_compositor::glam::Vec2;
use desk_compositor::input::Target;
use desk_compositor::{Corners, NodeId, NodeKind, Rect, Scene, SceneError, SurfaceNode};

use super::{Texture, sampled, target};

/// Window rect `r` (CSS pixels) where it is drawn at rest at `scale`: its corner and its size on
/// whole device pixels, as the window manager rounds them.
pub fn at_rest(r: desk_wm::Rect, scale: f32) -> desk_wm::Rect {
    desk_wm::pixels::on_pixels(r, f64::from(scale))
}

/// Fit a window's last paint to the animated box during an edge snap, mapping its input too.
pub(super) fn window_picture(
    at: Rect,
    texture: Texture,
    scale: f32,
    surface: &str,
    follows_snap: bool,
) -> (SurfaceNode, Target) {
    let mut hit = target(surface, Vec2::ZERO);
    if !follows_snap {
        return (sampled(at, texture, scale), hit);
    }
    let (id, (tw, th)) = texture;
    hit.per_unit = Vec2::new(
        tw as f32 / (at.width * scale).max(1.0),
        th as f32 / (at.height * scale).max(1.0),
    );
    (SurfaceNode::new(at, id), hit)
}

/// Every surface under `group` filtered where it is drawn: its window is on its way.
pub fn on_its_way(scene: &mut Scene, group: NodeId) -> Result<(), SceneError> {
    each_part(scene, group, &mut |part| {
        if let NodeKind::Surface(surface) = part {
            surface.whole_pixels = false;
        }
    })
}

/// Every surface and card under `group` (a window's, `size` its CSS size) rounded where it reaches
/// one of the window's corners, concentric with the frame's `radius`. A rectangle with a radius
/// of its own, as the frame and a button are, keeps it.
pub fn inside_corners(
    scene: &mut Scene,
    group: NodeId,
    size: (f32, f32),
    radius: f32,
) -> Result<(), SceneError> {
    if radius <= 0.0 {
        return Ok(());
    }
    let window = Rect::new(0.0, 0.0, size.0, size.1);
    each_part(scene, group, &mut |part| {
        let (rect, own) = match part {
            NodeKind::Surface(s) => (s.rect, (&mut s.radius, &mut s.corners)),
            NodeKind::Rect(r) if r.radius <= 0.0 => (r.rect, (&mut r.radius, &mut r.corners)),
            _ => return,
        };
        if let Some((radius, corners)) = corners_of(window, rect, radius) {
            (*own.0, *own.1) = (radius, corners);
        }
    })
}

/// Which corners of `part` lie in `window`'s rounded corners (each within half the radius of one,
/// both ways), and the radius that keeps them concentric with the frame's.
fn corners_of(window: Rect, part: Rect, radius: f32) -> Option<(f32, Corners)> {
    let reach = radius / 2.0;
    let (w0, w1) = (window.min(), window.max());
    let (p0, p1) = (part.min(), part.max());
    let insets = [
        (p0.x - w0.x, p0.y - w0.y),
        (w1.x - p1.x, p0.y - w0.y),
        (w1.x - p1.x, w1.y - p1.y),
        (p0.x - w0.x, w1.y - p1.y),
    ];
    let reached = insets.map(|(dx, dy)| dx.abs() < reach && dy.abs() < reach);
    if !reached.contains(&true) {
        return None;
    }
    let inset = (insets.iter().zip(reached))
        .filter(|(_, r)| *r)
        .map(|((dx, dy), _)| dx.max(*dy).max(0.0))
        .fold(0.0, f32::max);
    let [a, b, c, d] = reached;
    Some(((radius - inset).max(0.0), Corners::new(a, b, c, d)))
}

/// Change what is drawn under `group`, in the groups in it too.
fn each_part(
    scene: &mut Scene,
    group: NodeId,
    change: &mut dyn FnMut(&mut NodeKind),
) -> Result<(), SceneError> {
    for child in scene.children(group).to_vec() {
        let Some(mut node) = scene.node(child).cloned() else {
            continue;
        };
        if node.is_group() {
            each_part(scene, child, change)?;
        } else {
            change(&mut node.kind);
            scene.set(child, node)?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use desk_compositor::{Chrome, ChromeTheme, Color, RectNode};

    #[test]
    fn a_pane_under_the_title_bar_takes_the_frames_bottom_corners() {
        let window = Rect::new(0.0, 0.0, 400.0, 300.0);
        let body = Rect::new(1.0, 37.0, 398.0, 262.0);
        assert_eq!(
            corners_of(window, body, 12.0),
            Some((11.0, Corners::BOTTOM))
        );
    }

    #[test]
    fn the_windows_own_page_takes_all_four() {
        let window = Rect::new(0.0, 0.0, 400.0, 300.0);
        assert_eq!(corners_of(window, window, 12.0), Some((12.0, Corners::ALL)));
    }

    #[test]
    fn panes_side_by_side_take_their_own_corner_and_one_inside_takes_none() {
        let window = Rect::new(0.0, 0.0, 400.0, 300.0);
        let left = Rect::new(1.0, 37.0, 199.0, 262.0);
        let right = Rect::new(201.0, 37.0, 198.0, 262.0);
        let bl = Corners::new(false, false, false, true);
        let br = Corners::new(false, false, true, false);
        assert_eq!(corners_of(window, left, 12.0), Some((11.0, bl)));
        assert_eq!(corners_of(window, right, 12.0), Some((11.0, br)));
        let top = Rect::new(1.0, 37.0, 398.0, 100.0);
        assert_eq!(corners_of(window, top, 12.0), None);
    }

    #[test]
    fn a_card_takes_the_windows_bottom_corners() {
        let mut scene = Scene::new(800, 600);
        let mut chrome = Chrome::new(ChromeTheme::default());
        let root = scene.root();
        let at = Rect::new(40.0, 30.0, 400.0, 300.0);
        let window = chrome
            .window(&mut scene, root, at, "Notes", None, true)
            .unwrap();
        let rect = |scene: &Scene, id| match scene.node(id).map(|node| &node.kind) {
            Some(NodeKind::Rect(rect)) => *rect,
            other => panic!("{other:?}"),
        };
        let body = window.content;
        let half = Rect::new(body.x, body.y, body.width / 2.0, body.height);
        let top = Rect::new(body.x, body.y, body.width, 100.0);
        let round = |scene: &mut Scene, chrome: &mut Chrome, pane: Rect| {
            let actions = ["Wait", "Stop"];
            let card = chrome
                .card(scene, window.group, pane, "Notes", "", &actions, true)
                .unwrap();
            inside_corners(scene, window.group, (400.0, 300.0), 12.0).unwrap();
            for button in [card[2], card[4]].map(|id| rect(scene, id)) {
                assert!(button.radius > 0.0 && button.corners == Corners::ALL);
            }
            let card = rect(scene, card[0]);
            (card.radius, card.corners)
        };
        let left = Corners::new(false, false, false, true);
        for (pane, own) in [(body, (11.0, Corners::BOTTOM)), (half, (11.0, left))] {
            assert_eq!(round(&mut scene, &mut chrome, pane), own, "{pane:?}");
        }
        let (radius, _) = round(&mut scene, &mut chrome, top);
        assert_eq!(radius, 0.0, "it reaches none");
        // The frame keeps its own, all round.
        let frame = rect(&scene, window.frame);
        assert_eq!((frame.radius, frame.corners), (12.0, Corners::ALL));
        // So does one whose radius is another, where it reaches a corner.
        let other = RectNode {
            radius: 5.0,
            ..RectNode::new(body, Color::WHITE)
        };
        let other = scene.insert(window.group, other).unwrap();
        inside_corners(&mut scene, window.group, (400.0, 300.0), 12.0).unwrap();
        let other = rect(&scene, other);
        assert_eq!((other.radius, other.corners), (5.0, Corners::ALL));
    }

    #[test]
    fn a_window_at_rest_lands_on_whole_device_pixels() {
        let r = desk_wm::Rect::new(510.4, 450.6, 401.0, 300.0);
        assert_eq!(
            at_rest(r, 1.0),
            desk_wm::Rect::new(510.0, 451.0, 401.0, 300.0)
        );
        let at = at_rest(r, 1.25);
        assert!(((at.x * 1.25) - (at.x * 1.25).round()).abs() < 1e-9);
    }
}
