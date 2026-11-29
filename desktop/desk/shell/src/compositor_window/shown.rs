//! When each frame reached the display, and when the display refreshed, for the frame trace (#898,
//! #899; ADR 0417, ADR 0418). On macOS, in a window that presents, while a trace runs:
//!
//! - `shown { n, at }`: the display showed frame `n` at `at`, as Metal says it
//!   (`MTLDrawable.presentedTime`); `at` is null for a frame it never showed.
//! - `refresh { at, next }`: the display refreshed at `at`, and its next refresh is at `next`, as a
//!   display link from the window's view says them. The link decides nothing.
//!
//! Both times are the trace's own milliseconds. wgpu hands out no drawable, so Metal is asked for
//! one the moment wgpu takes it from the window's layer (`asking`).

#[cfg(all(test, target_os = "macos"))]
pub use mac::follow;
#[cfg(target_os = "macos")]
pub use mac::{next, refreshes, watch};

#[cfg(not(target_os = "macos"))]
mod other {
    /// The next image asked of the window is for frame `n`.
    pub fn next(_n: u64) {}

    /// Hear when the frames `surface` presents are shown.
    pub fn watch(_surface: &wgpu::Surface<'_>) {}

    /// Hear when the display `window` is on refreshes.
    pub fn refreshes(_window: &winit::window::Window) {}
}

#[cfg(not(target_os = "macos"))]
pub use other::{next, refreshes, watch};

#[cfg(target_os = "macos")]
#[allow(unsafe_code)]
mod mac {
    use std::ffi::CString;
    use std::ptr::NonNull;
    use std::sync::OnceLock;
    use std::sync::atomic::{AtomicU64, Ordering};

    use block2::RcBlock;
    use objc2::rc::Retained;
    use objc2::runtime::{
        AnyClass, AnyObject, ClassBuilder, NSObject, NSObjectProtocol, ProtocolObject, Sel,
    };
    use objc2::{ClassType, define_class, msg_send, sel};
    use objc2_foundation::{NSRunLoop, NSRunLoopCommonModes};
    use objc2_metal::MTLDrawable;
    use objc2_quartz_core::{CACurrentMediaTime, CADisplayLink, CAMetalDrawable, CAMetalLayer};
    use serde_json::json;
    use winit::window::Window;

    use crate::frame_trace;

    /// The frame the next image is for.
    static NEXT: AtomicU64 = AtomicU64::new(0);

    /// `seconds` of the host's clock, which Metal and display links count on, in the trace's
    /// milliseconds.
    fn traced(seconds: f64) -> Option<f64> {
        static APART: OnceLock<Option<f64>> = OnceLock::new();
        let apart = *APART.get_or_init(|| Some(frame_trace::now()? - CACurrentMediaTime() * 1e3));
        Some(seconds * 1e3 + apart?)
    }

    /// What a class of layers that ask starts its name with, before the class it is made from.
    const ASKING: &str = "EndueDeskShown";

    fn asks(class: &AnyClass) -> bool {
        class.name().to_bytes().starts_with(ASKING.as_bytes())
    }

    /// A class of layers that are as `class`'s, but ask Metal when each image they hand out is
    /// shown. The window's layer is of a class of its own (`raw-window-metal`'s, which follows the
    /// view's size), so the class is made from the one the layer has.
    fn asking(class: &AnyClass) -> Option<&'static AnyClass> {
        let name = CString::new(format!("{ASKING}{}", class.name().to_str().ok()?)).ok()?;
        if let Some(made) = AnyClass::get(&name) {
            return Some(made);
        }
        let mut made = ClassBuilder::new(&name, class)?;
        let next = next_drawable as extern "C-unwind" fn(_, _) -> _;
        // SAFETY: `nextDrawable` takes nothing and answers an object, or nil, that is not the
        // caller's to release: what it answers here is what the class it is made from answers.
        unsafe { made.add_method(sel!(nextDrawable), next) };
        Some(made.register())
    }

    extern "C-unwind" fn next_drawable(layer: &CAMetalLayer, _: Sel) -> *mut AnyObject {
        // A layer whose values are observed is of a further class: the one made here is above it.
        let object: &AnyObject = layer;
        let mut class = object.class();
        while !asks(class) {
            let Some(above) = class.superclass() else {
                return std::ptr::null_mut();
            };
            class = above;
        }
        let Some(before) = class.superclass() else {
            return std::ptr::null_mut();
        };
        // SAFETY: the method this one overrides, as `CAMetalLayer` declares it.
        let next: *mut AnyObject = unsafe { msg_send![super(layer, before), nextDrawable] };
        // SAFETY: a layer's image is a `CAMetalDrawable`, alive until the caller's pool drains.
        let drawable = next.cast::<ProtocolObject<dyn CAMetalDrawable>>();
        if let Some(drawable) = unsafe { drawable.as_ref() } {
            ask(drawable);
        }
        next
    }

    /// Have Metal say when `drawable`, the next frame's, is shown.
    fn ask(drawable: &ProtocolObject<dyn CAMetalDrawable>) {
        let n = NEXT.load(Ordering::Relaxed);
        let shown = RcBlock::new(move |drawable: NonNull<ProtocolObject<dyn MTLDrawable>>| {
            // SAFETY: Metal calls the block with the drawable it was added to, alive meanwhile.
            let seconds = unsafe { drawable.as_ref() }.presentedTime();
            let at = (seconds > 0.0).then(|| traced(seconds)).flatten();
            frame_trace::line("shown", json!({ "n": n, "at": at }));
        });
        // SAFETY: the block is a live one; Metal keeps a copy of its own.
        unsafe { drawable.addPresentedHandler(RcBlock::as_ptr(&shown)) };
    }

    /// The next image asked of the window is for frame `n`.
    pub fn next(n: u64) {
        NEXT.store(n, Ordering::Relaxed);
    }

    /// Hear when the frames `surface` presents are shown, if a trace runs.
    pub fn watch(surface: &wgpu::Surface<'_>) {
        if frame_trace::on() {
            follow(surface);
        }
    }

    /// Have the layer of `surface` ask when its images are shown.
    pub fn follow(surface: &wgpu::Surface<'_>) {
        // SAFETY: the surface is only read, its layer's class aside, and not destroyed.
        let Some(hal) = (unsafe { surface.as_hal::<wgpu::hal::api::Metal>() }) else {
            return;
        };
        let layer = hal.render_layer().lock();
        let object: &AnyObject = &layer;
        let class = object.class();
        if let Some(made) = (!asks(class)).then(|| asking(class)).flatten() {
            // SAFETY: the new class is a subclass of the object's own with no variables, so of the
            // same size, and its one method answers as the one it overrides. Nothing else gives the
            // desk's layer a class, and it draws nothing yet.
            unsafe { AnyObject::set_class(object, made) };
        }
    }

    define_class!(
        // SAFETY: `NSObject` asks nothing of a subclass, and this one has nothing to drop.
        /// What a display link tells.
        #[unsafe(super(NSObject))]
        #[name = "EndueDeskRefreshes"]
        struct Refreshes;

        unsafe impl NSObjectProtocol for Refreshes {}

        impl Refreshes {
            #[unsafe(method(refresh:))]
            fn refresh(&self, link: &CADisplayLink) {
                let (at, next) = (traced(link.timestamp()), traced(link.targetTimestamp()));
                frame_trace::line("refresh", json!({ "at": at, "next": next }));
            }
        }
    );

    /// A display link, on its way to the thread it runs on.
    struct Link(Retained<CADisplayLink>);

    // SAFETY: the link is made on the main thread and then used by one other, which alone has it.
    unsafe impl Send for Link {}

    /// Hear when the display `window` is on refreshes, if a trace runs: on a thread of its own, so
    /// the main thread wakes no more for it. macOS 13 has no display link for a view.
    pub fn refreshes(window: &Window) {
        let view = crate::float::mac::ns_window(window).and_then(|ns| ns.contentView());
        let Some(view) = view.filter(|_| frame_trace::on()) else {
            return;
        };
        let made = sel!(displayLinkWithTarget:selector:);
        if !view.respondsToSelector(made) {
            return;
        }
        // SAFETY: `new` is `NSObject`'s, and `Refreshes` has no variables.
        let target: Retained<Refreshes> = unsafe { msg_send![Refreshes::class(), new] };
        // SAFETY: `refresh:` is a method of `Refreshes` that takes the link.
        let link = Link(unsafe { view.displayLinkWithTarget_selector(&target, sel!(refresh:)) });
        let run = move || {
            let link = link;
            let here = NSRunLoop::currentRunLoop();
            // SAFETY: this thread's own run loop, in the modes every run loop has.
            unsafe { link.0.addToRunLoop_forMode(&here, NSRunLoopCommonModes) };
            here.run();
        };
        let named = std::thread::Builder::new().name("desk-refreshes".to_owned());
        if let Err(why) = named.spawn(run) {
            eprintln!("endue: the trace says no refreshes: {why}");
        }
    }
}
