//! The island's shape (ADR 0846): over the menu bar's strip, nothing behind its page, and its two
//! lower corners rounded, so that it hangs from the top of the display as a notch does. A browser
//! in a window of its own is never see-through, so the page cannot draw the shape: it paints its
//! whole window black and macOS shows the window through a mask. The mask is also what grows and
//! shrinks: the window takes a size at once, since a browser laid out anew at every frame would
//! tremble, and the system moves the mask's edge over what is already drawn. An edge that goes out
//! goes by a spring, a little past and back, as one shape that swells (ADR 0873); one that comes in
//! eases in. Elsewhere the island is that black rectangle and takes each size at once.

use winit::window::Window;

/// How round the lower corners are at most, in points.
#[cfg(any(target_os = "macos", test))]
const ROUNDEST: f64 = 28.0;

/// A width and a height, in points.
pub type Size = (f64, f64);

/// The spring an edge goes out by, for a mass of 1 in [`PACE`] ms: about 2% past and back, and still
/// by the end. The page's `linear()` curve for its strip (`apps/eris/ui/hud.css`) is this spring.
#[cfg(any(target_os = "macos", test))]
const STIFFNESS: f64 = 420.0;
#[cfg(any(target_os = "macos", test))]
const DAMPING: f64 = 32.0;
#[cfg(any(target_os = "macos", test))]
const PACE: f64 = 400.0;

/// How much more room an edge that goes out needs, as a share of how far it goes: the spring's
/// 2% past and a little to spare.
const PAST: f64 = 0.03;

/// How long an edge that comes in waits for the page, in seconds. What the page draws reaches the
/// display two or three frames after the mask moves, and an edge that comes in goes fastest at first:
/// without the wait it cut her and the dots off for those frames.
#[cfg(target_os = "macos")]
const WAIT: f64 = 0.035;

/// How round the lower corners of an island `tall` are: a half circle at rest, no more than
/// [`ROUNDEST`] come down.
#[cfg(any(target_os = "macos", test))]
fn radius(tall: f64) -> f64 {
    if tall.is_finite() {
        (tall / 2.0).clamp(0.0, ROUNDEST)
    } else {
        0.0
    }
}

/// The window an island needs while it goes from one size to the other: room for both, and on a
/// side that grows a little more, for the spring to go past and back.
pub fn room(from: Size, to: Size) -> Size {
    (reach(from.0, to.0), reach(from.1, to.1))
}

/// How far one side of the island reaches while it goes from `from` to `to`, in whole points.
fn reach(from: f64, to: f64) -> f64 {
    if to > from {
        (to + (to - from) * PAST).ceil()
    } else {
        from.max(to)
    }
}

/// The stiffness and damping of the spring an edge goes out by in `ms`: the same spring as at
/// [`PACE`], scaled so that it takes the theme's time and goes past by as much.
#[cfg(any(target_os = "macos", test))]
fn spring(ms: f64) -> (f64, f64) {
    let pace = if ms > 0.0 { PACE / ms } else { 1.0 };
    (STIFFNESS * pace * pace, DAMPING * pace)
}

/// Once, for a new window: it stands over the menu bar and shows what is behind it wherever its
/// page is masked away. Call on the main thread.
pub fn hang(window: &Window) {
    #[cfg(target_os = "macos")]
    mac::hang(window);
    let _ = window;
}

/// How large the island shows now, in the middle of a change too; nothing before its first size and
/// where no shape is drawn.
pub fn shown(window: &Window) -> Option<Size> {
    #[cfg(target_os = "macos")]
    return mac::shown(window);
    #[cfg(not(target_os = "macos"))]
    {
        let _ = window;
        None
    }
}

/// Show an island of `size` in a window as large. Call on the main thread.
pub fn set(window: &Window, size: Size) {
    #[cfg(target_os = "macos")]
    mac::set(window, size);
    let _ = (window, size);
}

/// Take the island in a window as large as [`room`] says from one size to the other in `ms`, and
/// say when it is there. Call on the main thread, where a shape is [`shown`].
pub fn go(window: &Window, from: Size, to: Size, ms: f64, there: impl Fn() + 'static) {
    #[cfg(target_os = "macos")]
    mac::go(window, from, to, ms, there);
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (window, from, to, ms);
        there();
    }
}

/// Put the window at `at`, the top left in points on the main display, `tall` points high, as large
/// as `size`: in one step where the system has one, since two would show it in between.
pub fn frame(window: &Window, at: (f64, f64), size: Size, tall: f64) {
    #[cfg(target_os = "macos")]
    if mac::frame(window, at, size, tall) {
        return;
    }
    use winit::dpi::{LogicalPosition, LogicalSize};
    let _ = tall;
    let _ = window.request_inner_size(LogicalSize::new(size.0, size.1));
    window.set_outer_position(LogicalPosition::new(at.0, at.1));
}

#[cfg(target_os = "macos")]
mod mac {
    use block2::RcBlock;
    use objc2::Message;
    use objc2::rc::Retained;
    use objc2_app_kit::NSColor;
    use objc2_foundation::{NSNumber, NSPoint, NSRect, NSSize, NSString};
    use objc2_quartz_core::{
        CABasicAnimation, CACornerMask, CACurrentMediaTime, CALayer, CAMediaTiming,
        CAMediaTimingFunction, CASpringAnimation, CATransaction, kCAFillModeBackwards,
    };
    use winit::window::Window;

    use super::{Size, WAIT, radius, room, spring};
    use crate::float::mac::{ns_window, over_menu_bar};

    pub fn hang(window: &Window) {
        over_menu_bar(window);
        let Some(ns_window) = ns_window(window) else {
            return;
        };
        ns_window.setOpaque(false);
        ns_window.setBackgroundColor(Some(&NSColor::clearColor()));
        // A shadow would follow the masked shape and darken the menu bar beside it.
        ns_window.setHasShadow(false);
    }

    pub fn frame(window: &Window, at: (f64, f64), size: Size, tall: f64) -> bool {
        let Some(ns_window) = ns_window(window) else {
            return false;
        };
        // AppKit counts upwards from the bottom of the main display.
        let from = NSPoint::new(at.0, tall - at.1 - size.1);
        let frame = NSRect::new(from, NSSize::new(size.0, size.1));
        ns_window.setFrame_display(frame, true);
        true
    }

    /// The layer the window's content is drawn in.
    fn content(window: &Window) -> Option<Retained<CALayer>> {
        let view = ns_window(window)?.contentView()?;
        view.setWantsLayer(true);
        view.layer()
    }

    #[allow(unsafe_code)]
    pub fn shown(window: &Window) -> Option<Size> {
        let mask = content(window)?.mask()?;
        // SAFETY: a copy of the layer as it shows now, read at once on the main thread.
        let now = unsafe { mask.presentationLayer() }.unwrap_or(mask);
        let size = now.bounds().size;
        Some((size.width, size.height))
    }

    fn bounds(size: Size) -> NSRect {
        NSRect::new(NSPoint::new(0.0, 0.0), NSSize::new(size.0, size.1))
    }

    /// The island's mask at `size`, hung from the middle of the top of a window as large as `room`.
    #[allow(unsafe_code)]
    fn hung(window: &Window, size: Size, room: Size) -> Option<Retained<CALayer>> {
        let layer = content(window)?;
        let mask = layer.mask().unwrap_or_else(|| {
            let mask = CALayer::new();
            mask.setBackgroundColor(Some(&NSColor::blackColor().CGColor()));
            // SAFETY: a layer of its own, in no other layer.
            unsafe { layer.setMask(Some(&mask)) };
            mask
        });
        let down = y_grows_down(&layer);
        mask.removeAllAnimations();
        mask.setAnchorPoint(NSPoint::new(0.5, if down { 0.0 } else { 1.0 }));
        mask.setPosition(NSPoint::new(room.0 / 2.0, if down { 0.0 } else { room.1 }));
        mask.setBounds(bounds(size));
        mask.setCornerRadius(radius(size.1));
        mask.setMaskedCorners(lower(down));
        Some(mask)
    }

    pub fn set(window: &Window, size: Size) {
        CATransaction::begin();
        CATransaction::setDisableActions(true);
        hung(window, size, size);
        CATransaction::commit();
    }

    #[allow(unsafe_code)]
    pub fn go(window: &Window, from: Size, to: Size, ms: f64, there: impl Fn() + 'static) {
        CATransaction::begin();
        CATransaction::setDisableActions(true);
        let there = RcBlock::new(there);
        // SAFETY: the block takes nothing and is called once, on this thread's run loop.
        unsafe { CATransaction::setCompletionBlock(Some(&there)) };
        if let Some(mask) = hung(window, to, room(from, to)) {
            let wider = to.0 > from.0;
            let taller = to.1 > from.1;
            // Each side on its own: wider and lower at once, the width springs out while the height
            // eases in.
            let sides = [
                ("bounds.size.width", from.0, wider),
                ("bounds.size.height", from.1, taller),
                ("cornerRadius", radius(from.1), taller),
            ];
            for (property, start, out) in sides {
                let change = animation(property, out, ms);
                // SAFETY: each starting value is a number, as each property it names is.
                unsafe { change.setFromValue(Some(&NSNumber::new_f64(start))) };
                mask.addAnimation_forKey(&change, Some(&NSString::from_str(property)));
            }
        }
        CATransaction::commit();
    }

    /// `property` going to what it is now in `ms`: by the spring where it goes `out`, a little past
    /// and back; else after [`WAIT`], fast at first and slow at the end, by the desk's own easing
    /// (`--desk-easing`), which the page moves what it draws with.
    #[allow(unsafe_code)]
    fn animation(property: &str, out: bool, ms: f64) -> Retained<CABasicAnimation> {
        let path = NSString::from_str(property);
        let animation = if out {
            let swell = CASpringAnimation::animationWithKeyPath(Some(&path));
            let (stiffness, damping) = spring(ms);
            swell.setMass(1.0);
            swell.setStiffness(stiffness);
            swell.setDamping(damping);
            Retained::into_super(swell)
        } else {
            let ease = CABasicAnimation::animationWithKeyPath(Some(&path));
            let easing = CAMediaTimingFunction::functionWithControlPoints(0.22, 1.0, 0.36, 1.0);
            ease.setTimingFunction(Some(&easing));
            ease.setBeginTime(CACurrentMediaTime() + WAIT);
            // SAFETY: a constant of the system's, set before the program starts.
            ease.setFillMode(unsafe { kCAFillModeBackwards });
            ease
        };
        animation.setDuration(ms / 1000.0);
        animation
    }

    /// The two corners at the bottom of a layer on the display. A layer's y grows upwards on
    /// macOS, so they are the ones at its least y, unless its geometry is flipped.
    fn lower(y_grows_down: bool) -> CACornerMask {
        if y_grows_down {
            CACornerMask::LayerMinXMaxYCorner | CACornerMask::LayerMaxXMaxYCorner
        } else {
            CACornerMask::LayerMinXMinYCorner | CACornerMask::LayerMaxXMinYCorner
        }
    }

    /// Whether `layer`'s y grows downwards on the display: each flipped layer from it up to the
    /// window's turns it and all inside it over once.
    fn y_grows_down(layer: &CALayer) -> bool {
        let mut down = false;
        let mut next: Option<Retained<CALayer>> = Some(layer.retain());
        while let Some(layer) = next {
            down ^= layer.isGeometryFlipped();
            next = layer.superlayer();
        }
        down
    }
}

#[cfg(test)]
mod tests {
    use super::{PAST, radius, room, spring};

    #[test]
    fn at_rest_the_lower_corners_are_a_half_circle_and_come_down_no_rounder_than_the_draft() {
        assert_eq!(radius(32.0), 16.0);
        assert_eq!(radius(24.0), 12.0);
        // Exactly where the half circle meets the most: 56 points tall.
        assert_eq!(radius(56.0), 28.0);
        assert_eq!(radius(57.0), 28.0);
        assert_eq!(radius(86.0), 28.0);
        assert_eq!(radius(400.0), 28.0);
    }

    #[test]
    fn a_height_that_is_none_rounds_nothing() {
        assert_eq!(radius(0.0), 0.0);
        assert_eq!(radius(-12.0), 0.0);
        assert_eq!(radius(f64::NAN), 0.0);
        assert_eq!(radius(f64::INFINITY), 0.0);
        assert_eq!(radius(f64::NEG_INFINITY), 0.0);
    }

    #[test]
    fn the_window_has_room_for_both_sizes_whichever_way_each_side_goes() {
        // Down from the strip for her turn: each side grows, and has 3% more of how far it goes.
        assert_eq!(room((300.0, 32.0), (540.0, 118.0)), (548.0, 121.0));
        // Back up to the strip: each side comes in, from where it was.
        assert_eq!(room((540.0, 118.0), (300.0, 32.0)), (540.0, 118.0));
        // Wider and lower at once: a turn's text gave way to a strip that says what goes on.
        assert_eq!(room((300.0, 118.0), (460.0, 32.0)), (465.0, 118.0));
        assert_eq!(room((300.0, 32.0), (300.0, 32.0)), (300.0, 32.0));
    }

    #[test]
    fn the_spring_is_the_same_spring_in_whatever_time_the_theme_gives() {
        assert_eq!(spring(400.0), (420.0, 32.0));
        assert_eq!(spring(200.0), (1680.0, 64.0));
        assert_eq!(spring(800.0), (105.0, 16.0));
        // How much it is held back stays as it is, so it goes past by as much.
        let held = |(stiffness, damping): (f64, f64)| damping / (2.0 * stiffness.sqrt());
        assert!((held(spring(150.0)) - held(spring(400.0))).abs() < 1e-9);
        // A time that is none takes the spring as it is.
        assert_eq!(spring(0.0), (420.0, 32.0));
    }

    /// Where an edge that goes from 0 to 1 by the spring in `ms` is at each millisecond.
    fn swing(ms: f64) -> Vec<f64> {
        let (stiffness, damping) = spring(ms);
        let (mut at, mut speed) = (0.0_f64, 0.0_f64);
        let step = 1e-5;
        let per_ms = 100;
        let mut path = Vec::new();
        for _ in 0..ms as usize {
            for _ in 0..per_ms {
                speed += (stiffness * (1.0 - at) - damping * speed) * step;
                at += speed * step;
            }
            path.push(at);
        }
        path
    }

    #[test]
    fn the_spring_goes_a_little_past_within_the_room_it_has_and_is_still_by_the_end() {
        for ms in [220.0, 400.0, 600.0] {
            let path = swing(ms);
            let most = path.iter().copied().fold(0.0, f64::max);
            assert!(most > 1.01, "it goes past in {ms} ms: {most}");
            assert!(most < 1.0 + PAST, "within its room in {ms} ms: {most}");
            let end = path.last().copied().unwrap_or_default();
            assert!(
                (end - 1.0).abs() < 0.002,
                "still by the end of {ms} ms: {end}"
            );
        }
    }
}
