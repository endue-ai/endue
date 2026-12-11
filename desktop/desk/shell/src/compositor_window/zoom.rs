//! The canvas's zoom and the middle button's pan on the compositor's input (ADR 0550). Command
//! (Windows or Super elsewhere) + wheel zooms the canvas of the desktop in front about the
//! pointer, wherever the pointer is: over a window too, and no page hears that wheel. A press of
//! the middle button pans the canvas from anywhere, over a window and its app as well, the canvas
//! following the pointer until the release; Escape puts it back (`wm.rs`). The router never hears
//! that press: a middle click that never moved is handed on at its release, the press and then
//! the release, to what lies under the pointer (a link opened in a new tab, a paste on Linux), the
//! window there put in use as any other button's press puts it.

use std::time::Instant;

use desk_compositor::input::{Button, Input};
use desk_surface::generated::SurfaceWheelUnit;
use desk_wm::{Point, wheel_factor};

use super::super::CompositorWindow;

/// A wheel's line in CSS pixels, as `desk_wm::wheel_pan` counts it.
const LINE: f64 = 16.0;

/// What the middle button's pan keeps between events.
#[derive(Debug, Default)]
pub struct Zooming {
    /// The middle button went down and pans the canvas.
    middle: bool,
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
            Input::PointerButton {
                button: Button::Middle,
                pressed: false,
            } if self.gestures.panning.zooming.middle => {
                self.gestures.panning.zooming.middle = false;
                let (at, now) = (self.pointer_css(), Instant::now());
                let (clicked, outs) = self.hosted.wm.pan_released(at, self.hosted.ms(now));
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
