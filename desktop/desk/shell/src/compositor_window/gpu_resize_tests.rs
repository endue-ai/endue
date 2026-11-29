//! A window's surface is of the size its frames are drawn at, or hands out no image (#896). Once
//! wgpu refused a configure, it says of each image that it is of the size it refused, whatever size
//! it is of. It refuses one while another thread submits, as pages that paint do: it waits for the
//! GPU to have nothing left to do, and finds that it has.

use std::sync::atomic::{AtomicBool, Ordering};

use desk_compositor::headless::upload_rgba;
use desk_compositor::{Compositor, Scene, Source};
use desk_surface::generated::{
    SurfaceAttach, SurfaceAttachType, SurfaceFormat, SurfaceIoSurfaceHandle,
    SurfaceIoSurfaceHandleKind, SurfaceReleaseWhen, SurfaceTexture, SurfaceTextureHandle,
};

use super::super::instance;
use super::{compose, layer, on};
use crate::compositor_window::composed::Shared;
use crate::compositor_window::render_thread::present;
use crate::frame_trace::Timed;
use crate::web_host::SurfaceSink;

/// The side of a page's picture.
const SIDE: u32 = 2048;

#[test]
fn a_window_of_a_size_the_gpu_refuses_hands_out_no_image_until_one_it_takes() {
    let (layer, size) = (layer(), (320, 200));
    let Some(mut gpu) = on("a_size_the_gpu_refuses", &instance(), &layer, size) else {
        return;
    };
    let mut compositor = Compositor::new(&gpu.device, &gpu.queue, gpu.format);
    let mut chain = gpu.swapchain.take().expect("a layer's swapchain");
    let wide = gpu.device.limits().max_texture_dimension_2d + 1;
    for _ in 0..2 {
        chain.fit((wide, 200));
        assert!(chain.frame().is_none(), "the surface is of another size");
        assert!(chain.withheld().is_some(), "it is asked for again");
    }
    for size in [(330, 206), (340, 212)] {
        chain.fit(size);
        let frame = chain.frame().expect("an image of a size the GPU takes");
        assert_eq!((frame.texture.width(), frame.texture.height()), size);
        let view = frame.texture.create_view(&Default::default());
        compose(&gpu, &mut compositor, &view, size);
        gpu.queue.present(frame);
        assert_eq!(chain.withheld(), None);
    }
    assert_eq!(gpu.health.faults(), 0, "a refused size is its own answer");
}

/// Frame `frame` of `surface`, all of it new.
fn whole(surface: &str, frame: u64) -> SurfaceAttach {
    SurfaceAttach {
        r#type: SurfaceAttachType::Attach,
        surface: surface.into(),
        frame,
        texture: SurfaceTexture {
            id: 3,
            generation: 1,
            width: u64::from(SIDE),
            height: u64::from(SIDE),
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

/// Ends the pages as it goes, whatever came of the test.
struct Stop<'a>(&'a AtomicBool);

impl Drop for Stop<'_> {
    fn drop(&mut self) {
        self.0.store(true, Ordering::Relaxed);
    }
}

#[test]
fn a_window_resized_while_pages_paint_shows_every_size() {
    let (layer, mut size) = (layer(), (320, 200));
    let Some(mut gpu) = on("resized_while_pages_paint", &instance(), &layer, size) else {
        return;
    };
    let shared = Shared::new(Compositor::new(&gpu.device, &gpu.queue, gpu.format));
    let mut chain = gpu.swapchain.take().expect("a layer's swapchain");
    let pixels = [0, 0, 255, 255].repeat((SIDE * SIDE) as usize);
    let picture = upload_rgba(&gpu.device, &gpu.queue, (SIDE, SIDE), &pixels);
    let stop = AtomicBool::new(false);
    let (shared, picture, stop) = (&shared, &picture, &stop);
    let shown = std::thread::scope(|threads| {
        let _stop = Stop(stop);
        // Two pages that paint with no rest, so that the GPU has none: however often the surface is
        // asked to be of a size, one of them submits a copy meanwhile.
        for page in ["one", "two"] {
            threads.spawn(move || {
                let mut frame = 0;
                while !stop.load(Ordering::Relaxed) {
                    frame += 1;
                    let done = shared.attach(&whole(page, frame), Source::Imported(picture));
                    assert!(done.is_ok(), "{done:?}");
                }
            });
        }
        let sizes = (1..=100).filter(|n| {
            size = (size.0 + 2, size.1 + 1);
            let scene = Scene::new(size.0, size.1);
            let timed = Timed::begin(|| true);
            present(shared, &gpu.queue, &mut chain, &scene, timed, *n).0
        });
        sizes.count()
    });
    assert_eq!((shown, gpu.health.faults()), (100, 0), "each size is shown");
}
