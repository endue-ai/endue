//! A surface drawn at half its texture's size or less reads a smaller copy of it (#906, ADR 0423).

mod shrunken_support;
mod support;

use desk_compositor::glam::{Mat4, Vec2};
use desk_compositor::headless::{Headless, Target, upload_rgba};
use desk_compositor::stage::pose_transform;
use desk_compositor::*;
use desk_surface::generated::SurfaceReleaseWhen;
use shrunken_support::frames::{Attached, noise, paint};
use shrunken_support::{Placed, TEXTURE, error, page, shimmer};
use support::{FORMAT, compositor, gpu};

const PAGE: TextureId = TextureId(1);
const VIEWPORT: (u32, u32) = (640, 400);

/// The whole of texture `id`, of `size`.
fn whole(id: TextureId, size: (u32, u32)) -> SurfaceNode {
    SurfaceNode::new(Rect::new(0.0, 0.0, size.0 as f32, size.1 as f32), id)
}

/// One of the spread's poses, as `desk_wm` gives them: moved back, turned both ways and scaled.
fn pose() -> Placed {
    let window = Rect::new(160.0, 100.0, TEXTURE.0 as f32, TEXTURE.1 as f32);
    let pose: Mat4 = pose_transform(window, (12.0, -8.0, -120.0), (18.0, 4.0), 0.8);
    let pose = pose * Mat4::from_translation(Vec2::new(window.x, window.y).extend(0.0));
    Placed::posed(pose, 0.5, (1280.0, 800.0))
}

/// The page at `scale`, in each of 16 places a quarter of a pixel apart, the first on whole pixels.
fn places(scale: f32) -> Vec<Placed> {
    let quarter = |n: u32| Vec2::new((n % 4) as f32, (n / 4) as f32) / 4.0;
    let at = |n| Vec2::new(20.0, 16.0) + quarter(n);
    (0..16)
        .map(|n| Placed::flat(scale, at(n), VIEWPORT))
        .collect()
}

/// The frame of `scene`, drawn whatever changed.
fn frame(gpu: &Headless, compositor: &mut Compositor, scene: &Scene) -> Vec<u8> {
    let target = Target::new(&gpu.device, scene.viewport(), FORMAT);
    compositor.invalidate();
    assert!(compositor.render(scene, &target.view, target.size).drawn);
    target.read_rgba(&gpu.device, &gpu.queue).expect("readback")
}

/// The page as it is placed.
fn draw(gpu: &Headless, compositor: &mut Compositor, placed: &Placed) -> Vec<u8> {
    let scene = placed.scene(whole(PAGE, TEXTURE));
    let frame = frame(gpu, compositor, &scene);
    compositor.forget(&scene);
    frame
}

/// Every bound here is halfway between what one read of the texture itself comes to (f38b9142a)
/// and what the copy does, on an Apple M4 Max (ADR 0423). The whole-pixel half is as close without
/// a copy: its bound is 0.5 over both.
#[test]
fn a_shrunken_surface_is_close_to_its_area_average() {
    let Some(gpu) = gpu("shrunken") else { return };
    let page = page(&gpu);
    let mut compositor = compositor(&gpu);
    compositor.register_texture(PAGE, &upload_rgba(&gpu.device, &gpu.queue, TEXTURE, &page));
    for (name, places, bound) in [
        ("half", places(0.5), 22.3534),
        (
            "half on whole pixels",
            places(0.5)[..1].to_vec(),
            0.1745 + 0.5,
        ),
        ("third", places(1.0 / 3.0), 22.8953),
        ("pose", vec![pose()], 21.7567),
    ] {
        let mut squares = 0.0;
        for (n, placed) in places.iter().enumerate() {
            let frame = draw(&gpu, &mut compositor, placed);
            squares += error(&frame, &placed.average(&page)).powi(2);
            if let Some(dir) = std::env::var_os("SHRUNKEN_OUT") {
                let path = std::path::Path::new(&dir).join(format!("{name}-{n}.png"));
                support::write_png(&path, placed.viewport, &frame);
            }
        }
        let error = (squares / places.len() as f64).sqrt();
        eprintln!("\nerror {name}: {error:.4}");
        assert!(error < bound, "{name}: {error:.4}, not under {bound}");
    }
}

#[test]
fn a_shrunken_surface_that_is_panned_shimmers_less() {
    let Some(gpu) = gpu("shrunken pan") else {
        return;
    };
    let page = page(&gpu);
    let mut compositor = compositor(&gpu);
    compositor.register_texture(PAGE, &upload_rgba(&gpu.device, &gpu.queue, TEXTURE, &page));
    for (name, scale, bound) in [("half", 0.5, 4.1380), ("third", 1.0 / 3.0, 10.1784)] {
        let frames: Vec<(Vec2, Vec<u8>)> = (0..60)
            .map(|n| {
                let at = Vec2::new(20.0, 16.0) + Vec2::new(0.23, 0.13) * n as f32;
                let placed = Placed::flat(scale, at, VIEWPORT);
                (at, draw(&gpu, &mut compositor, &placed))
            })
            .collect();
        let shown = (TEXTURE.0 as f32 * scale, TEXTURE.1 as f32 * scale);
        let shimmer = shimmer(&frames, VIEWPORT, shown);
        eprintln!("\nshimmer {name}: {shimmer:.4}");
        assert!(shimmer < bound, "{name}: {shimmer:.4}, not under {bound}");
    }
}

#[test]
fn a_surface_that_was_never_shrunken_has_no_smaller_copy() {
    const SIZE: (u32, u32) = (256, 160);
    let Some(gpu) = gpu("never shrunken") else {
        return;
    };
    let mut compositor = compositor(&gpu);
    let texture = upload_rgba(&gpu.device, &gpu.queue, SIZE, &noise(SIZE, 1));
    compositor.register_texture(PAGE, &texture);
    let at =
        |scale: f32, at: f32| Placed::flat(scale, Vec2::splat(at), SIZE).scene(whole(PAGE, SIZE));
    for scale in [1.0, 2.0, 0.9, 0.75, 0.52] {
        frame(&gpu, &mut compositor, &at(scale, 0.3));
        assert_eq!(compositor.smaller_copies(), 0, "at {scale}");
    }
    frame(&gpu, &mut compositor, &at(0.4, 300.0));
    assert_eq!(compositor.smaller_copies(), 0, "outside the frame");
    let mut thumbnails = Thumbnails::new();
    thumbnails.refresh(&mut compositor, PAGE, SIZE, (20, 12));
    assert_eq!(compositor.smaller_copies(), 0, "a thumbnail's passes");

    // A copy is there while the last frame of some scene shows it.
    let (small, large) = (at(0.5, 0.3), at(1.0, 0.0));
    frame(&gpu, &mut compositor, &small);
    assert_eq!(compositor.smaller_copies(), 1, "drawn at half its size");
    frame(&gpu, &mut compositor, &large);
    assert_eq!(compositor.smaller_copies(), 1, "another scene's frame");
    compositor.forget(&small);
    assert_eq!(compositor.smaller_copies(), 0, "its scene went");
    let mut scene = at(0.5, 0.3);
    frame(&gpu, &mut compositor, &scene);
    assert_eq!(compositor.smaller_copies(), 1);
    let group = scene.children(scene.root())[0];
    scene.set(group, GroupNode::default()).unwrap();
    frame(&gpu, &mut compositor, &scene);
    assert_eq!(compositor.smaller_copies(), 0, "drawn at its size again");
}

/// What changed is drawn again at every level, and only it: the copy is what a new one would be,
/// to the byte. The sizes are such that the levels need padding.
#[test]
fn a_repaint_shows_in_a_shrunken_surface() {
    let Some(gpu) = gpu("repaint") else { return };
    let (mut shown, mut anew) = (compositor(&gpu), compositor(&gpu));
    let mut frames = Frames::new();
    let mut n = 0;
    for size in [(203, 117), (96, 64)] {
        let (w, h) = size;
        let scenes = [0.5, 0.3, 0.12, 0.05].map(|scale| {
            Placed::flat(scale, Vec2::new(3.3, 2.6), (128, 80)).scene(whole(PAGE, size))
        });
        let mut pixels = vec![0; (w * h * 4) as usize];
        // What each frame changed, of those taken between two that are drawn.
        for areas in [
            vec![[0, 0, w, h]],
            vec![[17, 9, 1, 1]],
            vec![[w - 1, 0, 1, h]],
            vec![[0, h - 1, w, 1]],
            vec![[w - 5, 3, 5, 2], [4, h - 9, 7, 3]],
            vec![[33, 41, 40, 11]],
        ] {
            for area in &areas {
                n += 1;
                let new = noise(size, n);
                paint(&mut pixels, &new, size, *area);
                // Outside its damage the frame has other pixels, which are not to be shown.
                let mut surface = Attached {
                    gpu: &gpu,
                    compositor: &mut shown,
                    frames: &mut frames,
                    id: PAGE,
                };
                surface.attach(n.into(), size, &new, *area, SurfaceReleaseWhen::AfterCopy);
            }
            let texture = upload_rgba(&gpu.device, &gpu.queue, size, &pixels);
            anew.remove_texture(PAGE);
            anew.register_texture(PAGE, &texture);
            for (scale, scene) in scenes.iter().enumerate() {
                let (got, want) = (
                    frame(&gpu, &mut shown, scene),
                    frame(&gpu, &mut anew, scene),
                );
                assert_eq!(shown.smaller_copies(), 1);
                assert!(got == want, "{areas:?} of {size:?}, scene {scale}");
            }
        }
    }
    // All red, it is as a red rectangle up to its edges: past them a level has its last texels.
    let size = (203, 117);
    let red = [255, 0, 0, 255].repeat((size.0 * size.1) as usize);
    shown.update_texture(PAGE, &upload_rgba(&gpu.device, &gpu.queue, size, &red));
    let surface = whole(PAGE, size);
    let rect = RectNode::new(surface.rect, Color::rgba8(255, 0, 0, 255));
    for scale in [0.5, 0.3, 0.12, 0.05] {
        let placed = Placed::flat(scale, Vec2::new(3.3, 2.6), (128, 80));
        let got = frame(&gpu, &mut shown, &placed.scene(surface));
        let want = frame(&gpu, &mut shown, &placed.scene(rect));
        let off = got.iter().zip(&want).map(|(a, b)| a.abs_diff(*b)).max();
        assert!(off <= Some(1), "{off:?} at {scale}");
    }
}

#[test]
fn a_frame_the_compositor_does_not_own_is_not_written_to() {
    const SIZE: (u32, u32) = (128, 96);
    let Some(gpu) = gpu("not owned") else { return };
    let mut compositor = compositor(&gpu);
    let mut frames = Frames::new();
    let scene = Placed::flat(0.3, Vec2::splat(1.7), (64, 48)).scene(whole(PAGE, SIZE));
    for n in 1..=2 {
        let pixels = noise(SIZE, n);
        let mut surface = Attached {
            gpu: &gpu,
            compositor: &mut compositor,
            frames: &mut frames,
            id: PAGE,
        };
        let all = [0, 0, SIZE.0, SIZE.1];
        let release = SurfaceReleaseWhen::WhenReplaced;
        // wgpu refuses a pass that draws into this one: it is not made for it.
        let texture = surface.attach(n.into(), SIZE, &pixels, all, release);
        assert!(
            !(texture.usage()).contains(wgpu::TextureUsages::RENDER_ATTACHMENT),
            "{:?}",
            texture.usage()
        );
        frame(&gpu, &mut compositor, &scene);
        assert_eq!(compositor.smaller_copies(), 1, "frame {n}");
        let (_, read) = read_texture(&mut compositor, PAGE, SIZE, (None, None)).unwrap();
        assert!(read == pixels, "frame {n} is as its app left it");
    }
}

/// A part cut from a texture, all red around it, wherever its edges fall on the copy's texels.
#[test]
fn a_cut_part_drawn_small_shows_nothing_from_beside_it() {
    const SIZE: (u32, u32) = (200, 160);
    const PART: TextureId = TextureId(2);
    let Some(gpu) = gpu("cut part") else { return };
    let mut compositor = compositor(&gpu);
    let mut flat: Vec<Placed> = [0.5, 0.37, 0.25, 0.13, 0.06]
        .map(|scale| Placed::flat(scale, Vec2::new(9.4, 7.8), VIEWPORT))
        .to_vec();
    flat.push(pose());
    for at in 0..17 {
        for (w, h) in [(131, 83), (40, 35), (3, 2)] {
            let (x, y) = (23 + at, 19 + at * 2);
            let mut pixels = [255, 0, 0, 255].repeat((SIZE.0 * SIZE.1) as usize);
            let green = [0, 255, 0, 255].repeat((SIZE.0 * SIZE.1) as usize);
            paint(&mut pixels, &green, SIZE, [x, y, w, h]);
            let texture = upload_rgba(&gpu.device, &gpu.queue, SIZE, &pixels);
            compositor.register_texture(PART, &texture);
            let (sw, sh) = (SIZE.0 as f32, SIZE.1 as f32);
            let part = SurfaceNode {
                uv: Rect::new(x as f32 / sw, y as f32 / sh, w as f32 / sw, h as f32 / sh),
                ..whole(PART, (w, h))
            };
            for (n, placed) in flat.iter().enumerate() {
                let mut scene = placed.scene(part);
                scene.set_wallpaper(Wallpaper::Solid(Color::BLACK));
                let frame = frame(&gpu, &mut compositor, &scene);
                compositor.forget(&scene);
                let pixels = frame.as_chunks::<4>().0;
                let (red, green) = pixels.iter().fold((0, 0), |(red, green), px| {
                    (red.max(px[0]), green.max(px[1]))
                });
                assert_eq!(red, 0, "{w}x{h} at {x}, {y}, place {n}");
                assert!(green > 0, "{w}x{h} at {x}, {y}, place {n}: not drawn");
            }
        }
    }
}
