//! A rectangle that blurs what is behind it (#908, ADR 0425), held to a Gaussian on the CPU: inside
//! its rounded box, the frame drawn so far blurred by it, and outside, the frame as it was.

mod backdrop_support;
mod layers_support;
mod support;

use backdrop_support::{Card, assert_blurred, checks, glass, over_checks, picture};
use desk_compositor::glam::{Mat4, Vec3};
use desk_compositor::headless::{Headless, Target, upload_rgba};
use desk_compositor::*;
use layers_support::{draw, faded, green, moved, red, shadow, things, with_page};
use support::{FORMAT, SIZE, assert_snapshot, checker, gpu};

const WHOLE: Rect = Rect {
    x: 0.0,
    y: 0.0,
    width: SIZE.0 as f32,
    height: SIZE.1 as f32,
};

fn card(x: f32, y: f32, width: f32, height: f32, radius: f32) -> Card {
    let rect = Rect::new(x, y, width, height);
    Card { rect, radius }
}

/// Over a checkerboard of `cell` pixels, assert that `put`, which adds one backdrop to the scene,
/// shows as a blur of `sigma` pixels in `card` and `clip`.
fn assert_over_checks(
    gpu: &Headless,
    name: &str,
    cell: u32,
    put: &dyn Fn(&mut Scene),
    shown: (Card, f64, Rect),
) {
    let mut scene = checks();
    let (_, sharp) = draw(gpu, &mut over_checks(gpu, cell), &scene);
    put(&mut scene);
    let (stats, got) = draw(gpu, &mut over_checks(gpu, cell), &scene);
    assert_eq!(stats.backdrops, 1, "{name}: {stats:?}");
    assert_blurred(name, SIZE, (&sharp, &got), shown);
}

#[test]
fn a_backdrop_is_blurred_inside_its_rounded_box_and_sharp_outside_it() {
    let Some(gpu) = gpu("a rounded box") else {
        return;
    };
    let on = |scene: &mut Scene, card: Card, backdrop: f32| {
        let node = glass(card.rect, card.radius, backdrop);
        scene.insert(scene.root(), node).unwrap();
    };
    for sigma in [0.6, 1.0, 1.7, 2.5, 4.0, 6.5, 10.0, 16.0, 25.0, 40.0] {
        let sigma: f32 = sigma;
        for (cell, at) in [
            (5, card(60.0, 36.0, 130.0, 90.0, 22.0)),
            (16, card(41.0, 27.0, 163.0, 101.0, 9.0)),
        ] {
            // A large blur of small cells is one colour: its cells are larger.
            let cell = cell.max((sigma * 1.5) as u32);
            let name = format!("by {sigma} pixels, cells of {cell}");
            let shown = (at, f64::from(sigma), WHOLE);
            assert_over_checks(&gpu, &name, cell, &|s| on(s, at, sigma), shown);
        }
    }

    // Past the frame's edges its edge pixels are repeated, wherever the box is.
    for (name, at) in [
        ("the whole frame", card(0.0, 0.0, 256.0, 160.0, 0.0)),
        (
            "a corner, off whole pixels",
            card(-30.6, -20.3, 120.0, 90.0, 18.0),
        ),
        (
            "past the last corner",
            card(170.4, 100.7, 200.0, 200.0, 30.0),
        ),
        ("two pixels high", card(20.0, 70.0, 200.0, 2.0, 0.0)),
    ] {
        let shown = (at, 9.0, WHOLE);
        assert_over_checks(&gpu, name, 23, &|s| on(s, at, 9.0), shown);
    }

    // Its radius is in its own units, as its corners are.
    let twice = GroupNode {
        transform: moved(40.5, 20.25) * Mat4::from_scale(Vec3::new(2.0, 2.0, 1.0)),
        ..GroupNode::default()
    };
    let at = card(40.5 + 20.0, 20.25 + 16.0, 120.0, 80.0, 20.0);
    let put = |scene: &mut Scene| {
        let group = scene.insert(scene.root(), twice).unwrap();
        let node = glass(Rect::new(10.0, 8.0, 60.0, 40.0), 10.0, 4.0);
        scene.insert(group, node).unwrap();
    };
    assert_over_checks(&gpu, "twice as large", 17, &put, (at, 8.0, WHOLE));

    // What is clipped away shows as it was, and counts to the blur beside it.
    let clip = Rect::new(80.0, 50.0, 70.0, 40.0);
    let at = card(60.0, 36.0, 130.0, 90.0, 12.0);
    let put = |scene: &mut Scene| {
        let clipped = GroupNode {
            clip: Some(clip),
            ..GroupNode::default()
        };
        let group = scene.insert(scene.root(), clipped).unwrap();
        scene.insert(group, glass(at.rect, 12.0, 7.0)).unwrap();
    };
    assert_over_checks(&gpu, "clipped", 17, &put, (at, 7.0, clip));
}

#[test]
fn a_backdrop_is_under_its_rectangles_own_shadow_and_fill_and_over_the_backdrop_before() {
    let Some(gpu) = gpu("its order") else { return };
    let mut scene = checks();
    let (first, second) = (
        card(30.0, 20.0, 130.0, 90.0, 16.0),
        card(90.0, 50.0, 140.0, 90.0, 16.0),
    );
    let root = scene.root();
    scene.insert(root, glass(first.rect, 16.0, 5.0)).unwrap();
    let (_, sharp) = draw(&gpu, &mut over_checks(&gpu, 16), &scene);
    scene.insert(root, glass(second.rect, 16.0, 8.0)).unwrap();
    let (stats, got) = draw(&gpu, &mut over_checks(&gpu, 16), &scene);
    assert_eq!(stats.backdrops, 2, "{stats:?}");
    let shown = (second, 8.0, WHOLE);
    assert_blurred("over another", SIZE, (&sharp, &got), shown);

    // With a shadow, a stroke and a fill of its own, as that frame with a rectangle that has them.
    let dressed = RectNode {
        stroke: Some(Stroke {
            width: 1.0,
            color: Color::WHITE.fade(0.8),
        }),
        shadow: Some(shadow()),
        fill: Color::WHITE.fade(0.35),
        ..glass(Rect::new(48.0, 30.0, 160.0, 100.0), 20.0, 6.0)
    };
    let mut scene = checks();
    let card = scene.insert(scene.root(), dressed).unwrap();
    let (stats, one) = draw(&gpu, &mut over_checks(&gpu, 16), &scene);
    assert_eq!(stats.backdrops, 1, "{stats:?}");
    let bare = RectNode {
        stroke: None,
        shadow: None,
        fill: Color::TRANSPARENT,
        ..dressed
    };
    scene.set(card, bare).unwrap();
    let over = RectNode {
        backdrop: 0.0,
        ..dressed
    };
    scene.insert(scene.root(), over).unwrap();
    let (_, two) = draw(&gpu, &mut over_checks(&gpu, 16), &scene);
    assert!(one == two, "its own shadow, stroke and fill are over it");
    assert_snapshot(&gpu, "backdrop", SIZE, &one);
}

#[test]
fn a_scene_without_a_backdrop_draws_as_it_did() {
    let Some(gpu) = gpu("without a backdrop") else {
        return;
    };
    let scene = |backdrop: Option<f32>, fill: Color| {
        let mut scene = checks();
        let node = RectNode {
            shadow: Some(shadow()),
            ..RectNode::new(Rect::new(40.0, 30.0, 120.0, 80.0), fill)
        };
        let node = match backdrop {
            Some(backdrop) => RectNode { backdrop, ..node },
            None => node,
        };
        scene.insert(scene.root(), node).unwrap();
        let line = RectNode::new(Rect::new(20.0, 60.0, 200.0, 5.0), green());
        scene.insert(scene.root(), line).unwrap();
        scene
    };
    let see_through = red().fade(0.5);
    let mut none = over_checks(&gpu, 16);
    let (stats, want) = draw(&gpu, &mut none, &scene(None, see_through));
    let took = |s: &FrameStats| (s.passes, s.draw_calls, s.backdrops);
    assert_eq!(took(&stats), (1, 4, 0), "{stats:?}");
    // A blur too small to see, one that is none, and what is no blur at all.
    for backdrop in [0.0, 0.2, -8.0, f32::NAN, f32::NEG_INFINITY] {
        let mut compositor = over_checks(&gpu, 16);
        let drawn = draw(&gpu, &mut compositor, &scene(Some(backdrop), see_through));
        assert_eq!(took(&drawn.0), (1, 4, 0), "{backdrop}");
        assert!(drawn.1 == want, "{backdrop}: another picture");
        let targets = compositor.layer_targets();
        assert_eq!((targets.held, targets.made), (0, 0), "{backdrop}");
    }
    // Nor does one that is not in the frame, or behind a fill that hides it all.
    for (name, at, fill) in [
        ("outside", Rect::new(300.0, 30.0, 120.0, 80.0), see_through),
        ("hidden", Rect::new(40.0, 30.0, 120.0, 80.0), red()),
    ] {
        let mut scene = checks();
        let node = RectNode {
            backdrop: 8.0,
            ..RectNode::new(at, fill)
        };
        scene.insert(scene.root(), node).unwrap();
        let (stats, _) = draw(&gpu, &mut over_checks(&gpu, 16), &scene);
        assert_eq!((stats.passes, stats.backdrops), (1, 0), "{name}");
    }
    // Targets are let go with the last frame that has a backdrop.
    let mut compositor = over_checks(&gpu, 16);
    let mut blurred = scene(Some(8.0), see_through);
    let (stats, _) = draw(&gpu, &mut compositor, &blurred);
    assert!(stats.backdrops == 1 && compositor.layer_targets().held > 0);
    let root = blurred.root();
    let first = blurred.children(root)[1];
    blurred.remove(first).unwrap();
    let (stats, _) = draw(&gpu, &mut compositor, &blurred);
    assert_eq!((stats.passes, stats.backdrops), (1, 0), "{stats:?}");
    assert_eq!(compositor.layer_targets().held, 0);
}

#[test]
fn a_backdrop_is_of_the_frame_it_is_drawn_in() {
    let Some(gpu) = gpu("each frame's own") else {
        return;
    };
    let mut compositor = over_checks(&gpu, 16);
    let mut scene = checks();
    let window = scene
        .insert(scene.root(), RectNode::new(Rect::default(), red()))
        .unwrap();
    let box_ = Rect::new(90.0, 30.0, 110.0, 100.0);
    scene.insert(scene.root(), glass(box_, 14.0, 10.0)).unwrap();
    let target = Target::new(&gpu.device, SIZE, FORMAT);
    let inside = |rgba: &[u8]| -> Vec<u8> {
        let (from, to) = (box_.x as usize * 4, (box_.x + box_.width) as usize * 4);
        let rows = rgba.chunks(SIZE.0 as usize * 4);
        let rows = rows.skip(box_.y as usize).take(box_.height as usize);
        rows.flat_map(|row| row[from..to].to_vec()).collect()
    };
    let mut before = Vec::new();
    let mut made = None;
    for n in 0..40 {
        // From left of where the blur reaches, under the box, and past it.
        let at = Rect::new(-50.0 + n as f32 * 7.75, 50.0, 60.0, 55.0);
        scene.set(window, RectNode::new(at, red())).unwrap();
        let stats = compositor.render(&scene, &target.view, target.size);
        assert_eq!((stats.drawn, stats.backdrops), (true, 1), "frame {n}");
        let got = target.read_rgba(&gpu.device, &gpu.queue).unwrap();
        let (_, new) = draw(&gpu, &mut over_checks(&gpu, 16), &scene);
        assert!(got == new, "frame {n}: not as a new compositor draws it");
        // No new texture from one frame to the next.
        let targets = compositor.layer_targets().made;
        assert_eq!(*made.get_or_insert(targets), targets, "frame {n}");
        // Beside the box, what changed is seen in it. Far from it, it is not.
        let reached = at.intersect(&box_.inflate(25.0)).is_some();
        let changed = stats.damage.unwrap().intersect(&box_) == Some(box_);
        if n > 0 && reached {
            assert!(changed, "frame {n}: {:?}", stats.damage);
            assert!(before != inside(&got), "frame {n}: the one before");
        }
        before = inside(&got);
    }
    // Far from it, only the window changed.
    let mut scene = checks();
    let far = scene
        .insert(scene.root(), RectNode::new(Rect::default(), red()))
        .unwrap();
    let small = Rect::new(200.0, 100.0, 30.0, 30.0);
    scene.insert(scene.root(), glass(small, 0.0, 3.0)).unwrap();
    compositor.render(&scene, &target.view, target.size);
    let at = Rect::new(10.0, 10.0, 40.0, 40.0);
    scene.set(far, RectNode::new(at, red())).unwrap();
    let stats = compositor.render(&scene, &target.view, target.size);
    let damage = stats.damage.unwrap();
    assert!(damage.intersect(&small).is_none(), "{damage:?}");
}

/// Assert that a fading group in which something is blurred is drawn as it is alone over nothing,
/// where no layer takes part in it, and then at its opacity over the checkerboard.
fn assert_alone(
    gpu: &Headless,
    name: &str,
    opacity: f32,
    (layers, backdrops): (usize, usize),
    case: &dyn Fn(&mut Scene, GroupNode),
) {
    let mut compositor = with_page(gpu);
    let checks = checker(SIZE, 16, [250, 210, 40, 255], [20, 40, 160, 255]);
    let checks = upload_rgba(&gpu.device, &gpu.queue, SIZE, &checks);
    compositor.register_texture(TextureId(9), &checks);
    let mut scene = Scene::new(SIZE.0, SIZE.1);
    scene.set_wallpaper(Wallpaper::Solid(Color::TRANSPARENT));
    case(&mut scene, faded(1.0));
    let (stats, alone) = draw(gpu, &mut with_page(gpu), &scene);
    assert_eq!(
        (stats.layers, stats.backdrops),
        (layers - 1, backdrops),
        "{name}"
    );
    let frame = |compositor: &mut Compositor, opacity: f32| {
        let mut scene = Scene::new(SIZE.0, SIZE.1);
        let whole = SurfaceNode::new(WHOLE, TextureId(9));
        scene.insert(scene.root(), whole).unwrap();
        case(&mut scene, faded(opacity));
        draw(gpu, compositor, &scene)
    };
    let (_, behind) = frame(&mut compositor, 0.0);
    let (stats, got) = frame(&mut compositor, opacity);
    assert_eq!(
        (stats.layers, stats.backdrops),
        (layers, backdrops),
        "{name}"
    );
    let (alone, behind, got) = (picture(&alone), picture(&behind), picture(&got));
    let o = f64::from(opacity);
    let mut worst = (0.0, 0);
    for (i, ((alone, behind), got)) in alone.iter().zip(&behind).zip(&got).enumerate() {
        let through = 1.0 - alone[3] / 255.0 * o;
        for ((alone, behind), got) in alone.iter().zip(behind).zip(got) {
            let off = (got - (alone * o + behind * through)).abs();
            worst = if off > worst.0 { (off, i) } else { worst };
        }
    }
    let at = (worst.1 as u32 % SIZE.0, worst.1 as u32 / SIZE.0);
    eprintln!("{name}: at most {:.2} off, at {at:?}", worst.0);
    assert!(worst.0 <= 3.0, "{name}: {:.2} off at {at:?}", worst.0);
}

#[test]
fn a_backdrop_in_a_layer_blurs_only_what_the_layer_drew() {
    let Some(gpu) = gpu("in a layer") else { return };
    let over = glass(Rect::new(-30.0, -10.0, 75.0, 60.0), 12.0, 5.0);
    let fill = RectNode {
        fill: Color::WHITE.fade(0.3),
        ..over
    };
    let put = |scene: &mut Scene, parent: NodeId, group: GroupNode| {
        let group = scene.insert(parent, group).unwrap();
        things(scene, group);
        scene.insert(group, over).unwrap();
        group
    };
    assert_alone(&gpu, "on whole pixels", 0.6, (1, 1), &|s, group| {
        let transform = moved(120.0, 80.0);
        put(s, s.root(), GroupNode { transform, ..group });
    });
    assert_alone(&gpu, "past the frame's corner", 0.5, (1, 1), &|s, group| {
        let transform = moved(11.3, 140.7);
        put(s, s.root(), GroupNode { transform, ..group });
    });
    assert_alone(&gpu, "its clip", 0.5, (1, 1), &|s, group| {
        let group = GroupNode {
            transform: moved(128.0, 80.0) * Mat4::from_rotation_z(0.3),
            clip: Some(Rect::new(-31.4, -27.2, 55.5, 49.3)),
            ..group
        };
        put(s, s.root(), group);
    });
    assert_alone(
        &gpu,
        "two, one in a layer inside it",
        0.7,
        (2, 2),
        &|s, group| {
            let transform = moved(90.0, 70.0);
            let outer = put(s, s.root(), GroupNode { transform, ..group });
            let transform = moved(51.0, 13.0);
            let inner = GroupNode {
                transform,
                ..faded(0.6)
            };
            put(s, outer, inner);
        },
    );

    // With nothing before it in the layer, there is nothing to blur, and one item is no layer.
    let frame = |node: RectNode| {
        let mut scene = checks();
        let group = scene.insert(scene.root(), faded(0.5)).unwrap();
        let at = node.rect.translate(glam::Vec2::new(100.0, 60.0));
        let node = RectNode { rect: at, ..node };
        scene.insert(group, node).unwrap();
        draw(&gpu, &mut over_checks(&gpu, 16), &scene)
    };
    let bare = RectNode {
        backdrop: 0.0,
        ..fill
    };
    let ((stats, got), (_, want)) = (frame(fill), frame(bare));
    assert_eq!((stats.layers, stats.backdrops, stats.passes), (0, 0, 1));
    assert!(got == want, "not as one without a backdrop");
}
