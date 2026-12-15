//! A window Eris is at (ADR 0271, ADR 0760): lit in the star's colour, the brand's mark of an agent
//! at work, from outside its frame: a thin rim three pixels out and a small halo past it, as bright
//! as the page says (softly while she looks at the window, faintly on the one the person is using,
//! fully while she uses it), and while she uses it one light running round the rim, a lap in
//! [`LAP_MS`]. The glow and the light lie under the frame in the window's group: they move with the
//! window, show only outside it and go under whatever lies over the window.

use super::{Chrome, Role, WindowChrome};
use crate::convert::{byte_near, short_near};
use crate::node::{Node, NodeId, RectNode};
use crate::scene::{Scene, SceneError};
use crate::types::{Color, Rect, Shadow, Stroke};
use glam::Vec2;
use std::f32::consts::{FRAC_PI_2, PI};

/// How far outside the frame the rim's outer edge lies, and the rim's width: a gap of
/// `RIM_OUT - RIM` between the frame and the rim.
const RIM_OUT: f32 = 3.0;
const RIM: f32 = 1.5;
/// The halo's blur radius.
const HALO: f32 = 16.0;
/// The rim's and the halo's alpha at full brightness.
const RIM_ALPHA: f32 = 0.75;
const HALO_ALPHA: f32 = 0.32;
/// The running light: its size, its own glow's blur, and that glow's alpha.
const LIGHT: f32 = 6.0;
const LIGHT_BLUR: f32 = 10.0;
const LIGHT_HALO: f32 = 0.9;
/// How many places round the rim the light can stand at.
const PLACES: u16 = 1000;

/// One lap of the running light, in milliseconds.
pub const LAP_MS: u64 = 8_000;
/// From how bright a light runs: only while she uses the window, not while she looks at it or on
/// the window the person is using.
pub const LIGHT_FROM: f32 = 0.95;

/// How far round its lap the light is, 0 to 1, `ms` after a fixed moment.
pub fn light_at(ms: u64) -> f32 {
    (ms % LAP_MS) as f32 / LAP_MS as f32
}

/// The point `t` of the way round `rect`'s outline, rounded `radius` at each corner, clockwise
/// from the left end of its top edge; `t` wraps.
pub fn rim_point(rect: Rect, radius: f32, t: f32) -> Vec2 {
    let r = radius.clamp(0.0, rect.width.min(rect.height).max(0.0) / 2.0);
    let (w, h) = (rect.width - 2.0 * r, rect.height - 2.0 * r);
    let arc = FRAC_PI_2 * r;
    let total = 2.0 * (w + h) + 4.0 * arc;
    let (left, top) = (rect.x, rect.y);
    let (right, bottom) = (left + rect.width, top + rect.height);
    if total <= 0.0 {
        return Vec2::new(left, top);
    }
    let mut d = t.rem_euclid(1.0) * total;
    let turn = |cx: f32, cy: f32, from: f32, d: f32| {
        let a = from + d / r;
        Vec2::new(cx + r * a.cos(), cy + r * a.sin())
    };
    // Each stretch in turn: an edge, then the corner after it.
    let stretches: [(f32, &dyn Fn(f32) -> Vec2); 8] = [
        (w, &|d| Vec2::new(left + r + d, top)),
        (arc, &|d| turn(right - r, top + r, -FRAC_PI_2, d)),
        (h, &|d| Vec2::new(right, top + r + d)),
        (arc, &|d| turn(right - r, bottom - r, 0.0, d)),
        (w, &|d| Vec2::new(right - r - d, bottom)),
        (arc, &|d| turn(left + r, bottom - r, FRAC_PI_2, d)),
        (h, &|d| Vec2::new(left, bottom - r - d)),
        (arc, &|d| turn(left + r, top + r, PI, d)),
    ];
    for (length, at) in stretches {
        if d < length {
            return at(d);
        }
        d -= length;
    }
    Vec2::new(left + r, top)
}

impl Chrome {
    /// Light `window` `level` bright, 0 (nothing is drawn) to 1: under its frame, letting the
    /// pointer through.
    pub fn glow(
        &mut self,
        scene: &mut Scene,
        window: &WindowChrome,
        level: f32,
    ) -> Result<Option<NodeId>, SceneError> {
        let level = byte_near(level.clamp(0.0, 1.0) * 100.0);
        if level == 0 {
            return Ok(None);
        }
        let base = self.part_mut(window.frame)?.base;
        let node = self.add(scene, window.group, Role::WindowGlow(level), base, "")?;
        let lit = scene
            .node(node)
            .cloned()
            .ok_or(SceneError::NoSuchNode(node))?;
        scene.set(node, lit.with_hit(false))?;
        scene.reorder(node, 0)?;
        Ok(Some(node))
    }

    /// The light running round `window`'s rim, `at` of the way round (see [`light_at`]), while it
    /// is lit `level` bright: none below [`LIGHT_FROM`]. Under the frame, over its glow, letting
    /// the pointer through.
    pub fn glow_light(
        &mut self,
        scene: &mut Scene,
        window: &WindowChrome,
        level: f32,
        at: f32,
    ) -> Result<Option<NodeId>, SceneError> {
        if level.is_nan() || level < LIGHT_FROM {
            return Ok(None);
        }
        let level = byte_near(level.min(1.0) * 100.0);
        let at = short_near(at.rem_euclid(1.0) * f32::from(PLACES)) % PLACES;
        let base = self.part_mut(window.frame)?.base;
        let role = Role::WindowLight { level, at };
        let node = self.add(scene, window.group, role, base, "")?;
        let light = scene
            .node(node)
            .cloned()
            .ok_or(SceneError::NoSuchNode(node))?;
        scene.set(node, light.with_hit(false))?;
        let frame = scene
            .children(window.group)
            .iter()
            .position(|c| *c == window.frame);
        scene.reorder(node, frame.unwrap_or(0))?;
        Ok(Some(node))
    }

    /// The glow around a window whose frame is `base`, `level` hundredths bright.
    pub(super) fn glow_node(&self, base: Rect, level: u8) -> Node {
        let w = &self.theme.window;
        let bright = f32::from(level) / 100.0;
        RectNode {
            stroke: Some(Stroke {
                width: RIM,
                color: w.glow.fade(RIM_ALPHA * bright),
            }),
            radius: w.radius + RIM_OUT,
            shadow: Some(Shadow {
                offset: Vec2::ZERO,
                blur: HALO,
                spread: 0.0,
                color: w.glow.fade(HALO_ALPHA * bright),
            }),
            ..RectNode::new(base.inflate(RIM_OUT), Color::TRANSPARENT)
        }
        .into()
    }

    /// The light on the rim of a window whose frame is `base`, `at` thousandths of the way round.
    pub(super) fn light_node(&self, base: Rect, level: u8, at: u16) -> Node {
        let w = &self.theme.window;
        let bright = f32::from(level) / 100.0;
        // Along the middle of the rim.
        let middle = RIM_OUT - RIM / 2.0;
        let p = rim_point(
            base.inflate(middle),
            w.radius + middle,
            f32::from(at) / f32::from(PLACES),
        );
        let half = LIGHT / 2.0;
        RectNode {
            radius: half,
            shadow: Some(Shadow {
                offset: Vec2::ZERO,
                blur: LIGHT_BLUR,
                spread: 0.0,
                color: w.glow.fade(LIGHT_HALO * bright),
            }),
            ..RectNode::new(
                Rect::new(p.x - half, p.y - half, LIGHT, LIGHT),
                w.glow.fade(bright),
            )
        }
        .into()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::node::NodeKind;
    use crate::theme::{ChromeTheme, Tokens};

    fn lit(scene: &Scene, node: NodeId) -> RectNode {
        match &scene.node(node).unwrap().kind {
            NodeKind::Rect(rect) => *rect,
            other => panic!("the glow is a rectangle, not {other:?}"),
        }
    }

    #[test]
    fn a_window_eris_is_at_glows_in_the_stars_colour_just_outside_its_frame_and_under_it() {
        let mut scene = Scene::new(800, 600);
        let mut chrome = Chrome::new(ChromeTheme::default());
        let root = scene.root();
        let at = Rect::new(100.0, 80.0, 400.0, 300.0);
        let w = chrome
            .window(&mut scene, root, at, "Mail", None, false)
            .unwrap();
        let glow = chrome.glow(&mut scene, &w, 1.0).unwrap().expect("lit");
        let brand = chrome.theme().window.glow;
        let node = lit(&scene, glow);
        // The rim lies 3 px outside the frame, 1.5 px wide, a gap before it, in the window's
        // own units.
        assert_eq!(node.rect, Rect::new(-3.0, -3.0, 406.0, 306.0));
        assert_eq!(node.radius, chrome.theme().window.radius + 3.0);
        assert_eq!(
            node.fill,
            Color::TRANSPARENT.into(),
            "nothing over the window"
        );
        let rim = node.stroke.unwrap();
        assert_eq!((rim.width, rim.color), (1.5, brand.fade(0.75)));
        let halo = node.shadow.unwrap();
        assert_eq!(
            (halo.offset, halo.spread, halo.blur),
            (Vec2::ZERO, 0.0, 16.0)
        );
        assert_eq!(halo.color, brand.fade(0.32));
        // Under the frame, so only what lies outside the window shows; the pointer goes through.
        assert_eq!(scene.children(w.group)[..2], [glow, w.frame]);
        assert!(!scene.node(glow).unwrap().hit);
    }

    #[test]
    fn a_window_she_only_looks_at_glows_softer_and_a_dark_one_has_no_glow_at_all() {
        let mut scene = Scene::new(800, 600);
        let mut chrome = Chrome::new(ChromeTheme::default());
        let root = scene.root();
        let at = Rect::new(0.0, 0.0, 400.0, 300.0);
        let w = chrome
            .window(&mut scene, root, at, "Mail", None, true)
            .unwrap();
        let before = scene.children(w.group).len();
        assert_eq!(chrome.glow(&mut scene, &w, 0.0).unwrap(), None);
        assert_eq!(chrome.glow(&mut scene, &w, -1.0).unwrap(), None);
        assert_eq!(scene.children(w.group).len(), before, "nothing drawn");
        let soft = chrome.glow(&mut scene, &w, 0.6).unwrap().expect("lit");
        let brand = chrome.theme().window.glow;
        let rim = lit(&scene, soft).stroke.unwrap().color;
        assert!((rim.a - brand.a * 0.45).abs() < 1e-6, "{rim:?}");
        let halo = lit(&scene, soft).shadow.unwrap().color;
        assert!((halo.a - brand.a * 0.192).abs() < 1e-6, "{halo:?}");
        // The window the person is using: a faint rim.
        let faint = chrome.glow(&mut scene, &w, 0.3).unwrap().expect("lit");
        let rim = lit(&scene, faint).stroke.unwrap().color;
        assert!((rim.a - brand.a * 0.225).abs() < 1e-6, "{rim:?}");
        // Past full it is full.
        let full = chrome.glow(&mut scene, &w, 7.0).unwrap().expect("lit");
        assert_eq!(lit(&scene, full).stroke.unwrap().color, brand.fade(0.75));
    }

    #[test]
    fn the_glow_takes_the_themes_star_and_follows_a_new_look() {
        let mut scene = Scene::new(800, 600);
        let mut chrome = Chrome::new(ChromeTheme::default());
        let root = scene.root();
        let at = Rect::new(0.0, 0.0, 400.0, 300.0);
        let w = chrome
            .window(&mut scene, root, at, "Mail", None, false)
            .unwrap();
        let glow = chrome.glow(&mut scene, &w, 1.0).unwrap().expect("lit");
        assert_eq!(
            lit(&scene, glow).stroke.unwrap().color,
            Color::hex(0xb6a3f5).fade(0.75),
            "the endue look's star"
        );
        let amber: Tokens = [("star", "#f2b84b")].into_iter().collect();
        chrome.set_theme(&mut scene, ChromeTheme::from_tokens(&amber));
        let node = scene.node(glow).unwrap();
        assert!(!node.hit, "still lets the pointer through");
        assert_eq!(
            lit(&scene, glow).stroke.unwrap().color,
            Color::hex(0xf2b84b).fade(0.75)
        );
    }

    #[test]
    fn a_point_round_the_rim_goes_clockwise_from_the_top_edge_and_wraps() {
        let r = Rect::new(10.0, 20.0, 100.0, 60.0);
        let near = |a: Vec2, b: Vec2| (a - b).length() < 1e-3;
        // No corners: the perimeter is 320, the top edge its first 100.
        assert!(near(rim_point(r, 0.0, 0.0), Vec2::new(10.0, 20.0)));
        assert!(near(rim_point(r, 0.0, 50.0 / 320.0), Vec2::new(60.0, 20.0)));
        assert!(near(
            rim_point(r, 0.0, 130.0 / 320.0),
            Vec2::new(110.0, 50.0)
        ));
        assert!(near(
            rim_point(r, 0.0, 210.0 / 320.0),
            Vec2::new(60.0, 80.0)
        ));
        assert!(near(
            rim_point(r, 0.0, 290.0 / 320.0),
            Vec2::new(10.0, 50.0)
        ));
        assert!(
            near(rim_point(r, 0.0, 1.0), rim_point(r, 0.0, 0.0)),
            "it wraps"
        );
        assert!(near(rim_point(r, 0.0, -0.25), rim_point(r, 0.0, 0.75)));
        // Rounded corners: it starts where the top edge leaves the corner and goes round it.
        let round = rim_point(r, 10.0, 0.0);
        assert!(near(round, Vec2::new(20.0, 20.0)), "{round:?}");
        let total = 2.0 * (80.0 + 40.0) + 2.0 * PI * 10.0;
        let corner = rim_point(r, 10.0, (80.0 + FRAC_PI_2 * 5.0) / total);
        let mid = Vec2::new(
            100.0 + 10.0 * (PI / 4.0).sin(),
            30.0 - 10.0 * (PI / 4.0).cos(),
        );
        assert!(
            near(corner, mid),
            "halfway round the top right corner: {corner:?}"
        );
        // Every point lies on the outline: never inside the box less the corners.
        for i in 0..200 {
            let p = rim_point(r, 10.0, i as f32 / 200.0);
            let on_edge = [p.x - 10.0, 110.0 - p.x, p.y - 20.0, 80.0 - p.y]
                .iter()
                .any(|d| d.abs() < 1e-3);
            let corner = [(20.0, 30.0), (100.0, 30.0), (100.0, 70.0), (20.0, 70.0)]
                .iter()
                .any(|(x, y)| ((p - Vec2::new(*x, *y)).length() - 10.0).abs() < 1e-3);
            assert!(on_edge || corner, "{p:?} is off the outline");
        }
    }

    #[test]
    fn the_light_laps_in_eight_seconds() {
        assert_eq!(light_at(0), 0.0);
        assert_eq!(light_at(2_000), 0.25);
        assert_eq!(light_at(LAP_MS + 4_000), 0.5);
    }

    #[test]
    fn a_light_runs_round_the_rim_only_while_she_uses_the_window_under_its_frame() {
        let mut scene = Scene::new(800, 600);
        let mut chrome = Chrome::new(ChromeTheme::default());
        let root = scene.root();
        let at = Rect::new(100.0, 80.0, 400.0, 300.0);
        let w = chrome
            .window(&mut scene, root, at, "Mail", None, false)
            .unwrap();
        let glow = chrome.glow(&mut scene, &w, 1.0).unwrap().expect("lit");
        // While she only looks at it, or on the window the person is using, no light runs.
        assert_eq!(chrome.glow_light(&mut scene, &w, 0.6, 0.0).unwrap(), None);
        assert_eq!(chrome.glow_light(&mut scene, &w, 0.3, 0.0).unwrap(), None);
        assert_eq!(
            chrome.glow_light(&mut scene, &w, f32::NAN, 0.0).unwrap(),
            None
        );
        let light = (chrome.glow_light(&mut scene, &w, 1.0, 0.0).unwrap()).expect("runs");
        let node = lit(&scene, light);
        let brand = chrome.theme().window.glow;
        // At the start of its lap it is on the middle of the rim's top edge, past the corner.
        let radius = chrome.theme().window.radius;
        let middle = Rect::new(0.0, 0.0, 400.0, 300.0).inflate(2.25);
        let p = rim_point(middle, radius + 2.25, 0.0);
        assert_eq!(node.rect, Rect::new(p.x - 3.0, p.y - 3.0, 6.0, 6.0));
        assert!(
            (node.rect.y + 3.0 + 2.25).abs() < 1e-4,
            "on the rim, 2.25 px above the frame"
        );
        assert_eq!(node.fill, brand.into());
        assert_eq!(node.shadow.unwrap().color, brand.fade(0.9));
        // Over the glow, under the frame; the pointer goes through.
        assert_eq!(scene.children(w.group)[..3], [glow, light, w.frame]);
        assert!(!scene.node(light).unwrap().hit);
        // Two fifths of the way round it has gone past the top right corner, down the right edge.
        let later = chrome
            .glow_light(&mut scene, &w, 1.0, 0.4)
            .unwrap()
            .unwrap();
        let rect = lit(&scene, later).rect;
        assert!((rect.x + 3.0 - 402.25).abs() < 1e-3, "{rect:?}");
        assert!(
            rect.y + 3.0 > radius && rect.y + 3.0 < 300.0 - radius,
            "{rect:?}"
        );
    }
}
