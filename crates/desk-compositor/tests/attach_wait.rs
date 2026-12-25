//! A frame taken in two steps (#897): `Frames::submit` gives its copy to the GPU, which is all that
//! needs the compositor, and `Submitted::wait` waits for it, which needs nothing of it. A frame
//! drawn in between has it, and its releases are known once its copy is waited for. Every test has
//! a device of its own, and they take turns.

mod support;

use std::sync::{Barrier, Mutex, MutexGuard};
use std::time::Duration;

use desk_compositor::headless::{Headless, Target, upload_rgba};
use desk_compositor::*;
use desk_surface::generated::{
    SurfaceAttach, SurfaceAttachType, SurfaceFormat, SurfaceIoSurfaceHandle,
    SurfaceIoSurfaceHandleKind, SurfacePixelRect, SurfaceReleaseWhen, SurfaceTexture,
    SurfaceTextureHandle,
};
use support::{FORMAT, near, own_gpu, pixel};

const RED: [u8; 4] = [255, 0, 0, 255];
const GREEN: [u8; 4] = [0, 255, 0, 255];
const SIZE: (u32, u32) = (64, 32);
const SURFACE: TextureId = TextureId(7);

/// One device at a time in this binary (`support::gpu` says why).
fn turn() -> MutexGuard<'static, ()> {
    static TURN: Mutex<()> = Mutex::new(());
    TURN.lock().unwrap_or_else(|e| e.into_inner())
}

/// An attach of `frame`, its left half its damage.
fn attach(frame: u64, release: SurfaceReleaseWhen) -> SurfaceAttach {
    SurfaceAttach {
        r#type: SurfaceAttachType::Attach,
        surface: "s-1".into(),
        frame,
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
        damage: vec![SurfacePixelRect {
            x: 0,
            y: 0,
            width: u64::from(SIZE.0 / 2),
            height: u64::from(SIZE.1),
        }],
        release,
        fence_fd_index: None,
    }
}

/// A producer's texture, all of `colour`.
fn painted(gpu: &Headless, colour: [u8; 4]) -> wgpu::Texture {
    let rgba = colour.repeat((SIZE.0 * SIZE.1) as usize);
    upload_rgba(&gpu.device, &gpu.queue, SIZE, &rgba)
}

/// The composed frame, the surface drawn over the whole of it.
fn compose(gpu: &Headless, compositor: &mut Compositor) -> Vec<u8> {
    let mut scene = Scene::new(SIZE.0, SIZE.1);
    let whole = Rect::new(0.0, 0.0, SIZE.0 as f32, SIZE.1 as f32);
    scene
        .insert(scene.root(), SurfaceNode::new(whole, SURFACE))
        .unwrap();
    let target = Target::new(&gpu.device, SIZE, FORMAT);
    assert!(compositor.render(&scene, &target.view, SIZE).drawn);
    target.read_rgba(&gpu.device, &gpu.queue).unwrap()
}

#[test]
fn a_frame_submitted_and_not_waited_for_is_drawn_by_the_next_render() {
    let _turn = turn();
    let Some(gpu) = own_gpu("submitted") else {
        return;
    };
    let mut compositor = Compositor::new(&gpu.device, &gpu.queue, FORMAT);
    let mut frames = Frames::new();
    let red = painted(&gpu, RED);
    let first = frames
        .submit(
            &mut compositor,
            SURFACE,
            &attach(1, SurfaceReleaseWhen::AfterCopy),
            Source::Imported(&red),
        )
        .unwrap();
    assert_eq!(frames.size(SURFACE), Some(SIZE), "it is the frame already");
    let rgba = compose(&gpu, &mut compositor);
    assert!(near(pixel(&rgba, SIZE.0, 10, 10), RED));

    // The next one, its damage alone, while the first is still waited for.
    let green = painted(&gpu, GREEN);
    let second = frames
        .submit(
            &mut compositor,
            SURFACE,
            &attach(2, SurfaceReleaseWhen::AfterCopy),
            Source::Imported(&green),
        )
        .unwrap();
    let rgba = compose(&gpu, &mut compositor);
    assert!(near(pixel(&rgba, SIZE.0, 10, 10), GREEN));
    assert!(near(pixel(&rgba, SIZE.0, 50, 10), RED));

    // The waits need neither the compositor nor the frames, and end in any order.
    drop((compositor, frames));
    let done = second.wait().unwrap();
    assert_eq!((done.released, done.copied_px), (vec![2], 32 * 32));
    let done = first.wait().unwrap();
    assert_eq!(
        (done.released, done.copied_px, done.size),
        (vec![1], 64 * 32, SIZE)
    );
}

#[test]
fn a_frame_sampled_as_it_is_has_no_copy_to_wait_for() {
    let _turn = turn();
    let Some(gpu) = own_gpu("sampled as it is") else {
        return;
    };
    let mut compositor = Compositor::new(&gpu.device, &gpu.queue, FORMAT);
    let mut frames = Frames::new();
    let mut taken = |frame, release| {
        let texture = painted(&gpu, GREEN);
        let source = Source::Imported(&texture);
        let submitted = frames.submit(&mut compositor, SURFACE, &attach(frame, release), source);
        submitted.unwrap().wait().unwrap()
    };
    let shown = taken(1, SurfaceReleaseWhen::WhenReplaced);
    assert_eq!((shown.released, shown.copied_px), (vec![], 0));
    let shown = taken(2, SurfaceReleaseWhen::WhenReplaced);
    assert_eq!((shown.released, shown.copied_px), (vec![1], 0));
    let copied = taken(3, SurfaceReleaseWhen::AfterCopy);
    assert_eq!((copied.released, copied.copied_px), (vec![2, 3], 64 * 32));
}

#[test]
fn the_one_call_attach_returns_after_the_copy() {
    let _turn = turn();
    let Some(gpu) = own_gpu("one call") else {
        return;
    };
    let mut compositor = Compositor::new(&gpu.device, &gpu.queue, FORMAT);
    let mut frames = Frames::new();
    let red = painted(&gpu, RED);
    // The copy is behind work that takes the GPU a while.
    support::busy(&gpu.device, &gpu.queue, 40);
    frames
        .attach(
            &mut compositor,
            SURFACE,
            &attach(1, SurfaceReleaseWhen::AfterCopy),
            Source::Imported(&red),
        )
        .unwrap();
    let left = gpu.device.poll(wgpu::PollType::Poll).unwrap();
    assert!(left.is_queue_empty(), "nothing is left to wait for");
}

#[test]
fn a_frame_whose_copy_never_ran_still_says_what_may_be_written_again() {
    let _turn = turn();
    let Some(gpu) = own_gpu("never ran") else {
        return;
    };
    let mut compositor = Compositor::new(&gpu.device, &gpu.queue, FORMAT);
    compositor.watch(&faults::Health::watch(&gpu.device, |_| ()));
    let mut frames = Frames::new();
    let (shown, next) = (painted(&gpu, RED), painted(&gpu, GREEN));
    let first = frames
        .attach(
            &mut compositor,
            SURFACE,
            &attach(1, SurfaceReleaseWhen::WhenReplaced),
            Source::Imported(&shown),
        )
        .unwrap();
    assert!(first.released.is_empty(), "it is sampled");

    gpu.device.destroy();
    let _ = faults::wait(&gpu.device);
    let refused = frames
        .attach(
            &mut compositor,
            SURFACE,
            &attach(2, SurfaceReleaseWhen::AfterCopy),
            Source::Imported(&next),
        )
        .unwrap_err();
    let AttachError::Wait { released, .. } = refused else {
        panic!("not the wait's: {refused}");
    };
    assert_eq!(released, vec![1, 2], "neither is read any more");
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
    let health = faults::Health::watch(&gpu.device, |_| ());
    let side = 2800;
    let mut frame = attach(1, SurfaceReleaseWhen::AfterCopy);
    (frame.texture.width, frame.texture.height) = (u64::from(side), u64::from(side));
    // All of it, each time.
    frame.damage.clear();
    let rgba = RED.repeat((side * side) as usize);
    let painted = upload_rgba(&gpu.device, &gpu.queue, (side, side), &rgba);
    let mut compositor = Compositor::new(&gpu.device, &gpu.queue, FORMAT);
    compositor.watch(&health);
    let desk = Mutex::new((compositor, Frames::new()));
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
