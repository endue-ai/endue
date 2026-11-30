//! What a rectangle draws (#909, ADR 0427): its shadow only around it, each corner round or square,
//! and one colour or two along an angle.

mod shapes_support;
mod support;

use desk_compositor::glam::Vec2;
use desk_compositor::headless::Target;
use desk_compositor::*;
use shapes_support::{BACK, assert_drawn, drawn};
use support::{FORMAT, SIZE, assert_snapshot, compositor, gpu, near, pixel, render};

const CARD: Rect = Rect::new(50.0, 36.0, 150.0, 80.0);

fn shadow() -> Shadow {
    Shadow {
        offset: Vec2::new(5.0, 9.0),
        blur: 18.0,
        spread: 3.0,
        color: Color::new(0.0, 0.05, 0.1, 0.8),
    }
}

fn card(fill: impl Into<Fill>) -> RectNode {
    RectNode {
        radius: 14.0,
        shadow: Some(shadow()),
        ..RectNode::new(CARD, fill)
    }
}

fn stroke(width: f32, alpha: f32) -> Option<Stroke> {
    let color = Color::new(1.0, 0.8, 0.1, alpha);
    Some(Stroke { width, color })
}

fn bands(angle: f32) -> Gradient {
    Gradient {
        from: Color::new(0.9, 0.2, 0.1, 1.0),
        to: Color::new(0.1, 0.3, 0.9, 1.0),
        angle,
    }
}

#[test]
fn a_translucent_cards_shadow_is_only_around_it() {
    let Some(gpu) = gpu("a_translucent_cards_shadow_is_only_around_it") else {
        return;
    };
    let fill = |alpha: f32| Color::new(0.9, 0.4, 0.2, alpha);
    let half = card(fill(0.5));
    let shadowed = |change: &dyn Fn(&mut Shadow)| {
        let mut shadow = shadow();
        change(&mut shadow);
        Some(shadow)
    };
    let see_through = Gradient {
        from: fill(0.1),
        to: fill(0.9),
        angle: 70.0,
    };
    for (name, node, scale) in [
        ("half filled", half, 1.0),
        ("almost opaque", card(fill(0.92)), 1.0),
        ("opaque", card(fill(1.0)), 1.0),
        ("no fill", card(fill(0.0)), 1.0),
        (
            "no fill in a see-through stroke",
            RectNode {
                stroke: stroke(2.0, 0.6),
                ..card(Color::TRANSPARENT)
            },
            1.0,
        ),
        (
            "a see-through stroke round an opaque fill",
            RectNode {
                stroke: stroke(6.0, 0.4),
                ..card(fill(1.0))
            },
            1.0,
        ),
        (
            "an opaque stroke round a see-through fill",
            RectNode {
                stroke: stroke(1.0, 1.0),
                ..half
            },
            1.0,
        ),
        (
            "a stroke of less than a pixel",
            RectNode {
                stroke: stroke(0.4, 1.0),
                rect: Rect::new(50.3, 36.6, 150.0, 80.0),
                ..half
            },
            1.0,
        ),
        (
            "a stroke of no width",
            RectNode {
                stroke: stroke(0.0, 1.0),
                ..half
            },
            1.0,
        ),
        (
            "a stroke that cannot be seen",
            RectNode {
                stroke: stroke(5.0, 0.0),
                ..half
            },
            1.0,
        ),
        ("two colours", card(see_through), 1.0),
        (
            "two colours, and its shadow far to the right",
            RectNode {
                rect: Rect::new(50.5, 36.5, 60.0, 40.0),
                shadow: shadowed(&|s| s.offset = Vec2::new(25.0, 0.0)),
                ..card(see_through)
            },
            1.0,
        ),
        (
            "off whole pixels",
            RectNode {
                rect: Rect::new(50.4, 36.7, 149.5, 80.2),
                ..half
            },
            1.0,
        ),
        (
            "no blur",
            RectNode {
                shadow: shadowed(&|s| s.blur = 0.0),
                ..half
            },
            1.0,
        ),
        (
            "smaller than its card",
            RectNode {
                shadow: shadowed(&|s| s.spread = -6.0),
                ..half
            },
            1.0,
        ),
        (
            "square at the top",
            RectNode {
                corners: Corners::BOTTOM,
                ..half
            },
            1.0,
        ),
        (
            "two corners across",
            RectNode {
                corners: Corners::new(true, false, true, false),
                stroke: stroke(1.0, 0.5),
                ..half
            },
            1.0,
        ),
        (
            "square all round",
            RectNode {
                corners: Corners::NONE,
                ..half
            },
            1.0,
        ),
        (
            "twice as large",
            RectNode {
                rect: Rect::new(25.2, 18.0, 75.0, 40.0),
                stroke: stroke(0.3, 0.7),
                ..half
            },
            2.0,
        ),
    ] {
        let (covered, got) = assert_drawn(&gpu, name, node, scale);
        // To the bit: the card without its shadow inside, and outside the shadow of a card that
        // hides what is under it, which is drawn as it was.
        let without = RectNode {
            shadow: None,
            ..node
        };
        let without = drawn(&gpu, without, scale);
        let hidden = RectNode {
            fill: Color::BLACK.into(),
            stroke: None,
            ..node
        };
        let hidden = drawn(&gpu, hidden, scale);
        for (i, covered) in covered.into_iter().enumerate() {
            let pixel = i * 4..i * 4 + 4;
            if covered == 1.0 {
                assert_eq!(got[pixel.clone()], without[pixel], "{name}: inside, {i}");
            } else if covered == 0.0 {
                assert_eq!(got[pixel.clone()], hidden[pixel], "{name}: outside, {i}");
            }
        }
    }
}

#[test]
fn a_gradient_runs_along_its_angle_as_in_css() {
    let Some(gpu) = gpu("a_gradient_runs_along_its_angle_as_in_css") else {
        return;
    };
    let angles = [0.0, 30.0, 90.0, 135.0, 180.0, 200.5, 270.0, 359.0, -45.0];
    for angle in angles.into_iter().chain([360.0, 765.0]) {
        for rect in [CARD, Rect::new(90.5, 8.0, 40.0, 140.3)] {
            let node = RectNode {
                radius: 8.0,
                stroke: stroke(2.0, 0.5),
                ..RectNode::new(rect, bands(angle))
            };
            assert_drawn(&gpu, &format!("{angle} in {rect:?}"), node, 1.0);
        }
    }
    let from = Color::new(1.0, 0.2, 0.0, 0.1);
    let to = Color::new(0.0, 0.3, 1.0, 0.9);
    for scale in [0.8, 1.0, 1.5] {
        let angle = 120.0;
        let node = RectNode::new(CARD, Gradient { from, to, angle });
        assert_drawn(&gpu, &format!("see-through, at {scale}"), node, scale);
    }
    // Past its ends it has its end colours: here, in the pixels that are partly covered.
    let thin = Rect::new(50.75, 36.0, 1.5, 80.0);
    assert_drawn(&gpu, "thin", RectNode::new(thin, bands(90.0)), 1.0);
    // The wallpaper's is the same, over the whole frame.
    let frame = Rect::new(0.0, 0.0, SIZE.0 as f32, SIZE.1 as f32);
    for angle in [180.0, 45.0] {
        let mut scene = Scene::new(SIZE.0, SIZE.1);
        scene.set_wallpaper(Wallpaper::Gradient(bands(angle)));
        let wallpaper = render(&gpu, &scene, &[]);
        let node = drawn(&gpu, RectNode::new(frame, bands(angle)), 1.0);
        assert!(wallpaper == node, "at {angle}");
    }
}

/// One with no direction: halfway between its colours all over.
#[test]
fn a_gradient_at_no_angle_is_one_colour() {
    let Some(gpu) = gpu("a_gradient_at_no_angle_is_one_colour") else {
        return;
    };
    let halfway = Color::new(0.5, 0.25, 0.5, 1.0);
    let plain = drawn(&gpu, RectNode::new(CARD, halfway), 1.0);
    for angle in [f32::NAN, f32::INFINITY] {
        let got = drawn(&gpu, RectNode::new(CARD, bands(angle)), 1.0);
        let off = got.iter().zip(&plain).map(|(a, b)| a.abs_diff(*b)).max();
        assert!(off <= Some(1), "{angle}: {off:?}");
    }
}

#[test]
fn a_rectangle_with_two_square_corners_and_a_gradient() {
    let Some(gpu) = gpu("a_rectangle_with_two_square_corners_and_a_gradient") else {
        return;
    };
    let mut scene = Scene::new(SIZE.0, SIZE.1);
    scene.set_wallpaper(Wallpaper::Solid(BACK));
    let root = scene.root();
    // A panel that comes out of the frame's left edge.
    let panel = RectNode {
        radius: 16.0,
        corners: Corners::new(false, true, true, false),
        shadow: Some(shadow()),
        stroke: stroke(1.0, 1.0),
        ..RectNode::new(Rect::new(0.0, 20.0, 120.0, 110.0), bands(135.0))
    };
    scene.insert(root, panel).unwrap();
    // A see-through tab joined to what is below it.
    let tab = RectNode {
        radius: 12.0,
        corners: Corners::new(true, true, false, false),
        shadow: Some(shadow()),
        ..RectNode::new(
            Rect::new(150.0, 40.0, 80.0, 60.0),
            Gradient {
                from: Color::WHITE.fade(0.9),
                to: Color::WHITE.fade(0.2),
                angle: 180.0,
            },
        )
    };
    scene.insert(root, tab).unwrap();
    let below = RectNode::new(Rect::new(150.0, 100.0, 80.0, 20.0), Color::hex(0x202028));
    scene.insert(root, below).unwrap();

    let rgba = render(&gpu, &scene, &[]);
    let at = |x, y| pixel(&rgba, SIZE.0, x, y);
    let ink = [255, 204, 26, 255];
    assert!(near(at(0, 20), ink), "a square corner: {:?}", at(0, 20));
    assert!(near(at(0, 129), ink), "another: {:?}", at(0, 129));
    assert!(!near(at(119, 20), ink), "a round one: {:?}", at(119, 20));
    assert!(!near(at(119, 129), ink), "another: {:?}", at(119, 129));
    let (first, last) = (at(3, 23), at(110, 120));
    assert!(first[0] > 200 && last[2] > 200, "{first:?} to {last:?}");
    assert!(at(190, 45)[0] > at(190, 95)[0] + 60, "the tab fades");
    assert_snapshot(&gpu, "panel", SIZE, &rgba);
}

#[test]
fn a_rectangle_with_a_shadow_is_two_draws_at_most() {
    let Some(gpu) = gpu("a_rectangle_with_a_shadow_is_two_draws_at_most") else {
        return;
    };
    let full = RectNode {
        corners: Corners::BOTTOM,
        stroke: stroke(1.0, 0.5),
        ..card(bands(30.0))
    };
    let none = Shadow {
        color: Color::TRANSPARENT,
        ..shadow()
    };
    let gone = |from, to| Gradient {
        from,
        to,
        angle: 0.0,
    };
    // (the rectangle, its draws)
    for (node, draws) in [
        (full, 2),
        (card(Color::WHITE.fade(0.5)), 2),
        (card(Color::TRANSPARENT), 1),
        (card(gone(Color::TRANSPARENT, Color::BLACK)), 2),
        (card(gone(Color::BLACK, Color::TRANSPARENT)), 2),
        (card(gone(Color::TRANSPARENT, Color::TRANSPARENT)), 1),
        (
            RectNode {
                stroke: stroke(1.0, 0.5),
                ..card(Color::TRANSPARENT)
            },
            2,
        ),
        (
            RectNode {
                stroke: stroke(1.0, 0.0),
                ..card(Color::TRANSPARENT)
            },
            1,
        ),
        (
            RectNode {
                shadow: None,
                ..full
            },
            1,
        ),
        (
            RectNode {
                shadow: Some(none),
                ..full
            },
            1,
        ),
        (
            RectNode {
                shadow: None,
                ..card(Color::TRANSPARENT)
            },
            0,
        ),
    ] {
        let mut scene = Scene::new(SIZE.0, SIZE.1);
        scene.insert(scene.root(), node).unwrap();
        let target = Target::new(&gpu.device, SIZE, FORMAT);
        let stats = compositor(&gpu).render(&scene, &target.view, target.size);
        assert_eq!((stats.draw_calls, stats.passes), (draws, 1), "{node:?}");
        assert_eq!(stats.nodes_drawn, usize::from(draws > 0), "{node:?}");
    }
}
