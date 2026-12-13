//! The canvas's zoom and the middle button's pan on the compositor's input (ADR 0550). Command
//! (Windows or Super elsewhere) + wheel zooms the canvas of the desktop in front about the
//! pointer, wherever the pointer is: over a window too, and no page hears that wheel.
//!
//! The middle button pans the canvas from anywhere, over a window and its app as well, the way a
//! wheel does: each move of the mouse (`DeviceEvent::MouseMotion`, in points) moves the canvas by
//! as much, at once, and nothing is undone afterwards. While the button is held the OS holds the
//! pointer where it went down (winit's `CursorGrabMode::Locked`, asked again with every move; it
//! holds on macOS and Wayland) and the desk comes to the front, so the pointer has not moved when
//! the pan ends. The page hears no pointer move meanwhile. The router never hears that press: a
//! middle click that moved less than `CLICK` is handed on at its release, the press and then the
//! release, to what lies under the pointer (a link opened in a new tab, a paste on Linux), the
//! window there put in use as any other button's press puts it.

use std::time::Instant;

use desk_compositor::input::{Button, Input};
use desk_surface::generated::SurfaceCursorName;
use desk_surface::generated::SurfaceWheelUnit;
use desk_wm::{Offset, Point, wheel_factor};
use winit::event_loop::ActiveEventLoop;
use winit::window::CursorGrabMode;

use super::super::CompositorWindow;

/// A wheel's line in CSS pixels, as `desk_wm::wheel_pan` counts it.
const LINE: f64 = 16.0;

/// How far the mouse goes, in points, before a middle press pans rather than clicks.
const CLICK: f64 = 4.0;

/// What the middle button's pan keeps between events.
#[derive(Debug, Default)]
pub struct Zooming {
    /// The middle button is down and pans the canvas.
    middle: Option<MiddlePan>,
}

/// A pan of the middle button, from its press to its release.
#[derive(Clone, Debug, PartialEq)]
pub(super) struct MiddlePan {
    /// The desktop it pans, and its pan so far before whole device pixels: a move of less than a
    /// pixel counts toward the next.
    pub to: Option<(String, Offset)>,
    /// How far the mouse went before the pan began.
    pending: (f64, f64),
    /// The mouse went past `CLICK`: it pans, and its release is no click.
    pub started: bool,
}

impl MiddlePan {
    pub fn new() -> Self {
        MiddlePan {
            to: None,
            pending: (0.0, 0.0),
            started: false,
        }
    }

    /// The mouse moved `dx`, `dy` points over desktop `here`, panned at `pan`, at `zoom`: the
    /// pan it takes the canvas to, once it pans.
    pub fn moved(
        &mut self,
        dx: f64,
        dy: f64,
        here: &str,
        pan: Offset,
        zoom: f64,
    ) -> Option<Offset> {
        let (mut dx, mut dy) = (dx, dy);
        if !self.started {
            self.pending = (self.pending.0 + dx, self.pending.1 + dy);
            if self.pending.0.hypot(self.pending.1) < CLICK {
                return None;
            }
            self.started = true;
            (dx, dy) = self.pending;
        }
        let from = match &self.to {
            Some((desktop, to)) if desktop == here => *to,
            _ => pan,
        };
        let to = Offset::new(from.x + dx / zoom, from.y + dy / zoom);
        self.to = Some((here.to_owned(), to));
        Some(to)
    }
}

impl CompositorWindow {
    /// What the canvas's zoom and the middle button's pan make of `input`; whether they took it
    /// whole.
    pub(in super::super) fn zoom_input(&mut self, input: &Input) -> bool {
        match input {
            // The modifiers as the spread keeps them, open or not: Command (Windows or Super).
            Input::Wheel { dy, unit, .. } if self.spreading.mods.meta => {
                let dy = match unit {
                    SurfaceWheelUnit::Pixel => dy / self.window.scale_factor(),
                    SurfaceWheelUnit::Line => dy * LINE,
                    SurfaceWheelUnit::Page => dy * self.hosted.wm.screen().h,
                };
                self.gestures.panning.end();
                let outs = self.hosted.wm.zoom_by(wheel_factor(dy), self.pointer_css());
                self.wm_outs(outs, Instant::now());
                true
            }
            Input::PointerButton {
                button: Button::Middle,
                pressed: true,
            } => {
                self.gestures.panning.end();
                self.gestures.panning.zooming.middle = Some(MiddlePan::new());
                self.cursors
                    .over(&self.window, Some(SurfaceCursorName::Grabbing));
                true
            }
            // The pointer stays where the button went down: the pan reads the mouse's motion.
            Input::PointerMoved { .. } if self.gestures.panning.zooming.middle.is_some() => true,
            Input::PointerButton {
                button: Button::Middle,
                pressed: false,
            } if self.gestures.panning.zooming.middle.is_some() => {
                let clicked = !self.middle_ended();
                let (at, now) = (self.pointer_css(), Instant::now());
                if clicked {
                    self.middle_click(at, now);
                }
                // A click's release goes on to the router after its press.
                !clicked
            }
            _ => false,
        }
    }

    /// An input of the OS's, as any other; a middle press that began a pan brings the desk to the
    /// front and holds the pointer where it went down.
    pub(in super::super) fn os_input(&mut self, event_loop: &ActiveEventLoop, input: Input) {
        let middle = Input::PointerButton {
            button: Button::Middle,
            pressed: true,
        };
        let pressed = input == middle;
        self.input(event_loop, input);
        if pressed && self.gestures.panning.zooming.middle.is_some() {
            if !self.window.has_focus() {
                self.window.focus_window();
            }
            self.hold_pointer();
        }
    }

    /// The mouse moved by `dx`, `dy` points, wherever the pointer is: a middle-button pan moves
    /// the canvas by as much.
    pub fn mouse_moved(&mut self, dx: f64, dy: f64) {
        let here = self.hosted.wm.desk().here();
        let (pan, zoom) = (self.hosted.wm.desk().pan_of(&here), self.hosted.wm.zoom());
        let Some(middle) = self.gestures.panning.zooming.middle.as_mut() else {
            return;
        };
        let Some(to) = middle.moved(dx, dy, &here, pan, zoom) else {
            return;
        };
        self.hold_pointer();
        self.map_pan(to);
    }

    /// The window lost the keys: a middle-button pan ends where it is, and the pointer is free.
    pub(in super::super) fn pan_let_go(&mut self) {
        if self.gestures.panning.zooming.middle.is_some() {
            self.middle_ended();
        }
    }

    /// The middle-button pan over: the pointer free and the cursor the window manager's again.
    /// Whether it panned.
    fn middle_ended(&mut self) -> bool {
        let middle = self.gestures.panning.zooming.middle.take();
        if !crate::compositor_window::headless() {
            let _ = self.window.set_cursor_grab(CursorGrabMode::None);
        }
        self.wm_cursor(self.pointer_css());
        middle.is_some_and(|m| m.started)
    }

    /// The OS asked to hold the pointer where it is, on a desk someone sees.
    fn hold_pointer(&self) {
        if !crate::compositor_window::headless() {
            let _ = self.window.set_cursor_grab(CursorGrabMode::Locked);
        }
    }

    /// A middle click that never moved, handed on at `at`: the window under it in use, then its
    /// press to the router, which sends it where it lies.
    fn middle_click(&mut self, at: Point, now: Instant) {
        let press = Input::PointerButton {
            button: Button::Middle,
            pressed: true,
        };
        self.wm_sees_chrome();
        let outs = self.hosted.wm.press_focus(at);
        self.window_pressed(at);
        self.wm_outs(outs, now);
        let outs = self.router.handle(&self.scene, &press, now);
        self.web_pressed(&outs);
        for out in outs {
            // A cursor it asks for waits for the release's.
            let _ = self.apply_now(out);
        }
    }
}

#[cfg(test)]
#[path = "zoom_tests.rs"]
mod tests;
