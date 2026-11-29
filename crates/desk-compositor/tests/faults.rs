//! What goes wrong on the GPU ends no desk (#896): an error nothing else catches is told and
//! counted, a frame the GPU refuses leaves the last one drawn, and a compositor whose device is
//! lost goes on drawing on another. Every test has a device of its own, and they take turns.

mod support;

use std::sync::{Arc, Barrier, Mutex, MutexGuard};
use std::time::Duration;

use desk_compositor::faults::{self, Fault, FaultKind, Health};
use desk_compositor::headless::{Headless, Target, upload_rgba};
use desk_compositor::*;
use desk_surface::generated::{
    SurfaceAttach, SurfaceAttachType, SurfaceFormat, SurfaceIoSurfaceHandle,
    SurfaceIoSurfaceHandleKind, SurfacePixelRect, SurfaceReleaseWhen, SurfaceTexture,
    SurfaceTextureHandle,
};
use support::{FORMAT, SIZE, near, own_gpu, pixel};

const RED: [u8; 4] = [255, 0, 0, 255];
const GREEN: [u8; 4] = [0, 255, 0, 255];
const BLUE: [u8; 4] = [0, 0, 255, 255];
const SURFACE: TextureId = TextureId(7);
const WALLPAPER: TextureId = TextureId(8);
/// A surface whose frames are sampled as they are (`when-replaced`).
const NATIVE: TextureId = TextureId(9);
const FRAME: (u32, u32) = (64, 32);

/// One device at a time in this binary (`support::gpu` says why).
fn turn() -> MutexGuard<'static, ()> {
    static TURN: Mutex<()> = Mutex::new(());
    TURN.lock().unwrap_or_else(|e| e.into_inner())
}

/// Watch `gpu`'s device, keeping what is told.
fn watched(gpu: &Headless) -> (Health, Arc<Mutex<Vec<Fault>>>) {
    let told = Arc::new(Mutex::new(Vec::new()));
    let theirs = Arc::clone(&told);
    let health = Health::watch(&gpu.device, move |fault| {
        theirs.lock().unwrap().push(fault.clone());
    });
    (health, told)
}

/// Something no device allows: a copy past a buffer's end, `label` on its encoder. One error; the
/// commands that came of it are refused too when they are submitted, which is another.
fn wrong(gpu: &Headless, label: &str) -> wgpu::CommandBuffer {
    let buffer = |usage| {
        gpu.device.create_buffer(&wgpu::BufferDescriptor {
            label: None,
            size: 16,
            usage,
            mapped_at_creation: false,
        })
    };
    let (from, to) = (
        buffer(wgpu::BufferUsages::COPY_SRC),
        buffer(wgpu::BufferUsages::COPY_DST),
    );
    let mut encoder = gpu
        .device
        .create_command_encoder(&wgpu::CommandEncoderDescriptor { label: Some(label) });
    encoder.copy_buffer_to_buffer(&from, 0, &to, 0, 64);
    encoder.finish()
}

/// A texture of `size` a producer would attach, of `usage`.
fn texture(gpu: &Headless, size: (u32, u32), usage: wgpu::TextureUsages) -> wgpu::Texture {
    gpu.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("a producer's texture"),
        size: wgpu::Extent3d {
            width: size.0,
            height: size.1,
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: FORMAT,
        usage,
        view_formats: &[],
    })
}

fn solid(gpu: &Headless, size: (u32, u32), colour: [u8; 4]) -> wgpu::Texture {
    let rgba = colour.repeat((size.0 * size.1) as usize);
    upload_rgba(&gpu.device, &gpu.queue, size, &rgba)
}

/// An attach of `frame`, `size` pixels, its damage one pixel.
fn attach(frame: u64, size: (u32, u32), release: SurfaceReleaseWhen) -> SurfaceAttach {
    SurfaceAttach {
        r#type: SurfaceAttachType::Attach,
        surface: "s-1".into(),
        frame,
        texture: SurfaceTexture {
            id: 3,
            generation: u64::from(size.0) << 32 | u64::from(size.1),
            width: u64::from(size.0),
            height: u64::from(size.1),
            format: SurfaceFormat::Rgba8,
            handle: SurfaceTextureHandle::SurfaceIoSurface(SurfaceIoSurfaceHandle {
                kind: SurfaceIoSurfaceHandleKind::Iosurface,
                id: 3,
                port_index: None,
            }),
        },
        damage: vec![SurfacePixelRect {
            x: 0,
            y: 0,
            width: 1,
            height: 1,
        }],
        release,
        fence_fd_index: None,
    }
}

/// A wallpaper, a line of text and the surface's node.
fn scene() -> Scene {
    let mut scene = Scene::new(SIZE.0, SIZE.1);
    scene.set_wallpaper(Wallpaper::Texture(WALLPAPER));
    let style = TextStyle {
        size: 20.0,
        ..TextStyle::default()
    };
    let line = Rect::new(10.0, 10.0, 200.0, 30.0);
    let root = scene.root();
    scene
        .insert(root, TextNode::new(line, "Recovered", style))
        .unwrap();
    let place = Rect::new(20.0, 60.0, FRAME.0 as f32, FRAME.1 as f32);
    scene
        .insert(root, SurfaceNode::new(place, SURFACE))
        .unwrap();
    scene
}

/// `scene` drawn whole and read back.
fn drawn(gpu: &Headless, compositor: &mut Compositor, scene: &Scene) -> Vec<u8> {
    let target = Target::new(&gpu.device, SIZE, FORMAT);
    compositor.invalidate();
    assert!(compositor.render(scene, &target.view, SIZE).drawn);
    target.read_rgba(&gpu.device, &gpu.queue).unwrap()
}

/// The surface's colour in a drawn [`scene`].
fn surface(rgba: &[u8]) -> [u8; 4] {
    pixel(rgba, SIZE.0, 50, 80)
}

#[test]
fn a_validation_error_is_told_and_the_next_frame_draws() {
    let _turn = turn();
    let Some(gpu) = own_gpu("validation") else {
        return;
    };
    let (health, told) = watched(&gpu);
    let mut compositor = support::compositor(&gpu);
    let commands = wrong(&gpu, "a copy past the end");
    {
        let told = told.lock().unwrap();
        assert_eq!(told.len(), 1, "{told:?}");
        assert_eq!(told[0].kind, FaultKind::Validation);
        assert!(
            told[0].message.contains("a copy past the end"),
            "what was being done is named: {}",
            told[0].message
        );
        assert!(!told[0].message.contains('\n'), "one line of the log");
    }
    wrong(&gpu, "a copy past the end");
    assert_eq!(
        (told.lock().unwrap().len(), health.faults()),
        (1, 2),
        "a repeat is counted, not told again"
    );
    gpu.queue.submit([commands]);
    assert_eq!(
        (told.lock().unwrap().len(), health.faults()),
        (2, 3),
        "what it led to is an error of its own"
    );
    wrong(&gpu, &"long ".repeat(2_000));
    let longest = told.lock().unwrap().iter().map(|f| f.message.len()).max();
    assert!(longest <= Some(faults::MESSAGE), "{longest:?}");
    assert!(health.lost().is_none(), "the device is still there");

    let wallpaper = solid(&gpu, FRAME, BLUE);
    compositor.register_texture(WALLPAPER, &wallpaper);
    let rgba = drawn(&gpu, &mut compositor, &scene());
    assert!(near(pixel(&rgba, SIZE.0, 250, 150), BLUE));
}

#[test]
fn so_many_different_errors_are_told_and_the_rest_only_counted() {
    let _turn = turn();
    let Some(gpu) = own_gpu("many") else { return };
    let (health, told) = watched(&gpu);
    for n in 0..faults::TOLD + 5 {
        wrong(&gpu, &format!("copy {n}"));
    }
    assert_eq!(told.lock().unwrap().len(), faults::TOLD);
    assert_eq!(health.faults(), faults::TOLD as u64 + 5);
}

#[test]
fn a_frame_whose_texture_cannot_be_made_is_refused_and_the_last_one_stays() {
    let _turn = turn();
    let Some(gpu) = own_gpu("refused") else {
        return;
    };
    let (health, _) = watched(&gpu);
    let mut compositor = support::compositor(&gpu);
    let mut frames = Frames::new();
    compositor.register_texture(WALLPAPER, &solid(&gpu, FRAME, BLUE));
    let red = solid(&gpu, FRAME, RED);
    let first = attach(1, FRAME, SurfaceReleaseWhen::AfterCopy);
    let source = Source::Imported(&red);
    frames
        .attach(&mut compositor, SURFACE, &first, source)
        .unwrap();

    // Wider than the device allows: the producer's is refused as it is made, and so is the copy's.
    let wide = (gpu.device.limits().max_texture_dimension_2d + 1, 1);
    let usage = wgpu::TextureUsages::COPY_SRC | wgpu::TextureUsages::TEXTURE_BINDING;
    let scope = gpu.device.push_error_scope(wgpu::ErrorFilter::Validation);
    let impossible = texture(&gpu, wide, usage);
    assert!(pollster::block_on(scope.pop()).is_some(), "it is refused");
    // Of the surface's size, but not one that can be copied, or sampled.
    let sampled_only = texture(&gpu, FRAME, wgpu::TextureUsages::TEXTURE_BINDING);
    let copied_only = texture(&gpu, FRAME, wgpu::TextureUsages::COPY_SRC);
    let refused = [
        (&impossible, wide, SurfaceReleaseWhen::AfterCopy),
        (&sampled_only, FRAME, SurfaceReleaseWhen::AfterCopy),
        (&copied_only, FRAME, SurfaceReleaseWhen::WhenReplaced),
    ];
    for (n, (texture, size, release)) in refused.into_iter().enumerate() {
        let next = attach(2 + n as u64, size, release);
        let source = Source::Imported(texture);
        let answer = frames.attach(&mut compositor, SURFACE, &next, source);
        assert!(matches!(answer, Err(AttachError::Gpu(_))), "{answer:?}");
        assert_eq!(frames.size(SURFACE), Some(FRAME));
        let rgba = drawn(&gpu, &mut compositor, &scene());
        assert!(near(surface(&rgba), RED), "the last frame stays");
    }
    assert_eq!(health.faults(), 0, "what a frame caused is its answer");

    // A frame the GPU takes is drawn next. Its damage is what changed since the last refused one,
    // which the surface's texture never had, so it is copied whole.
    let green = solid(&gpu, FRAME, GREEN);
    let next = attach(5, FRAME, SurfaceReleaseWhen::AfterCopy);
    let source = Source::Imported(&green);
    let done = frames
        .attach(&mut compositor, SURFACE, &next, source)
        .unwrap();
    assert_eq!((done.released, done.copied_px), (vec![5], 64 * 32));
    let rgba = drawn(&gpu, &mut compositor, &scene());
    assert!(near(pixel(&rgba, SIZE.0, 20, 60), GREEN));
    assert!(near(surface(&rgba), GREEN), "where its damage is not, too");
    // The one after it has missed nothing.
    let blue = solid(&gpu, FRAME, BLUE);
    let next = attach(6, FRAME, SurfaceReleaseWhen::AfterCopy);
    let source = Source::Imported(&blue);
    let done = frames
        .attach(&mut compositor, SURFACE, &next, source)
        .unwrap();
    assert_eq!((done.released, done.copied_px), (vec![6], 1));
    let rgba = drawn(&gpu, &mut compositor, &scene());
    assert!(near(pixel(&rgba, SIZE.0, 20, 60), BLUE));
    assert!(near(surface(&rgba), GREEN), "its damage alone is copied");
    assert_eq!(health.faults(), 0);
}

#[test]
fn a_frame_after_one_that_never_came_is_copied_whole() {
    let _turn = turn();
    let Some(gpu) = own_gpu("never came") else {
        return;
    };
    let mut compositor = support::compositor(&gpu);
    let mut frames = Frames::new();
    let mut copied = |frame| {
        let picture = solid(&gpu, FRAME, GREEN);
        let next = attach(frame, FRAME, SurfaceReleaseWhen::AfterCopy);
        let source = Source::Imported(&picture);
        let done = frames.attach(&mut compositor, SURFACE, &next, source);
        done.expect("a frame").copied_px
    };
    assert_eq!(copied(1), 64 * 32, "the first");
    assert_eq!(copied(2), 1);
    // The host could not hand over frame 3 (its upload failed): what it changed is in no damage.
    assert_eq!(copied(4), 64 * 32);
    assert_eq!(copied(5), 1);
    assert_eq!(copied(1), 64 * 32, "a new process counts from the start");
}

#[test]
fn a_scene_is_drawn_on_the_device_made_after_one_is_lost() {
    let _turn = turn();
    let Some(gpu) = own_gpu("lost") else { return };
    let (health, told) = watched(&gpu);
    let mut compositor = support::compositor(&gpu);
    let mut frames = Frames::new();
    let scene = scene();
    compositor.register_texture(WALLPAPER, &solid(&gpu, FRAME, BLUE));
    let red = solid(&gpu, FRAME, RED);
    let first = attach(1, FRAME, SurfaceReleaseWhen::AfterCopy);
    let source = Source::Imported(&red);
    frames
        .attach(&mut compositor, SURFACE, &first, source)
        .unwrap();
    let sampled = attach(5, FRAME, SurfaceReleaseWhen::WhenReplaced);
    let source = Source::Imported(&red);
    frames
        .attach(&mut compositor, NATIVE, &sampled, source)
        .unwrap();
    let before = drawn(&gpu, &mut compositor, &scene);
    assert!(near(surface(&before), RED));
    assert!(compositor.glyphs_resident() > 0);

    let target = Target::new(&gpu.device, SIZE, FORMAT);
    gpu.device.destroy();
    let _ = faults::wait(&gpu.device, None);
    assert!(health.lost().is_some());
    let kinds: Vec<_> = told.lock().unwrap().iter().map(|f| f.kind).collect();
    assert_eq!(kinds, vec![FaultKind::Lost], "told once");
    // Whatever is asked of the lost device meanwhile ends nothing.
    compositor.invalidate();
    compositor.render(&scene, &target.view, SIZE);
    let late = attach(2, FRAME, SurfaceReleaseWhen::AfterCopy);
    let late = frames.attach(&mut compositor, SURFACE, &late, Source::Imported(&red));
    assert!(late.is_err(), "{late:?}");
    assert!(target.read_rgba(&gpu.device, &gpu.queue).is_err());

    let Some(second) = own_gpu("made again") else {
        return;
    };
    let (health, told) = watched(&second);
    compositor.remake(&second.device, &second.queue, FORMAT);
    frames.clear();
    assert_eq!(
        (
            compositor.textures_resident(),
            compositor.glyphs_resident(),
            frames.size(SURFACE),
            frames.size(NATIVE)
        ),
        (0, 0, None, None),
        "nothing of the lost device is kept"
    );
    compositor.register_texture(WALLPAPER, &solid(&second, FRAME, BLUE));
    let bare = drawn(&second, &mut compositor, &scene);
    assert!(near(surface(&bare), BLUE), "the surface has no frame yet");
    let red = solid(&second, FRAME, RED);
    let source = Source::Imported(&red);
    let done = frames
        .attach(&mut compositor, SURFACE, &first, source)
        .unwrap();
    assert_eq!(done.copied_px, 64 * 32, "a first frame is copied whole");
    let next = attach(6, FRAME, SurfaceReleaseWhen::WhenReplaced);
    let source = Source::Imported(&red);
    let done = frames
        .attach(&mut compositor, NATIVE, &next, source)
        .unwrap();
    assert_eq!(done.released, vec![5], "its producer gets that frame back");
    let after = drawn(&second, &mut compositor, &scene);
    assert!(
        after == before,
        "the same picture, its text in the same fonts"
    );
    assert_eq!(health.faults(), 0, "{:?}", told.lock().unwrap());
}

#[test]
fn waiting_on_a_lost_device_answers() {
    let _turn = turn();
    let Some(gpu) = own_gpu("waiting") else {
        return;
    };
    let (health, _) = watched(&gpu);
    let done = gpu.queue.submit([]);
    assert_eq!(faults::wait(&gpu.device, Some(done)), Ok(()));
    gpu.device.destroy();
    let _ = faults::wait(&gpu.device, None);
    assert!(health.lost().is_some());
    let encoder = gpu.device.create_command_encoder(&Default::default());
    let refused = gpu.queue.submit([encoder.finish()]);
    assert!(
        faults::wait(&gpu.device, Some(refused)).is_err(),
        "what the lost device never took is never done"
    );
}

/// A desk waits on several threads: the engine's paint callbacks, native apps and captures. A poll
/// of wgpu's that waits for so long only looks how far the GPU is, then what is left to do. It
/// panics should another thread's poll find the GPU done between the two, and the copy was made.
#[test]
fn waits_on_several_threads_at_once_all_end() {
    let _turn = turn();
    let Some(gpu) = own_gpu("at once") else {
        return;
    };
    let (health, _) = watched(&gpu);
    // Copied whole each time, none being the frame after the one before it.
    let size = (2800, 2800);
    let painted = texture(&gpu, size, wgpu::TextureUsages::COPY_SRC);
    let frame = attach(1, size, SurfaceReleaseWhen::AfterCopy);
    let desk = Mutex::new((support::compositor(&gpu), Frames::new()));
    // Most often seen where the copies begin together on a GPU that had nothing to do.
    let together = Barrier::new(4);
    let turn = |id| {
        std::thread::sleep(Duration::from_millis(1));
        together.wait();
        let mut held = desk.lock().unwrap();
        let (compositor, frames) = &mut *held;
        let copying = frames.submit(compositor, id, &frame, Source::Imported(&painted));
        drop(held);
        copying.and_then(Submitted::wait).err()
    };
    let turns = |id| (0..1_000).filter_map(|_| turn(id)).collect::<Vec<_>>();
    let failed = std::thread::scope(|threads| {
        let threads = [1, 2, 3, 4].map(|id| threads.spawn(move || turns(TextureId(id))));
        threads.map(|thread| thread.join().unwrap()).concat()
    });
    assert!(failed.is_empty(), "{failed:?}");
    assert_eq!((health.faults(), health.lost()), (0, None));
}
