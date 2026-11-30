//! A fading group is drawn off screen and then as one (#907, ADR 0424). What it has to look like
//! needs no reference of its own: a frame with the group at opacity `o` is the frame without it
//! mixed with the frame that has it at 1, by `o`, at every pixel, whatever is clipped, tilted, in
//! the group or over it.

mod layers_support;
mod support;

use desk_compositor::glam::{Mat4, Vec2, Vec3};
use desk_compositor::headless::{Target, upload_rgba};
use desk_compositor::stage::{pose_transform, stage_projection, stage_transform};
use desk_compositor::*;
use layers_support::{
    PAGE, assert_mixed, back, draw, faded, green, moved, red, shadow, shapes, things, with_page,
};
use support::{FORMAT, SIZE, assert_snapshot, checker, gpu, look, pixel};

#[test]
fn what_overlaps_in_a_fading_group_is_one_colour() {
    let Some(gpu) = gpu("one colour") else { return };
    let mut compositor = with_page(&gpu);
    let mut scene = Scene::new(SIZE.0, SIZE.1);
    scene.set_wallpaper(Wallpaper::Solid(back()));
    let group = scene.insert(scene.root(), faded(0.5)).unwrap();
    let boxes = [
        Rect::new(20.0, 20.0, 100.0, 80.0),
        Rect::new(80.0, 60.0, 120.0, 70.0),
    ];
    for at in boxes {
        scene.insert(group, RectNode::new(at, red())).unwrap();
    }
    let (_, rgba) = draw(&gpu, &mut compositor, &scene);
    let one = pixel(&rgba, SIZE.0, 30, 30);
    for (got, (a, b)) in one.iter().zip([(30, 220), (60, 40), (110, 30), (255, 255)]) {
        let want = (f32::from(a as u8) + f32::from(b as u8)) / 2.0;
        assert!((f32::from(*got) - want).abs() <= 1.0, "{one:?}");
    }
    for (x, y) in (0..SIZE.0).flat_map(|x| (0..SIZE.1).map(move |y| (x, y))) {
        let at = Vec2::new(x as f32 + 0.5, y as f32 + 0.5);
        let inside = boxes.iter().any(|b| b.contains(at));
        let want = if inside { one } else { [30, 60, 110, 255] };
        assert_eq!(pixel(&rgba, SIZE.0, x, y), want, "at {x}, {y}");
    }

    // In another colour, the one on top is alone: what is under it does not show.
    let mut scene = Scene::new(SIZE.0, SIZE.1);
    scene.set_wallpaper(Wallpaper::Solid(back()));
    let group = scene.insert(scene.root(), faded(0.5)).unwrap();
    for (at, fill) in boxes.into_iter().zip([green(), red()]) {
        scene.insert(group, RectNode::new(at, fill)).unwrap();
    }
    let (_, rgba) = draw(&gpu, &mut compositor, &scene);
    assert_eq!(pixel(&rgba, SIZE.0, 100, 80), one, "where they overlap");
    assert_eq!(pixel(&rgba, SIZE.0, 180, 120), one, "where they do not");
}

#[test]
fn only_a_fading_group_of_more_than_one_item_makes_a_layer() {
    let Some(gpu) = gpu("what makes a layer") else {
        return;
    };
    let mut compositor = with_page(&gpu);
    let at = |n: f32| RectNode::new(Rect::new(20.0 + n, 20.0, 30.0, 30.0), red());
    let lit = RectNode {
        shadow: Some(shadow()),
        ..at(0.0)
    };
    let outlined = RectNode {
        stroke: Some(Stroke {
            width: 2.0,
            color: green(),
        }),
        ..at(0.0)
    };
    type Fill<'a> = &'a dyn Fn(&mut Scene, NodeId);
    let put = |scene: &mut Scene, group, node: RectNode| {
        scene.insert(group, node).unwrap();
    };
    let one: Fill = &|s, g| put(s, g, at(0.0));
    let two: Fill = &|s, g| [0.0, 9.0].into_iter().for_each(|n| put(s, g, at(n)));
    let inner = |opacity: f32, fill: Fill, scene: &mut Scene, group: NodeId| {
        let inner = scene.insert(group, faded(opacity)).unwrap();
        fill(scene, inner);
    };
    let cases: [(&str, f32, Fill, usize, usize); 13] = [
        ("two, at 1", 1.0, two, 0, 2),
        ("two, as good as 1", 0.9999, two, 0, 2),
        ("two, at 0", 0.0, two, 0, 0),
        ("one", 0.5, one, 0, 1),
        (
            "one with an outline",
            0.5,
            &|s, g| put(s, g, outlined),
            0,
            1,
        ),
        // A shadow is drawn by itself.
        ("one with a shadow", 0.5, &|s, g| put(s, g, lit), 1, 3),
        ("two", 0.5, two, 1, 3),
        ("two in a group", 0.5, &|s, g| inner(1.0, two, s, g), 1, 3),
        (
            "one, and one in a group",
            0.5,
            &|s, g| {
                one(s, g);
                inner(1.0, one, s, g);
            },
            1,
            3,
        ),
        (
            "one in a fading group",
            0.5,
            &|s, g| inner(0.5, one, s, g),
            0,
            1,
        ),
        // The inner one is drawn as one, which is all there is in the outer.
        (
            "two in a fading group",
            0.5,
            &|s, g| inner(0.5, two, s, g),
            1,
            3,
        ),
        (
            "two in a fading group, and one",
            0.5,
            &|s, g| {
                inner(0.5, two, s, g);
                one(s, g);
            },
            2,
            5,
        ),
        (
            "two outside the frame",
            0.5,
            &|s, g| [900.0, 950.0].into_iter().for_each(|n| put(s, g, at(n))),
            0,
            2,
        ),
    ];
    for (name, opacity, fill, layers, draws) in cases {
        let mut scene = Scene::new(SIZE.0, SIZE.1);
        let group = scene.insert(scene.root(), faded(opacity)).unwrap();
        fill(&mut scene, group);
        let (stats, _) = draw(&gpu, &mut compositor, &scene);
        let got = (stats.layers, stats.passes, stats.draw_calls);
        assert_eq!(got, (layers, 1 + layers, draws), "{name}");
        compositor.forget(&scene);
        assert_eq!(compositor.layer_targets().held, 0, "{name}: kept none");
    }
}

#[test]
fn a_long_fade_makes_no_more_targets() {
    let Some(gpu) = gpu("long fade") else { return };
    let target = Target::new(&gpu.device, SIZE, FORMAT);
    // Where the things are at each frame, and how many targets that may take in all.
    type Place<'a> = (&'a str, &'a dyn Fn(f32) -> Mat4, u64);
    let places: [Place; 3] = [
        ("where it is", &|_| moved(128.0, 80.0), 1),
        (
            "moved by part of a pixel",
            &|n| moved(90.0 + n * 0.07, 60.0 + n * 0.03),
            2,
        ),
        (
            "grown and shrunk",
            &|n| {
                let scale = 0.65 + 0.6 * (n * std::f32::consts::TAU / 1000.0).sin();
                moved(128.0, 80.0) * Mat4::from_scale(Vec3::new(scale, scale, 1.0))
            },
            12,
        ),
    ];
    for (name, place, most) in places {
        let mut compositor = with_page(&gpu);
        let mut scene = Scene::new(SIZE.0, SIZE.1);
        let group = scene.insert(scene.root(), faded(0.5)).unwrap();
        // No title: at a scale that changes, its glyphs depend on the frames before, layer or not.
        shapes(&mut scene, group);
        // Another scene that is drawn in between, and has no layer, changes nothing.
        let mut other = Scene::new(SIZE.0, SIZE.1);
        for n in 0..1000 {
            let fading = GroupNode {
                transform: place(n as f32),
                opacity: 0.99 - n as f32 * 0.00098,
                clip: None,
            };
            scene.set(group, fading).unwrap();
            let before = compositor.layer_targets().made;
            let stats = compositor.render(&scene, &target.view, target.size);
            assert_eq!(stats.layers, 1, "{name}, frame {n}");
            // Nothing of the frames before is in a target, and one that is new is drawn into.
            if compositor.layer_targets().made > before || n % 333 == 332 {
                let got = target.read_rgba(&gpu.device, &gpu.queue).unwrap();
                let (_, new) = draw(&gpu, &mut with_page(&gpu), &scene);
                assert!(got == new, "{name}, frame {n}: not as a new one draws it");
            }
            other.set_wallpaper(Wallpaper::Solid(Color::WHITE.fade(n as f32 / 1000.0)));
            assert!(compositor.render(&other, &target.view, target.size).drawn);
            assert_eq!(compositor.layer_targets().held, 1, "{name}, frame {n}");
        }
        let made = compositor.layer_targets().made;
        assert!(made <= most, "{name}: {made} made, at most {most}");
        // The fade is over: it needs none.
        scene.set(group, faded(1.0)).unwrap();
        compositor.render(&scene, &target.view, target.size);
        assert_eq!(compositor.layer_targets().held, 0, "{name}: over");
    }
}

#[test]
fn a_layer_keeps_its_clips_its_perspective_and_the_layers_inside_it() {
    let Some(gpu) = gpu("clips, perspective, layers") else {
        return;
    };
    let middle = moved(128.0, 80.0);
    let put = |scene: &mut Scene, parent: NodeId, group: GroupNode| {
        let group = scene.insert(parent, group).unwrap();
        things(scene, group);
        group
    };
    assert_mixed(&gpu, "on whole pixels", 0.6, 1, &|scene, group| {
        let transform = moved(133.0, 77.0);
        put(scene, scene.root(), GroupNode { transform, ..group });
    });
    assert_mixed(&gpu, "off them, past the edge", 0.35, 1, &|s, group| {
        let transform = moved(21.3, 130.7);
        put(s, s.root(), GroupNode { transform, ..group });
    });
    assert_mixed(&gpu, "its clip", 0.5, 1, &|scene, group| {
        let group = GroupNode {
            transform: middle * Mat4::from_rotation_z(0.3),
            clip: Some(Rect::new(-31.4, -27.2, 55.5, 49.3)),
            ..group
        };
        put(scene, scene.root(), group);
    });
    assert_mixed(&gpu, "a clip above it", 0.5, 1, &|scene, group| {
        let clipped = GroupNode {
            transform: middle,
            clip: Some(Rect::new(-40.0, -35.0, 70.0, 60.0)),
            ..GroupNode::default()
        };
        let clipped = scene.insert(scene.root(), clipped).unwrap();
        let transform = Mat4::from_rotation_z(-0.4);
        put(scene, clipped, GroupNode { transform, ..group });
    });
    assert_mixed(&gpu, "a clip that hides one", 0.5, 1, &|scene, group| {
        let transform = moved(80.0, 60.0);
        let group = put(scene, scene.root(), GroupNode { transform, ..group });
        let hidden = GroupNode {
            clip: Some(Rect::new(110.0, 60.0, 40.0, 30.0)),
            ..GroupNode::default()
        };
        let hidden = scene.insert(group, hidden).unwrap();
        let away = RectNode::new(Rect::new(0.0, 0.0, 30.0, 30.0), green());
        scene.insert(hidden, away).unwrap();
    });
    assert_mixed(&gpu, "tilted, through a lens", 0.5, 1, &|scene, group| {
        scene.set_projection(Projection::perspective());
        let tilted = GroupNode {
            transform: middle * Mat4::from_rotation_y(0.7),
            ..GroupNode::default()
        };
        let tilted = scene.insert(scene.root(), tilted).unwrap();
        let transform = Mat4::from_rotation_x(0.4);
        put(scene, tilted, GroupNode { transform, ..group });
    });
    // Two in one, each at an offset of its own, and one of them in another; and something over it.
    assert_mixed(&gpu, "layers inside it", 0.7, 4, &|scene, group| {
        let outer = scene.insert(scene.root(), group).unwrap();
        for (x, y, opacity) in [(70.0, 60.0, 0.5), (171.0, 93.0, 0.8)] {
            let transform = moved(x, y);
            let inner = GroupNode {
                transform,
                ..faded(opacity)
            };
            let inner = put(scene, outer, inner);
            if x > 100.0 {
                let transform = moved(-33.0, 11.0);
                let last = GroupNode {
                    transform,
                    ..faded(0.4)
                };
                put(scene, inner, last);
            }
        }
        let over = RectNode::new(Rect::new(60.0, 70.0, 140.0, 21.5), green().fade(0.4));
        scene.insert(scene.root(), over).unwrap();
    });
}

/// Where a layer ends is not where its nodes do: a shadow and a soft edge are past them, and how far
/// on the screen depends on the scale of each side and on the tilt (ADR 0420).
#[test]
fn a_tilted_or_stretched_layer_is_not_cut_at_its_edges() {
    let Some(gpu) = gpu("not cut") else { return };
    let middle = moved(128.0, 80.0);
    let stretched = |x: f32, y: f32| middle * Mat4::from_scale(Vec3::new(x, y, 1.0));
    let turned = |x: f32, y: f32| middle * Mat4::from_rotation_y(y) * Mat4::from_rotation_x(x);
    let places = [
        ("wide and flat", stretched(1.9, 0.12)),
        ("narrow and tall", stretched(0.1, 1.4)),
        (
            "stretched, then turned",
            middle * Mat4::from_rotation_z(0.6) * Mat4::from_scale(Vec3::new(1.7, 0.2, 1.0)),
        ),
        ("turned away", turned(0.3, 1.3)),
        ("turned the other way", turned(-1.2, 0.4)),
        (
            "near the eye",
            moved(160.0, 100.0)
                * Mat4::from_translation(Vec3::new(0.0, 0.0, -110.0))
                * Mat4::from_rotation_y(0.9),
        ),
        (
            "partly behind it",
            moved(128.0, 80.0)
                * Mat4::from_translation(Vec3::new(40.0, 0.0, -205.0))
                * Mat4::from_rotation_y(1.2),
        ),
    ];
    for (name, transform) in places {
        for lens in [false, true] {
            assert_mixed(&gpu, name, 0.5, 1, &|scene, group| {
                if lens {
                    scene.set_projection(Projection::perspective());
                }
                let fading = GroupNode { transform, ..group };
                let fading = scene.insert(scene.root(), fading).unwrap();
                things(scene, fading);
            });
        }
    }
}

/// A titled window at half its opacity, as the spread's filter hides it: its frame, its page and
/// its title fade as one picture over what is behind it, and no shadow shows through.
#[test]
fn a_window_fading_in_one_of_the_spreads_poses() {
    const APP: (f32, f32) = (512.0, 320.0);
    const SCALE: f32 = 0.5;
    let Some(gpu) = gpu("a fading window") else {
        return;
    };
    let mut compositor = with_page(&gpu);
    let page = checker((96, 64), 16, [246, 246, 250, 255], [120, 150, 220, 255]);
    let page = upload_rgba(&gpu.device, &gpu.queue, (96, 64), &page);
    compositor.register_texture(PAGE, &page);
    let theme = ChromeTheme::from_tokens(&look(""));
    let mut chrome = Chrome::new(theme);
    let mut scene = Scene::new(SIZE.0, SIZE.1);
    scene.set_projection(stage_projection(APP.1));
    scene.set_wallpaper(Wallpaper::Gradient(Gradient {
        from: Color::hex(0x3465a4),
        to: Color::hex(0xd9a441),
        angle: 180.0,
    }));
    // Two bands behind it, which show through all of it alike.
    for x in [40.0, 150.0] {
        let band = RectNode::new(Rect::new(x, 0.0, 34.0, 160.0), Color::hex(0xf5f5f0));
        scene.insert(scene.root(), band).unwrap();
    }
    let stage = GroupNode {
        transform: stage_transform(SCALE, APP),
        ..GroupNode::default()
    };
    let stage = scene.insert(scene.root(), stage).unwrap();
    let window = Rect::new(90.0, 50.0, 330.0, 220.0);
    let pose = pose_transform(window, (4.0, -2.0, -60.0), (-32.0, 6.0), 1.0);
    let posed = GroupNode {
        transform: pose,
        ..faded(0.5)
    };
    let posed = scene.insert(stage, posed).unwrap();
    let made = chrome
        .window(&mut scene, posed, window, "Calendar", None, true)
        .unwrap();
    let page = SurfaceNode::new(made.content, PAGE);
    scene.insert(made.group, page).unwrap();
    let (stats, rgba) = draw(&gpu, &mut compositor, &scene);
    assert_eq!(stats.layers, 1, "{stats:?}");
    assert_snapshot(&gpu, "window_fading", SIZE, &rgba);
}
