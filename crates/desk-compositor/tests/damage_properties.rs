//! Damage as a property (#928, proptest), on a real adapter: whatever run of changes a scene takes,
//! a pixel drawn otherwise at one revision than at another lies in the rectangle the scene says
//! changed between the two. Each scene of a run is drawn whole, and every two are compared. The
//! seed is fixed (`PROPTEST_RNG_SEED` picks another; `PROPTEST_CASES` runs more), and failures are
//! not written back into the tree.

mod support;

use std::cell::RefCell;

use desk_compositor::glam::{Mat4, Quat, Vec2, Vec3};
use desk_compositor::headless::{Target, upload_rgba};
use desk_compositor::*;
use proptest::prelude::*;
use proptest::test_runner::{RngSeed, TestRunner};
use support::{FORMAT, checker, compositor, gpu};

const SEED: u64 = 0x0928_c0de_5eed;
const SIZE: (u32, u32) = (128, 96);
const TEXTURE: TextureId = TextureId(1);
/// How far a channel may be off in a pixel nothing changed. The GPU rounds a group that fades, and
/// now and then an edge, to another step when something else is drawn elsewhere (ADR 0420).
const ROUNDED: u8 = 2;

fn config() -> ProptestConfig {
    let default = ProptestConfig::default();
    let rng_seed = if std::env::var_os("PROPTEST_RNG_SEED").is_some() {
        default.rng_seed
    } else {
        RngSeed::Fixed(SEED)
    };
    let cases = if std::env::var_os("PROPTEST_CASES").is_some() {
        default.cases
    } else {
        48
    };
    ProptestConfig {
        cases,
        failure_persistence: None,
        rng_seed,
        ..default
    }
}

/// One change of a scene. A node is named by its place among those there when the change is made.
#[derive(Clone, Debug)]
enum Change {
    Insert(usize, Node),
    Set(usize, Node),
    Remove(usize),
    Reorder(usize, usize),
    Wallpaper(Wallpaper),
    Project(Projection),
    /// More changes than the log remembers.
    Many,
}

impl Change {
    /// Make it, where the scene has what it names.
    fn make(&self, scene: &mut Scene) {
        let (mut nodes, mut at) = (vec![scene.root()], 0);
        while let Some(node) = nodes.get(at) {
            nodes.extend(scene.children(*node));
            at += 1;
        }
        let groups: Vec<NodeId> = (nodes.iter().copied())
            .filter(|id| scene.node(*id).is_some_and(Node::is_group))
            .collect();
        let node = |n: usize| nodes[n % nodes.len()];
        let group = |n: usize| groups[n % groups.len()];
        // The scene refuses some: a group with children made a leaf, the root taken out.
        match self {
            Change::Insert(n, new) => _ = scene.insert(group(*n), new.clone()),
            Change::Set(n, new) => _ = scene.set(node(*n), new.clone()),
            Change::Remove(n) => _ = scene.remove(node(*n)),
            Change::Reorder(n, to) => _ = scene.reorder(node(*n), *to),
            Change::Wallpaper(wallpaper) => scene.set_wallpaper(*wallpaper),
            Change::Project(projection) => scene.set_projection(*projection),
            Change::Many => {
                let dot = RectNode::new(Rect::new(4.0, 4.0, 4.0, 4.0), Color::WHITE);
                for _ in 0..200 {
                    let id = scene.insert(scene.root(), dot);
                    _ = id.and_then(|id| scene.remove(id));
                }
            }
        }
    }
}

fn color() -> impl Strategy<Value = Color> {
    (any::<[u8; 3]>(), prop_oneof![Just(255u8), any::<u8>()])
        .prop_map(|([r, g, b], a)| Color::rgba8(r, g, b, a))
}

fn gradient() -> impl Strategy<Value = Gradient> {
    (color(), color(), 0f32..360.0).prop_map(|(from, to, angle)| Gradient { from, to, angle })
}

fn rect() -> impl Strategy<Value = Rect> {
    (-30f32..110.0, -30f32..80.0, 1f32..90.0, 1f32..70.0)
        .prop_map(|(x, y, w, h)| Rect::new(x, y, w, h))
}

fn shadow() -> impl Strategy<Value = Shadow> {
    (
        color(),
        (-12f32..12.0, -12f32..12.0),
        0f32..16.0,
        -2f32..6.0,
    )
        .prop_map(|(color, (x, y), blur, spread)| Shadow {
            offset: Vec2::new(x, y),
            blur,
            spread,
            color,
        })
}

// No backdrop: what is blurred behind a rectangle changes beyond the scene's own damage, and the
// compositor adds that to a frame's (ADR 0426).
fn shape() -> impl Strategy<Value = Node> {
    let fill = prop_oneof![
        color().prop_map(Fill::from),
        gradient().prop_map(Fill::from)
    ];
    let stroke = (0f32..6.0, color()).prop_map(|(width, color)| Stroke { width, color });
    let (stroke, shadow) = (prop::option::of(stroke), prop::option::of(shadow()));
    (rect(), fill, 0f32..30.0, stroke, shadow).prop_map(|(rect, fill, radius, stroke, shadow)| {
        Node::from(RectNode {
            radius,
            stroke,
            shadow,
            ..RectNode::new(rect, fill)
        })
    })
}

fn surface() -> impl Strategy<Value = Node> {
    (rect(), 0f32..1.0, 0f32..20.0, any::<bool>()).prop_map(|(rect, opacity, radius, texels)| {
        // A texel to a pixel, or stretched.
        let one_to_one = Rect::new(rect.x, rect.y, 32.0, 32.0);
        Node::from(SurfaceNode {
            opacity,
            radius,
            ..SurfaceNode::new(if texels { one_to_one } else { rect }, TEXTURE)
        })
    })
}

fn text() -> impl Strategy<Value = Node> {
    let words = prop::sample::select(vec!["a", "Hi", "endue", "Wide words"]);
    (rect(), words, 6f32..40.0, color()).prop_map(|(rect, words, size, color)| {
        let style = TextStyle {
            size,
            color,
            ..TextStyle::default()
        };
        Node::from(TextNode::new(rect, words, style))
    })
}

// Scaled alike both ways and never tilted: the soft edge of a node that is stretched or tilted
// reaches past the bounds the scene gives it, which ADR 0420 leaves as they are.
fn group() -> impl Strategy<Value = Node> {
    let place = (
        -20f32..40.0,
        -20f32..40.0,
        0.5f32..2.0,
        prop_oneof![Just(0f32), -3f32..3.0],
    );
    let opacity = prop_oneof![Just(1f32), 0f32..1.0];
    (place, opacity, prop::option::of(rect())).prop_map(|((x, y, scale, turn), opacity, clip)| {
        let transform = Mat4::from_scale_rotation_translation(
            Vec3::splat(scale),
            Quat::from_rotation_z(turn),
            Vec3::new(x, y, 0.0),
        );
        Node::from(GroupNode {
            transform,
            opacity,
            clip,
        })
    })
}

fn node() -> impl Strategy<Value = Node> {
    prop_oneof![3 => shape(), 2 => surface(), 2 => text(), 3 => group()]
}

fn change() -> impl Strategy<Value = Change> {
    let n = || 0usize..16;
    let wallpaper = prop_oneof![
        color().prop_map(Wallpaper::Solid),
        gradient().prop_map(Wallpaper::Gradient),
        Just(Wallpaper::Texture(TEXTURE)),
    ];
    let seen = prop_oneof![
        Just(Projection::Orthographic),
        Just(Projection::perspective())
    ];
    prop_oneof![
        12 => (n(), node()).prop_map(|(n, node)| Change::Insert(n, node)),
        10 => (n(), node()).prop_map(|(n, node)| Change::Set(n, node)),
        4 => n().prop_map(Change::Remove),
        4 => (n(), 0usize..4).prop_map(|(n, to)| Change::Reorder(n, to)),
        2 => wallpaper.prop_map(Change::Wallpaper),
        1 => seen.prop_map(Change::Project),
        1 => Just(Change::Many),
    ]
}

/// The pixels of the two frames that differ.
fn changed<'a>(a: &'a [u8], b: &'a [u8]) -> impl Iterator<Item = (u32, u32)> + 'a {
    let pixels = a.as_chunks::<4>().0.iter().zip(b.as_chunks::<4>().0);
    let differ =
        |(p, q): (&[u8; 4], &[u8; 4])| p.iter().zip(q).any(|(x, y)| x.abs_diff(*y) > ROUNDED);
    (0u32..)
        .zip(pixels)
        .filter(move |(_, p)| differ(*p))
        .map(|(i, _)| (i % SIZE.0, i / SIZE.0))
}

#[test]
fn pixels_that_changed_between_two_revisions_lie_inside_the_damage() {
    let Some(gpu) = gpu("damage_properties") else {
        return;
    };
    let texture = upload_rgba(
        &gpu.device,
        &gpu.queue,
        (32, 32),
        &checker((32, 32), 5, [255, 0, 0, 255], [0, 0, 255, 255]),
    );
    let mut compositor = compositor(&gpu);
    compositor.register_texture(TEXTURE, &texture);
    let compositor = RefCell::new(compositor);
    let target = Target::new(&gpu.device, SIZE, FORMAT);
    // More than one change between two frames, as a person's next frame has.
    let frames = prop::collection::vec(prop::collection::vec(change(), 1..4), 2..9);
    let mut runner = TestRunner::new(config());
    let held = runner.run(&frames, |frames| {
        let mut scene = Scene::new(SIZE.0, SIZE.1);
        let mut drawn: Vec<(u64, Vec<u8>)> = Vec::new();
        for changes in frames {
            for change in changes {
                change.make(&mut scene);
            }
            let mut compositor = compositor.borrow_mut();
            compositor.invalidate();
            compositor.render(&scene, &target.view, SIZE);
            let rgba = target.read_rgba(&gpu.device, &gpu.queue).expect("readback");
            for (revision, before) in &drawn {
                let damage = scene
                    .damage_since(*revision)
                    .unwrap_or(Rect::new(0.0, 0.0, 0.0, 0.0));
                for (x, y) in changed(before, &rgba) {
                    let middle = Vec2::new(x as f32 + 0.5, y as f32 + 0.5);
                    prop_assert!(
                        damage.contains(middle),
                        "{x}, {y} changed between revisions {revision} and {}, outside {damage:?}",
                        scene.revision()
                    );
                }
            }
            drawn.push((scene.revision(), rgba));
        }
        Ok(())
    });
    if let Err(failed) = held {
        panic!("{failed}\n{runner}");
    }
}
