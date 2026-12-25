//! A surface's copy is waited for with the lock let go (#897): while one wait is open, the render
//! thread draws a frame, that surface's new picture in it, and another surface attaches. A frame
//! that says a size no texture has is refused before anything is made for it (#920).

use std::sync::mpsc::{self, RecvTimeoutError};
use std::thread;
use std::time::Duration;

use desk_compositor::headless::{Headless, Target, headless_device, upload_rgba};
use desk_compositor::{AttachError, Compositor, Rect, Scene, Source, Submitted, SurfaceNode};
use desk_surface::generated::{
    SurfaceAttach, SurfaceAttachType, SurfaceFormat, SurfaceIoSurfaceHandle,
    SurfaceIoSurfaceHandleKind, SurfaceReleaseWhen, SurfaceTexture, SurfaceTextureHandle,
};

use super::Shared;

const FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Rgba8Unorm;
const SIZE: (u32, u32) = (64, 32);
const GREEN: [u8; 4] = [0, 255, 0, 255];
/// Longer than anything here takes, however busy the machine is: past it, it waits for the lock.
const LONG: Duration = Duration::from_secs(20);

fn gpu() -> Option<Headless> {
    match headless_device() {
        Ok(gpu) => Some(gpu),
        Err(why) if std::env::var_os("DESK_COMPOSITOR_REQUIRE_GPU").is_some() => {
            panic!("no GPU: {why} (DESK_COMPOSITOR_REQUIRE_GPU is set)")
        }
        Err(why) => {
            eprintln!("composed::attach: skipped, {why}");
            None
        }
    }
}

/// The first frame of `surface`.
fn first(surface: &str) -> SurfaceAttach {
    SurfaceAttach {
        r#type: SurfaceAttachType::Attach,
        surface: surface.into(),
        frame: 1,
        texture: SurfaceTexture {
            id: 3,
            generation: 1,
            width: u64::from(SIZE.0),
            height: u64::from(SIZE.1),
            format: SurfaceFormat::Rgba8,
            handle: SurfaceTextureHandle::SurfaceIoSurface(SurfaceIoSurfaceHandle {
                kind: SurfaceIoSurfaceHandleKind::Iosurface,
                id: 3,
                port_index: None,
            }),
        },
        damage: Vec::new(),
        release: SurfaceReleaseWhen::AfterCopy,
        fence_fd_index: None,
    }
}

#[test]
fn a_frame_is_drawn_and_another_surface_attaches_while_a_copy_is_waited_for() {
    let Some(gpu) = gpu() else { return };
    let sink = Shared::new(Compositor::new(&gpu.device, &gpu.queue, FORMAT));
    let green = GREEN.repeat((SIZE.0 * SIZE.1) as usize);
    let texture = upload_rgba(&gpu.device, &gpu.queue, SIZE, &green);
    let (sink, gpu, texture) = (&sink, &gpu, &texture);
    thread::scope(|scope| {
        let (opens, opened) = mpsc::channel();
        // Dropped with this closure, whatever happened in it: the wait ends then at the latest.
        let (end, ends) = mpsc::channel::<()>();
        let slow = scope.spawn(move || {
            sink.attach_waiting(&first("slow"), Source::Imported(texture), |submitted| {
                let _ = opens.send(());
                let told = ends.recv_timeout(2 * LONG);
                assert_ne!(told, Err(RecvTimeoutError::Timeout));
                submitted.wait()
            })
        });
        opened.recv_timeout(LONG).expect("its copy is submitted");

        let (draws, drawn) = mpsc::channel();
        scope.spawn(move || {
            let mut composed = sink.lock();
            let id = composed.texture("slow");
            let mut scene = Scene::new(SIZE.0, SIZE.1);
            let whole = Rect::new(0.0, 0.0, SIZE.0 as f32, SIZE.1 as f32);
            (scene.insert(scene.root(), SurfaceNode::new(whole, id))).expect("a surface node");
            let target = Target::new(&gpu.device, SIZE, FORMAT);
            composed.compositor.render(&scene, &target.view, SIZE);
            drop(composed);
            let _ = draws.send(target.read_rgba(&gpu.device, &gpu.queue));
        });
        let frame = drawn
            .recv_timeout(LONG)
            .expect("a frame is drawn meanwhile");
        let frame = frame.expect("the frame, read back");
        assert_eq!(frame[..4], GREEN, "with the picture still waited for");

        let (attaches, attached) = mpsc::channel();
        scope.spawn(move || {
            let source = Source::Imported(texture);
            let done = sink.attach_waiting(&first("quick"), source, Submitted::wait);
            let _ = attaches.send(done);
        });
        let quick = (attached.recv_timeout(LONG)).expect("another surface attaches meanwhile");
        assert_eq!(quick.map(|done| done.released), Ok(vec![1]));

        assert!(!slow.is_finished(), "the first one is still waited for");
        let _ = end.send(());
        let slow = slow.join().expect("the wait ends");
        assert_eq!(slow.map(|done| done.released), Ok(vec![1]));
    });
}

#[test]
fn a_frame_whose_size_no_texture_has_is_refused_and_counted_and_the_last_one_stays() {
    let Some(gpu) = gpu() else { return };
    let sink = Shared::new(Compositor::new(&gpu.device, &gpu.queue, FORMAT));
    let green = GREEN.repeat((SIZE.0 * SIZE.1) as usize);
    let texture = upload_rgba(&gpu.device, &gpu.queue, SIZE, &green);
    let take = |attach: &SurfaceAttach| {
        sink.attach_waiting(attach, Source::Imported(&texture), Submitted::wait)
    };
    take(&first("app")).expect("a frame of its texture's size");
    let id = sink.lock().texture_of("app");

    let mut wrapped = first("app");
    wrapped.frame = 2;
    wrapped.texture.width += 1 << 32;
    let refused = take(&wrapped);
    assert!(
        matches!(refused, Err(AttachError::Mismatch(_))),
        "{refused:?}"
    );
    let composed = sink.lock();
    assert_eq!(composed.attached.get("app"), Some(&(1, 1)));
    assert_eq!(composed.texture_of("app"), id);
    let size = id.and_then(|id| composed.frames.size(id));
    assert_eq!(size, Some(SIZE));
}
