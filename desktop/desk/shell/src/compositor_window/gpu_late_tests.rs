//! A window whose images come late (#155) presents nothing for a while, and the log says so (#917).

use std::time::{Duration, Instant};

use desk_bridge::LogLevel;
use desk_compositor::{Compositor, Scene};
use objc2::rc::Retained;
use objc2::runtime::AnyObject;
use objc2::{AnyThread, define_class, msg_send};
use objc2_quartz_core::CAMetalLayer;

use super::super::instance;
use super::on;
use crate::compositor_window::composed::Shared;
use crate::compositor_window::render_thread::{Handed, RenderThread, Target};
use crate::frame_trace::Timed;
use crate::reported;
use crate::web_host::frames::interval;

define_class!(
    // SAFETY: `CAMetalLayer` asks nothing of a subclass, and this one has no `Drop`.
    /// A layer that hands out each image later than a window that can present does.
    #[unsafe(super(CAMetalLayer))]
    #[name = "EndueDeskTestsLateLayer"]
    struct LateLayer;

    impl LateLayer {
        #[allow(unsafe_code)]
        #[unsafe(method(nextDrawable))]
        fn next_drawable(&self) -> *mut AnyObject {
            std::thread::sleep(Duration::from_millis(300));
            // SAFETY: the method this one overrides, as `CAMetalLayer` declares it.
            unsafe { msg_send![super(self), nextDrawable] }
        }
    }
);

#[test]
#[allow(unsafe_code)]
fn a_window_that_cannot_present_is_in_the_log() {
    let test = "a_window_that_cannot_present_is_in_the_log";
    reported::start();
    // SAFETY: `init` is `CAMetalLayer`'s own.
    let late: Retained<LateLayer> = unsafe { msg_send![LateLayer::alloc(), init] };
    // SAFETY: every layer is an object.
    let layer = unsafe { Retained::cast_unchecked::<AnyObject>(late) };
    let size = (320, 200);
    let Some(mut gpu) = on(test, &instance(), &layer, size) else {
        return;
    };
    let shared = Shared::new(Compositor::new(&gpu.device, &gpu.queue, gpu.format));
    let chain = gpu.swapchain.take().expect("a layer's swapchain");
    let render = RenderThread::start(Target::Window(Box::new(chain)), shared, interval(60));
    for n in 1..=3 {
        assert!(render.state().presenting, "before frame {n}");
        render.hand(Handed {
            scene: Some(Scene::new(size.0, size.1)),
            slot: Instant::now(),
            timed: Timed::begin(|| true),
            n,
        });
        let handed = Instant::now();
        while render.state().drawn < n {
            assert!(handed.elapsed() < Duration::from_secs(10), "frame {n}");
            std::thread::sleep(Duration::from_millis(10));
        }
    }
    assert!(!render.state().presenting);
    let said = reported::lines("compositor", "the window cannot present");
    assert_eq!(said.len(), 1, "{said:?}");
    assert_eq!(said[0].level, LogLevel::Warn);
}
