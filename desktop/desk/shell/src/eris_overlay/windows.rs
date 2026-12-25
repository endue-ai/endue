//! The overlay's windows (ADR 0635): one per display with something on it, see-through, taking no
//! clicks and never the focus, made with its surface on the event loop's thread and handed to the
//! thread that draws (`paint`); and how one goes: at once, once what it showed has faded (ADR 0953),
//! or for good where it cannot be see-through.

use std::sync::Arc;

use desk_boot::report::Channel;
use desk_overlay::Display;
use winit::dpi::LogicalPosition;
use winit::event_loop::ActiveEventLoop;
use winit::window::Window;

use super::{Overlay, overlay, paint};
use crate::float::{self, Spaces};

impl Overlay {
    /// The window of display `key` goes.
    pub(super) fn take_away(&mut self, key: &str) {
        // Its surface keeps it until the drawing thread is done with it.
        if let Some(window) = self.windows.remove(key) {
            window.set_visible(false);
        }
        self.send(paint::Job::Drop {
            key: key.to_owned(),
        });
    }

    pub(super) fn send(&self, job: paint::Job) {
        if let Some(jobs) = &self.jobs {
            let _ = jobs.send(job);
        }
    }

    /// The window of `display`, made with its surface the first time.
    pub(super) fn window(
        &mut self,
        event_loop: &ActiveEventLoop,
        display: &Display,
    ) -> Option<Arc<Window>> {
        if let Some(window) = self.windows.get(&display.key) {
            return Some(Arc::clone(window));
        }
        let size = (display.frame.width, display.frame.height);
        let attributes = float::attributes("Eris", size)
            .with_transparent(true)
            .with_position(LogicalPosition::new(display.frame.x, display.frame.y));
        #[cfg(target_os = "windows")]
        let attributes = {
            use winit::platform::windows::WindowAttributesExtWindows;
            // DirectComposition draws it, so the window keeps no bitmap of its own.
            attributes.with_no_redirection_bitmap(true)
        };
        let window = match crate::sight::open(event_loop, attributes) {
            Ok(window) => Arc::new(window),
            Err(why) => {
                Channel::Shell
                    .warn(format!("Eris's marks: no window ({why})"))
                    .say();
                return None;
            }
        };
        float::click_through(&window);
        float::join(&window, Spaces::Over);
        float::keep_out_of_captures(&window);
        let surface = self.instance().create_surface(Arc::clone(&window));
        match surface {
            Ok(surface) => {
                let key = display.key.clone();
                self.send(paint::Job::Open { key, surface });
            }
            Err(why) => {
                Channel::Shell
                    .warn(format!("Eris's marks: no surface ({why})"))
                    .say();
                self.refused.insert(display.key.clone());
                return None;
            }
        }
        self.windows
            .insert(display.key.clone(), Arc::clone(&window));
        Some(window)
    }

    /// The instance, and the drawing thread, made the first time.
    fn instance(&mut self) -> wgpu::Instance {
        if let Some(instance) = &self.instance {
            return instance.clone();
        }
        let instance = wgpu::Instance::new(paint::descriptor());
        let pump = self.pump.clone();
        self.jobs = paint::start(instance.clone(), move |told| {
            if let Some(pump) = &pump {
                pump.run(move |_, _| match told {
                    paint::Told::Refused(key) => refused(key),
                    paint::Told::Faded(key) => faded(&key),
                });
            }
        });
        self.instance = Some(instance.clone());
        instance
    }
}

/// The display of `key` cannot be drawn see-through: hide its window and draw nothing there. On
/// the event loop's thread.
fn refused(key: String) {
    let mut overlay = overlay();
    if let Some(window) = overlay.windows.remove(&key) {
        window.set_visible(false);
    }
    overlay.refused.insert(key);
}

/// What the window of `key` showed has faded: it goes, unless something is on it again.
fn faded(key: &str) {
    let mut overlay = overlay();
    if overlay.fading.remove(key) {
        overlay.take_away(key);
    }
}
