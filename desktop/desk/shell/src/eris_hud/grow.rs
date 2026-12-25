//! The island's window at the size its page says (`shape` draws it), hung from the top centre of the
//! main display.

use std::sync::atomic::{AtomicU64, Ordering::Relaxed};

use desk_web::sender::Role;
use winit::window::Window;

use super::{place, shape, size};
use crate::pump::Pump;

/// Which change of size is the last one: one before it that ends changes nothing.
static CHANGE: AtomicU64 = AtomicU64::new(0);

/// Make the island as wide and as tall as its page said, in `ms` where the system can grow it: the
/// window has room for what it was and what it will be while its edge moves, and is the island's
/// own size again once it is there, so that it never takes a press meant for what is beside it.
pub fn put(window: &Window, ms: f64, pump: &Pump) {
    let to = size();
    let change = CHANGE.fetch_add(1, Relaxed) + 1;
    let from = shape::shown(window).filter(|from| ms > 0.0 && *from != to);
    let Some(from) = from else {
        hang(window, to);
        return shape::set(window, to);
    };
    hang(window, shape::room(from, to));
    let pump = pump.clone();
    shape::go(window, from, to, ms, move || {
        pump.run(move |shell, _| {
            let last = CHANGE.load(Relaxed) == change;
            if let Some(pane) = shell.pane(Role::Hud).filter(|_| last) {
                hang(&pane.window, to);
                shape::set(&pane.window, to);
            }
        });
    });
}

/// Hang the window, `size` large, from the top centre of the main display.
fn hang(window: &Window, size: shape::Size) {
    let Some(main) = window.primary_monitor() else {
        return;
    };
    let scale = main.scale_factor();
    let at = main.position().to_logical::<f64>(scale);
    let display = main.size().to_logical::<f64>(scale);
    let at = place::hung((at.x, at.y), display.width, size.0);
    shape::frame(window, at, size, display.height);
}
