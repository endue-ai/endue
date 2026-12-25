//! Of a smaller copy, a frame draws the levels it reads and no others (#906, ADR 0424).

#[path = "shrunken_support/frames.rs"]
mod frames;
mod support;

use desk_compositor::glam::{Mat4, Vec2, Vec3};
use desk_compositor::headless::{Headless, Target, upload_rgba};
use desk_compositor::*;
use desk_surface::generated::SurfaceReleaseWhen;
use frames::{Attached, noise, paint};
use support::{FORMAT, compositor, gpu};

const PAGE: TextureId = TextureId(1);
/// Such that the levels need padding.
const SIZE: (u32, u32) = (203, 117);
const ALL: [u32; 4] = [0, 0, SIZE.0, SIZE.1];

/// The whole texture, as it is drawn at `scale`.
fn surface(scale: f32) -> SurfaceNode {
    let size = Vec2::new(SIZE.0 as f32, SIZE.1 as f32) * scale;
    SurfaceNode::new(Rect::new(0.0, 0.0, size.x, size.y), PAGE)
}

/// A scene that shows it at `scale`, in a group of its own.
fn scene(scale: f32) -> Scene {
    let mut scene = Scene::new(128, 80);
    scene.set_wallpaper(Wallpaper::Solid(Color::rgba8(250, 250, 252, 255)));
    let group = GroupNode {
        transform: Mat4::from_translation(Vec3::new(3.3, 2.6, 0.0)),
        ..GroupNode::default()
    };
    let group = scene.insert(scene.root(), group).unwrap();
    scene.insert(group, surface(scale)).unwrap();
    scene
}

/// The frame of `scene`, drawn whatever changed, and how many passes it took besides its own.
fn frame(gpu: &Headless, compositor: &mut Compositor, scene: &Scene) -> (Vec<u8>, usize) {
    let target = Target::new(&gpu.device, scene.viewport(), FORMAT);
    compositor.invalidate();
    let stats = compositor.render(scene, &target.view, target.size);
    let levels = stats.passes - 1;
    // A level is one draw, and so is each surface.
    assert_eq!(stats.draw_calls, levels + stats.nodes_drawn);
    let pixels = target.read_rgba(&gpu.device, &gpu.queue).expect("readback");
    (pixels, levels)
}

#[test]
fn a_frame_draws_only_the_levels_it_reads() {
    let Some(gpu) = gpu("levels read") else {
        return;
    };
    let mut compositor = compositor(&gpu);
    let texture = upload_rgba(&gpu.device, &gpu.queue, SIZE, &noise(SIZE, 1));
    compositor.register_texture(PAGE, &texture);
    for (scale, levels) in [
        (0.51, 1),
        (0.4, 2),
        (0.26, 2),
        (0.2, 3),
        (0.1, 4),
        (0.05, 4),
    ] {
        let scene = scene(scale);
        compositor.update_texture(PAGE, &texture);
        let drawn = [0, 1].map(|_| frame(&gpu, &mut compositor, &scene).1);
        assert_eq!(drawn, [levels, 0], "at {scale}, and again");
        compositor.forget(&scene);
    }

    // A scene's frame draws what it reads, where no other scene's has.
    let (mut shallow, deep) = (scene(0.51), scene(0.1));
    let mut levels = |scene: &Scene, changed: bool| {
        if changed {
            compositor.update_texture(PAGE, &texture);
        }
        frame(&gpu, &mut compositor, scene).1
    };
    assert_eq!((levels(&shallow, true), levels(&deep, false)), (1, 3));
    assert_eq!((levels(&shallow, true), levels(&deep, false)), (1, 3));
    assert_eq!((levels(&deep, true), levels(&shallow, false)), (4, 0));

    // Of two surfaces in one scene the smaller says how many, whichever is first, while it is there.
    let group = shallow.children(shallow.root())[0];
    let own = shallow.children(group)[0];
    shallow.remove(own).unwrap();
    for scales in [[0.1, 0.51], [0.51, 0.1]] {
        let nodes = scales.map(|scale| shallow.insert(group, surface(scale)).unwrap());
        assert_eq!(levels(&shallow, true), 4, "{scales:?}");
        let smaller = usize::from(scales[1] < scales[0]);
        shallow.remove(nodes[smaller]).unwrap();
        assert_eq!(levels(&shallow, true), 1, "{scales:?}, the smaller gone");
        shallow.remove(nodes[1 - smaller]).unwrap();
    }
}

/// A level that only a later frame reads has every change since it was drawn: it is what a new
/// copy's is, to the byte.
#[test]
fn a_level_read_later_is_as_a_new_one() {
    let Some(gpu) = gpu("read later") else { return };
    let (mut shown, mut anew) = (compositor(&gpu), compositor(&gpu));
    let mut frames = Frames::new();
    // They read one level, two, three and four.
    let scenes = [0.51, 0.4, 0.2, 0.1].map(scene);
    let mut pixels = vec![0; (SIZE.0 * SIZE.1 * 4) as usize];
    // What a frame of the texture changes, and then the scenes that are drawn.
    let steps: [([u32; 4], &[usize]); 11] = [
        (ALL, &[0]),
        ([17, 9, 1, 1], &[0]),
        ([150, 90, 3, 2], &[1]),
        ([60, 70, 8, 5], &[3]),
        ([SIZE.0 - 1, 0, 1, SIZE.1], &[0]),
        ([0, SIZE.1 - 1, SIZE.0, 1], &[2]),
        ([4, 40, 21, 6], &[]),
        ([120, 3, 9, 9], &[0, 1, 2, 3]),
        ([33, 41, 40, 11], &[3, 0]),
        ([90, 20, 2, 60], &[1, 0, 3, 2]),
        (ALL, &[1, 3]),
    ];
    for (n, (area, drawn)) in (1..).zip(steps) {
        let new = noise(SIZE, n);
        paint(&mut pixels, &new, SIZE, area);
        let mut surface = Attached {
            gpu: &gpu,
            compositor: &mut shown,
            frames: &mut frames,
            id: PAGE,
        };
        surface.attach(n.into(), SIZE, &new, area, SurfaceReleaseWhen::AfterCopy);
        let texture = upload_rgba(&gpu.device, &gpu.queue, SIZE, &pixels);
        for &scene in drawn {
            anew.remove_texture(PAGE);
            anew.register_texture(PAGE, &texture);
            let got = frame(&gpu, &mut shown, &scenes[scene]).0;
            let want = frame(&gpu, &mut anew, &scenes[scene]).0;
            assert!(got == want, "step {n}, scene {scene}");
        }
    }
}
