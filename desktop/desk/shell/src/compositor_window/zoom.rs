//! The canvas's zoom and the middle button's pan on the compositor's input (ADR 0550). Command
//! (Windows or Super elsewhere) + wheel zooms the canvas of the desktop in front about the
//! pointer, wherever the pointer is: over a window too, and no page hears that wheel. A press of
//! the middle button pans the canvas from anywhere, over a window and its app as well, the canvas
//! following the pointer until the release; Escape puts it back (`wm.rs`). The router never hears
//! that press: a middle click that never moved is handed on at its release, the press and then
//! the release, to what lies under the pointer (a link opened in a new tab, a paste on Linux), the
//! window there put in use as any other button's press puts it.
//!
//! While the middle button pans, the OS's pointer stays where it went down (winit's
//! `CursorGrabMode::Locked`, on macOS and Wayland): the canvas moves by the mouse's own motion
//! (`DeviceEvent::MouseMotion`, in points) and the pointer is where it was when the button comes
//! up. Where the OS cannot hold the pointer (Windows, X11), and on a headless desk or for a check's
//! input, the canvas follows the pointer as before.

use std::time::Instant;

use desk_compositor::input::{Button, Input};
use desk_surface::generated::SurfaceWheelUnit;
use desk_wm::{Point, wheel_factor};
use winit::event_loop::ActiveEventLoop;
use winit::window::CursorGrabMode;

use super::super::CompositorWindow;

/// A wheel's line in CSS pixels, as `desk_wm::wheel_pan` counts it.
const LINE: f64 = 16.0;

/// What the middle button's pan keeps between events.
#[derive(Debug, Default)]
pub struct Zooming {
    /// The middle button went down and pans the canvas.
    middle: bool,
    /// The OS holds the pointer in place: where the pan reads it, moved by the mouse's motion.
    held: Option<Point>,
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
            // The pointer held in place says it is where it was: the pan reads the mouse's motion.
            Input::PointerMoved { .. } if self.gestures.panning.zooming.held.is_some() => true,
            Input::PointerButton {
                button: Button::Middle,
                pressed: false,
            } if self.gestures.panning.zooming.middle => {
                self.gestures.panning.zooming.middle = false;
                let (at, now) = (self.pointer_css(), Instant::now());
                let held = self.let_pointer_go();
                let ended = held.unwrap_or(at);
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
            let held = self.window.set_cursor_grab(CursorGrabMode::Locked).is_ok();
            self.gestures.panning.zooming.held = held.then(|| self.pointer_css());
        }
    }

    /// The mouse moved by `dx`, `dy` points, whatever the pointer did: a held pan moves by it.
    pub fn mouse_moved(&mut self, dx: f64, dy: f64) {
        let Some(at) = self.gestures.panning.zooming.held.as_mut() else {
            return;
        };
        *at = Point::new(at.x + dx, at.y + dy);
        let (at, now) = (*at, Instant::now());
        // Held again with every move: whatever let the pointer go since (another program's
        // cursor call) holds it no longer than one move.
        let _ = self.window.set_cursor_grab(CursorGrabMode::Locked);
        let outs = self.hosted.wm.moved(at, self.hosted.ms(now));
        self.wm_outs(outs, now);
    }

    /// The window lost the keys: a pan still held ends where the mouse took it, so the pointer is
    /// never left held for another app.
    pub(in super::super) fn pan_let_go(&mut self) {
        if self.gestures.panning.zooming.held.is_none() {
            return;
        }
        self.gestures.panning.zooming.middle = false;
        let now = Instant::now();
        let at = self.let_pointer_go().unwrap_or_else(|| self.pointer_css());
        let (_, outs) = self.hosted.wm.pan_released(at, self.hosted.ms(now));
        self.wm_outs(outs, now);
        self.wm_cursor(self.pointer_css());
    }

    /// The pointer the pan held, given back to the OS: where the pan last read it, if it held it.
    fn let_pointer_go(&mut self) -> Option<Point> {
        let held = self.gestures.panning.zooming.held.take()?;
        let _ = self.window.set_cursor_grab(CursorGrabMode::None);
        Some(held)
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
