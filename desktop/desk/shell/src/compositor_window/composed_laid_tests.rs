//! A scene laid out goes to the render thread with the next frame, whatever it was laid out for
//! (#925): a press lays it out between two frames, for where things are at that moment. Dropped, the
//! frames after it draw the scene before, whose textures go by those frames' numbers.

use desk_compositor::Compositor;
use desk_compositor::headless::headless_device;

use super::super::Shared;

/// The compositor's state on the headless GPU, or `None` on a machine without one.
fn shared() -> Option<Shared> {
    let gpu = headless_device()
        .map_err(|why| eprintln!("composed::laid: skipped, {why}"))
        .ok()?;
    let format = wgpu::TextureFormat::Rgba8Unorm;
    let shared = Shared::new(Compositor::new(&gpu.device, &gpu.queue, format));
    shared.lock().render_thread_draws();
    Some(shared)
}

#[test]
fn a_scene_laid_out_for_a_frame_goes_with_it() {
    let Some(shared) = shared() else { return };
    let mut composed = shared.lock();
    composed.drawn();
    assert!(composed.handed(1), "its scene");
    assert!(!composed.changed());
    assert!(!composed.handed(2), "a frame of the pictures alone");
}

#[test]
fn a_scene_laid_out_between_two_frames_is_due_and_goes_with_the_next() {
    let Some(shared) = shared() else { return };
    let mut composed = shared.lock();
    composed.drawn();
    composed.handed(1);
    // The desk changed, and a press lays it out before its next frame.
    composed.dirty = true;
    composed.drawn();
    assert!(!composed.dirty, "the next frame does not lay it out again");
    assert!(composed.changed(), "but it is due");
    assert!(composed.handed(2), "with the scene the press laid out");
    assert!(!composed.changed());
    assert!(!composed.handed(3));
}
