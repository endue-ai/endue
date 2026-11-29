//! What the compositor knows of the surfaces once the window's device was lost and another made
//! (#896, ADR 0415): every surface is there with no picture yet, nothing held aside on the lost
//! device is ever shown, and a surface's next paint, of any size, is its picture.

use desk_compositor::headless::{Headless, headless_device, upload_rgba};
use desk_compositor::{Compositor, Rect, Source};
use desk_surface::generated::{
    SurfaceAttach, SurfaceAttachType, SurfaceFormat, SurfaceIoSurfaceHandle,
    SurfaceIoSurfaceHandleKind, SurfacePixelRect, SurfaceReleaseWhen, SurfaceTexture,
    SurfaceTextureHandle,
};

use super::super::window::Paned;
use super::super::{Composed, Shared};
use crate::compositor_window::PAGE as DESK;
use crate::compositor_window::draw::anchor::Anchor;
use crate::web_host::SurfaceSink;

const PAGE: &str = "window:endue.terminal";
const APP: &str = "app:endue.terminal";
const FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Rgba8Unorm;

fn gpu() -> Option<Headless> {
    match headless_device() {
        Ok(gpu) => Some(gpu),
        Err(why) if std::env::var_os("DESK_COMPOSITOR_REQUIRE_GPU").is_some() => {
            panic!("no GPU: {why} (DESK_COMPOSITOR_REQUIRE_GPU is set)")
        }
        Err(why) => {
            eprintln!("composed::lost: skipped, {why}");
            None
        }
    }
}

/// `surface` paints `size` pixels from `gpu`, one pixel of it as its damage.
fn paint(sink: &Shared, gpu: &Headless, surface: &str, size: (u32, u32)) -> u64 {
    let rgba = [40u8, 80, 120, 255].repeat((size.0 * size.1) as usize);
    let texture = upload_rgba(&gpu.device, &gpu.queue, size, &rgba);
    let attach = SurfaceAttach {
        r#type: SurfaceAttachType::Attach,
        surface: surface.into(),
        frame: 1,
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
        release: SurfaceReleaseWhen::AfterCopy,
        fence_fd_index: None,
    };
    let done = sink.attach(&attach, Source::Imported(&texture));
    done.expect("a paint on the device in use").copied_px
}

/// The size of `surface`'s picture, as the next scene draws it.
fn picture(composed: &Composed, surface: &str) -> Option<(u32, u32)> {
    composed.frames.size(composed.texture_of(surface)?)
}

/// The Terminal's window, whose frame at 1280×840 leaves its app 1276×766.
fn terminal() -> Paned {
    Paned {
        page: PAGE.into(),
        placed: Rect::new(100.0, 100.0, 600.0, 400.0),
        laid: (600.0, 400.0),
        corner: Anchor::default(),
        panes: vec![(APP.into(), Rect::new(1.0, 36.0, 598.0, 363.0))],
    }
}

#[test]
fn nothing_held_aside_on_a_lost_device_is_shown_and_the_next_paint_is_the_picture() {
    let Some(first) = gpu() else { return };
    let compositor = Compositor::new(&first.device, &first.queue, FORMAT);
    let sink = Shared::new(compositor);
    sink.lock().render_thread_draws();
    // A desk at rest, then a resize under way: the desk's page, the window's page and its app each
    // have a picture of the next size aside, and a texture retired.
    paint(&sink, &first, DESK, (2880, 1800));
    sink.lock().page_laid((2880, 1800));
    paint(&sink, &first, PAGE, (1200, 800));
    sink.lock().pages_wait(&[terminal()], 2.0);
    sink.lock().panes_drawn(&[(APP.into(), (1196, 726))]);
    paint(&sink, &first, APP, (1196, 726));
    sink.lock().handed(4);
    paint(&sink, &first, DESK, (3200, 2000));
    paint(&sink, &first, PAGE, (1280, 840));
    paint(&sink, &first, APP, (1276, 766));
    {
        let composed = sink.lock();
        assert_eq!(picture(&composed, DESK), Some((2880, 1800)));
        assert_eq!(picture(&composed, PAGE), Some((1200, 800)));
        assert_eq!(picture(&composed, APP), Some((1196, 726)));
    }

    let Some(second) = gpu() else { return };
    sink.lock().drawn();
    sink.lock().remade(&second.device, &second.queue, FORMAT);
    {
        let mut composed = sink.lock();
        assert!(composed.dirty, "the scene is laid out again");
        for surface in [DESK, PAGE, APP] {
            assert!(composed.texture_of(surface).is_some(), "{surface} is there");
            assert_eq!(picture(&composed, surface), None, "{surface}");
        }
        assert_eq!(composed.compositor.textures_resident(), 0);
        assert_eq!(*composed.compositor.device(), second.device);
        // What waited aside went with its device.
        assert!(!composed.page_laid((3200, 2000)));
        assert!(!composed.pages_wait(&[terminal()], 2.0));
        assert!(!composed.panes_drawn(&[(APP.into(), (1276, 766))]));
        for surface in [DESK, PAGE, APP] {
            assert_eq!(picture(&composed, surface), None, "{surface}");
        }
        composed.handed(5);
        composed.retire_drawn(6);
    }

    for (surface, size) in [(DESK, (3300, 2050)), (PAGE, (1300, 850)), (APP, (900, 500))] {
        sink.lock().drawn();
        let copied = paint(&sink, &second, surface, size);
        assert_eq!(copied, u64::from(size.0 * size.1), "{surface}: whole");
        let composed = sink.lock();
        assert_eq!(picture(&composed, surface), Some(size), "{surface}");
        assert!(composed.dirty, "{surface}: the scene is laid out with it");
    }
}
