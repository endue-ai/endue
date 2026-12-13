//! The canvas's zoom and the middle button's pan on the compositor's input (ADR 0550). Command
//! (Windows or Super elsewhere) + wheel zooms the canvas of the desktop in front about the
//! pointer, wherever the pointer is: over a window too, and no page hears that wheel. A press of
//! the middle button pans the canvas from anywhere, over a window and its app as well, the canvas
//! following the pointer until the release; Escape puts it back (`wm.rs`). The router never hears
//! that press: a middle click that never moved is handed on at its release, the press and then
//! the release, to what lies under the pointer (a link opened in a new tab, a paste on Linux), the
//! window there put in use as any other button's press puts it.
//!
//! While the middle button pans, the OS's pointer stays where it went down: each move of it pans
//! the canvas by how far it went and puts it back there (`Window::set_cursor_position`), so it is
//! where it was when the button comes up. Holding it with `CursorGrabMode::Locked` instead let it
//! wander on a Mac now and then (a pointer device remapped by another program, or a lock taken
//! while a button is down), which putting it back does not. Where the OS cannot put the pointer
//! anywhere (Wayland), and on a headless desk or for a check's input, the canvas follows the
//! pointer as before.

use std::time::Instant;

use desk_compositor::input::{Button, Input};
use desk_surface::generated::SurfaceWheelUnit;
use desk_wm::{Point, wheel_factor};
use winit::dpi::LogicalPosition;
use winit::event_loop::ActiveEventLoop;

use super::super::CompositorWindow;

/// A wheel's line in CSS pixels, as `desk_wm::wheel_pan` counts it.
const LINE: f64 = 16.0;

/// What the middle button's pan keeps between events.
#[derive(Debug, Default)]
pub struct Zooming {
    /// The middle button went down and pans the canvas.
    middle: bool,
    /// The pointer held where the button went down, while it is.
    held: Option<Held>,
}

/// A pan that keeps the OS's pointer where the middle button went down.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(super) struct Held {
    /// Where the pointer went down, and is put back after each move, in CSS pixels.
    pub anchor: Point,
    /// Where the pan reads the pointer: the anchor and every move since, added up.
    pub at: Point,
}

impl Held {
    pub fn new(anchor: Point) -> Self {
        Held { anchor, at: anchor }
    }

    /// The pointer seen at `p`, having been put back on the anchor: where the pan reads it now,
    /// if it moved.
    pub fn moved(&mut self, p: Point) -> Option<Point> {
        let (dx, dy) = (p.x - self.anchor.x, p.y - self.anchor.y);
        if dx == 0.0 && dy == 0.0 {
            return None;
        }
        self.at = Point::new(self.at.x + dx, self.at.y + dy);
        Some(self.at)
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
                self.gestures.panning.zooming.middle = true;
                let at = self.pointer_css();
                let outs = self.hosted.wm.pan_pressed(at);
                self.wm_outs(outs, Instant::now());
                self.wm_cursor(at);
                true
            }
            // The pointer held in place: the pan moves by how far it went, and it goes back.
            Input::PointerMoved { x, y } if self.gestures.panning.zooming.held.is_some() => {
                self.held_moved(*x, *y);
                true
            }
            Input::PointerButton {
                button: Button::Middle,
                pressed: false,
            } if self.gestures.panning.zooming.middle => {
                self.gestures.panning.zooming.middle = false;
                let (at, now) = (self.pointer_css(), Instant::now());
                let held = self.gestures.panning.zooming.held.take();
                let ended = held.map_or(at, |h| h.at);
                let (clicked, outs) = self.hosted.wm.pan_released(ended, self.hosted.ms(now));
                self.wm_outs(outs, now);
                self.wm_cursor(at);
                if clicked {
                    self.middle_click(at, now);
                }
                // A click's release goes on to the router after its press.
                !clicked
            }
            _ => false,
        }
    }

    /// An input of the OS's, as any other; a middle press that began a pan holds the pointer
    /// where it went down, for as long as the button is held.
    pub(in super::super) fn os_input(&mut self, event_loop: &ActiveEventLoop, input: Input) {
        let middle = Input::PointerButton {
            button: Button::Middle,
            pressed: true,
        };
        let pressed = input == middle;
        self.input(event_loop, input);
        let zooming = &self.gestures.panning.zooming;
        if pressed
            && zooming.middle
            && zooming.held.is_none()
            && !crate::compositor_window::headless()
        {
            // Put where it is, to learn whether the OS lets the desk put the pointer anywhere.
            let anchor = self.pointer_css();
            let held = self.put_pointer(anchor);
            self.gestures.panning.zooming.held = held.then(|| Held::new(anchor));
        }
    }

    /// The OS's pointer at `x`, `y` device pixels while a pan holds it: the canvas pans by how far
    /// it went from where the button went down, and it is put back there.
    fn held_moved(&mut self, x: f32, y: f32) {
        let scale = self.window.scale_factor();
        let p = Point::new(f64::from(x) / scale, f64::from(y) / scale);
        let Some(held) = self.gestures.panning.zooming.held.as_mut() else {
            return;
        };
        let (anchor, at) = (held.anchor, held.moved(p));
        let Some(at) = at else {
            return;
        };
        self.put_pointer(anchor);
        let now = Instant::now();
        let outs = self.hosted.wm.moved(at, self.hosted.ms(now));
        self.wm_outs(outs, now);
    }

    /// The OS's pointer put at `at` (CSS pixels); whether it could be.
    fn put_pointer(&self, at: Point) -> bool {
        let to = LogicalPosition::new(at.x, at.y);
        self.window.set_cursor_position(to).is_ok()
    }

    /// The window lost the keys: a pan still held ends where it was taken, so the pointer is never
    /// put back while another app has it.
    pub(in super::super) fn pan_let_go(&mut self) {
        let Some(held) = self.gestures.panning.zooming.held.take() else {
            return;
        };
        self.gestures.panning.zooming.middle = false;
        let now = Instant::now();
        let (_, outs) = self.hosted.wm.pan_released(held.at, self.hosted.ms(now));
        self.wm_outs(outs, now);
        self.wm_cursor(self.pointer_css());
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
