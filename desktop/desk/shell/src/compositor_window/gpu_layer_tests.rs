//! A window that cannot present (#155; QA 06 #4, where the desk ended with wgpu's "Cannot get
//! non-existent resource SurfaceId"): it stops presenting in the middle of a resize, a frame of its
//! surface in hand, and goes on composing off screen. One whose device is lost hands out no image
//! and ends nothing, and presents again on the device made after it (#896). One presents while
//! another thread waits for the GPU (#897). The surface is on a `CAMetalLayer` of the test's own,
//! in no window, so the test needs a Metal device and no window server.

use std::ffi::c_void;
use std::sync::mpsc;
use std::time::{Duration, Instant};

use desk_compositor::headless::Target;
use desk_compositor::{Compositor, Scene, faults};
use objc2::rc::Retained;
use objc2::runtime::AnyObject;
use objc2::{class, msg_send};

use super::{Adapter, Gpu, PAUSED, instance};

/// A layer in no window.
#[allow(unsafe_code)]
fn layer() -> Retained<AnyObject> {
    // SAFETY: `+[CAMetalLayer new]` answers a retained layer; QuartzCore is linked by wgpu's Metal
    // backend.
    unsafe { msg_send![class!(CAMetalLayer), new] }
}

/// A GPU on `instance` presenting to `layer`, kept for as long by the caller, or `None` with the
/// reason where Metal has no device or the layer no surface.
#[allow(unsafe_code)]
fn on(
    test: &str,
    instance: &wgpu::Instance,
    layer: &Retained<AnyObject>,
    size: (u32, u32),
) -> Option<Gpu> {
    let raw = Retained::as_ptr(layer).cast_mut().cast::<c_void>();
    // SAFETY: `raw` is a live CAMetalLayer, kept for as long as the surface by the caller.
    let target = wgpu::SurfaceTargetUnsafe::CoreAnimationLayer(raw);
    let made = unsafe { instance.create_surface_unsafe(target) }.map_err(|e| e.to_string());
    let gpu = |surface| Gpu::on(instance, Some(surface), size, Adapter::Any, |_| {});
    made.and_then(gpu)
        .map_err(|e| eprintln!("{test}: skipped, {e}"))
        .ok()
}

/// A desk frame composed into `view`, `size` its pixels, as the window's tick composes one.
fn compose(gpu: &Gpu, compositor: &mut Compositor, view: &wgpu::TextureView, size: (u32, u32)) {
    let scene = Scene::new(size.0, size.1);
    compositor.invalidate();
    compositor.render(&scene, view, size);
    let _ = faults::wait(&gpu.device, None);
}

#[test]
fn a_window_that_stops_presenting_mid_resize_goes_on_composing() {
    let test = "a_window_that_stops_presenting_mid_resize_goes_on_composing";
    let layer = layer();
    let Some(mut gpu) = on(test, &instance(), &layer, (320, 200)) else {
        return;
    };
    let mut compositor = Compositor::new(&gpu.device, &gpu.queue, gpu.format);
    let mut chain = gpu.swapchain.take().expect("a layer's swapchain");
    // The window is being resized: a new size, a frame at it, presented.
    for size in [(330, 206), (340, 212)] {
        chain.fit(size);
        let frame = chain
            .frame()
            .expect("a layer in no window hands out its images");
        let view = frame.texture.create_view(&Default::default());
        compose(&gpu, &mut compositor, &view, size);
        gpu.queue.present(frame);
    }
    // The third image that came late: presenting stops with it in hand, and it is still drawn and
    // handed back.
    let frame = chain.frame().expect("an image");
    let stopped = Instant::now();
    chain.stop_presenting(stopped);
    let view = frame.texture.create_view(&Default::default());
    compose(&gpu, &mut compositor, &view, (340, 212));
    gpu.queue.present(frame);
    assert!(!chain.presents(), "it presents no more");
    assert_eq!(
        chain.withheld(),
        Some(stopped + PAUSED),
        "it asks again after a while"
    );
    // The resize goes on, and the desk composes off screen, for the router and the captures.
    for size in [(350, 218), (360, 224)] {
        chain.fit(size);
        assert!(!chain.presents());
        let target = Target::new(&gpu.device, size, gpu.format);
        compose(&gpu, &mut compositor, &target.view, size);
    }
    // The window shows again: it presents again, at the size the resize ended at.
    chain.resume();
    assert!(chain.presents());
    assert_eq!(chain.withheld(), None);
    let frame = chain.frame().expect("an image once shown again");
    assert_eq!((frame.texture.width(), frame.texture.height()), (360, 224));
    let view = frame.texture.create_view(&Default::default());
    compose(&gpu, &mut compositor, &view, (360, 224));
    gpu.queue.present(frame);
}

#[test]
fn a_window_without_a_surface_has_nothing_to_stop() {
    let Some(gpu) = Gpu::on(&instance(), None, (64, 48), Adapter::Any, |_| {})
        .map_err(|e| eprintln!("a_window_without_a_surface_has_nothing_to_stop: skipped, {e}"))
        .ok()
    else {
        return;
    };
    // Headless: no swapchain for the render thread, which draws off screen (#249).
    assert!(gpu.headless);
    assert!(
        gpu.swapchain.is_none(),
        "no look to wake for, nothing to stop"
    );
}

#[test]
fn a_window_presents_again_on_the_device_made_after_one_is_lost() {
    let test = "a_window_presents_again_on_the_device_made_after_one_is_lost";
    let (layer, size) = (layer(), (320, 200));
    let Some(mut gpu) = on(test, &instance(), &layer, size) else {
        return;
    };
    let mut compositor = Compositor::new(&gpu.device, &gpu.queue, gpu.format);
    let mut chain = gpu.swapchain.take().expect("a layer's swapchain");
    let frame = chain.frame().expect("an image");
    let view = frame.texture.create_view(&Default::default());
    compose(&gpu, &mut compositor, &view, size);
    gpu.queue.present(frame);

    gpu.device.destroy();
    let _ = faults::wait(&gpu.device, None);
    assert!(gpu.health.lost().is_some());
    for _ in 0..2 {
        assert!(chain.frame().is_none(), "a lost device hands out no image");
    }
    // As the window does (`recover.rs`): the swapchain goes before another is made, on the instance
    // of the device that was lost.
    let instance = gpu.instance.clone();
    drop(chain);
    drop(gpu);

    let Some(mut gpu) = on(test, &instance, &layer, size) else {
        return;
    };
    compositor.remake(&gpu.device, &gpu.queue, gpu.format);
    let mut chain = gpu.swapchain.take().expect("a layer's swapchain");
    for _ in 0..3 {
        let frame = chain.frame().expect("an image of the new device");
        let view = frame.texture.create_view(&Default::default());
        compose(&gpu, &mut compositor, &view, size);
        gpu.queue.present(frame);
    }
    assert_eq!((gpu.health.faults(), gpu.health.lost()), (0, None));
}

/// Have the GPU copy for a while (a tenth of a second on an M4 Max), in parts, so that what else it
/// draws comes between them: the last part, to wait for.
fn busy(gpu: &Gpu) -> wgpu::SubmissionIndex {
    let size = wgpu::Extent3d {
        width: 4096,
        height: 4096,
        depth_or_array_layers: 1,
    };
    let texture = || {
        gpu.device.create_texture(&wgpu::TextureDescriptor {
            label: Some("busy"),
            size,
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba8Unorm,
            usage: wgpu::TextureUsages::COPY_SRC | wgpu::TextureUsages::COPY_DST,
            view_formats: &[],
        })
    };
    let (a, b) = (texture(), texture());
    let part = || {
        let mut encoder = gpu.device.create_command_encoder(&Default::default());
        for (from, to) in [(&a, &b), (&b, &a)].into_iter().cycle().take(20) {
            encoder.copy_texture_to_texture(from.as_image_copy(), to.as_image_copy(), size);
        }
        gpu.queue.submit([encoder.finish()])
    };
    let last = part();
    (1..20).fold(last, |_, _| part())
}

/// wgpu keeps a lock for as long as it waits, and a present needs that lock to itself.
#[test]
fn a_frame_is_presented_while_another_thread_waits_for_the_gpu() {
    let test = "a_frame_is_presented_while_another_thread_waits_for_the_gpu";
    let (layer, size) = (layer(), (320, 200));
    let Some(mut gpu) = on(test, &instance(), &layer, size) else {
        return;
    };
    let mut compositor = Compositor::new(&gpu.device, &gpu.queue, gpu.format);
    let mut chain = gpu.swapchain.take().expect("a layer's swapchain");
    // When the frame was presented, and when the wait ended.
    let mut turn = || {
        let (last, device) = (busy(&gpu), gpu.device.clone());
        let started = Instant::now();
        let (begins, began) = mpsc::channel();
        let waiting = std::thread::spawn(move || {
            let _ = begins.send(());
            let waited = faults::wait(&device, Some(last));
            (waited, started.elapsed())
        });
        began.recv().expect("the thread runs");
        std::thread::sleep(Duration::from_millis(5));
        let frame = chain.frame().expect("an image");
        let view = frame.texture.create_view(&Default::default());
        compositor.invalidate();
        compositor.render(&Scene::new(size.0, size.1), &view, size);
        gpu.queue.present(frame);
        let presented = started.elapsed();
        let (waited, ended) = waiting.join().expect("the wait ends");
        assert_eq!(waited, Ok(()));
        (presented, ended)
    };
    // A busy machine may keep this thread from presenting for that long once, not every time.
    let mut turns = Vec::new();
    for _ in 0..3 {
        let (presented, ended) = turn();
        if presented * 2 < ended {
            return;
        }
        turns.push((presented, ended));
    }
    panic!("each frame was presented only as the wait ended: {turns:?}");
}
