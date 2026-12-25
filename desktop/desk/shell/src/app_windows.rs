//! Windows out of the canvas (#234, #235, ADR 0205): any window of one app can pop out of the
//! desk into an OS window of its own, a windowed CEF browser in a winit window (`Pane`), and dock
//! back. The window manager (`desk-wm`) keeps the window, its id, desktop and canvas place, and
//! says which are out; the compositor hands those to the web host (`web_host/app_surfaces.rs`),
//! which swaps the surface's off-screen browser for this one and back. The OS places, moves,
//! resizes, composites and focuses it; no desk code runs for a move, and its frame goes back to
//! `desk-wm` once it rests (`OutFrame`). An app window keeps its renderer while it is out, and its
//! page is hidden while the window is minimized or covered. Its bridge goes as an off-screen
//! surface's does: the page's `window.parent` is the shim (`web_host/shim.js`), its posts go up the
//! relay to the runtime's page and the runtime's come down to it (`relay.surface`), so
//! `desk:hello`, `desk:init`, calls, the theme, the sandbox and the guard work unchanged.
//!
//! Closing the OS window closes the window (`desk.windows.close`, asking about unsaved changes
//! first); Window > Move to Desk docks it. `DESK_APP_WINDOWS` (`switch.rs`) names the apps whose
//! windows pop out the first time they show in a session (`on`: every app; `off`: none); unset, the
//! apps whose manifests say `opens: "out"` do, and each opens as large as its manifest asks
//! (`hints.rs`, ADR 0226). Each window opens where it was last, per display, by its window id
//! (`places.rs`). Files
//! dragged in from the OS and the page's own drags land as on the canvas (`drags.rs`), and the
//! desk's keymap hears a key before the page does (`keys.rs`). Development builds answer a check
//! what OS windows are open, and close or move one as a person would (`check.rs`). The desk's
//! window commands move, resize, fill and pin an app window as the person would, so Eris reaches
//! one out of the canvas too (`control.rs`, `frames.rs`, ADR 0294).

mod check;
mod client;
mod control;
mod drags;
mod frames;
mod hints;
mod keys;
mod menu;
mod os_buttons;
mod places;
mod registry;
mod switch;

use std::sync::mpsc::Sender;
use std::sync::{Arc, Mutex, OnceLock};

use cef::{ImplBrowser, ImplBrowserHost};
use desk_boot::report::Channel;
use desk_web::sender::Role;
use desk_wm::Rect;
use desk_wm::interact::Op;
use serde_json::json;
use winit::dpi::{LogicalPosition, LogicalSize};
use winit::event::WindowEvent;
use winit::event_loop::ActiveEventLoop;
use winit::window::{Window, WindowId};

use crate::pane::Pane;
use crate::pump::Pump;
use crate::web_host::WebHost;
use crate::window::Shell;
pub use check::answer as check;
pub use control::answer as control;
pub use hints::Hints;
pub use keys::{lately as desk_key_lately, report as report_keys};
pub use menu::{Item, removed};
pub use places::{Display, Kept, Place};
pub use registry::Registry;
pub use switch::{App, Switch, app, app_of, handed, handed_surface, know, switch};

/// The desk command that closes the runtime's window holding an app.
pub const CLOSE: &str = "desk.windows.close";
/// The desk command that docks a window out of the canvas back.
pub const DOCK: &str = "desk.windows.dock";
/// The runtime's channel for the desk commands the compositor's own chrome runs.
const RUN: &str = "desk://compositor-run";
/// An app window is never made smaller than this, in points, unless its app asks (`hints.rs`).
pub const MIN: (f64, f64) = (320.0, 200.0);
/// Nor does it open smaller than this the first time: the runtime's window it stands in for may
/// be a crowded desk's small cell.
const OPENS: (f64, f64) = (720.0, 450.0);

/// An app window the shell holds: its pane, the window manager's window it is, its app's key
/// (its id, or `<app>@<n>` for a window after its first, ADR 0212) and the drags over it.
pub struct AppWindow {
    pub pane: Pane,
    pub window: String,
    pub app: String,
    drags: Arc<Mutex<drags::Drags>>,
}

/// The app windows the shell holds.
pub type Windows = Registry<WindowId, AppWindow>;

/// An app window to open: its surface's host, the window manager's window, its app, its title
/// until its page names one, and its document.
#[derive(Clone, Debug)]
pub struct Open {
    pub surface: String,
    pub window: String,
    pub app: String,
    pub title: String,
    pub url: String,
}

/// Open the OS window of `ask` with its browser, whose bridge goes through `host`'s relay.
pub fn open(shell: &mut Shell, event_loop: &ActiveEventLoop, host: &WebHost, ask: Open) {
    if shell.quitting {
        return;
    }
    // What its manifest asks of its window (ADR 0226), and where it was last.
    let hints = app(app_of(&ask.app)).map_or_else(Hints::default, |app| app.hints());
    let least = hints.least();
    let kept = places::opening(event_loop, &ask.window, least);
    let canvas = (shell.compositor.as_ref()).and_then(|c| c.out_frame(&ask.window));
    let (w, h) = hints.first(kept.map(|k| k.size), canvas.map(|f| (f.w, f.h)));
    let attributes = Window::default_attributes()
        .with_title(ask.title.as_str())
        .with_min_inner_size(LogicalSize::new(least.0, least.1))
        .with_inner_size(LogicalSize::new(w, h))
        .with_resizable(!hints.fixed);
    let attributes = match kept.and_then(|k| k.at) {
        Some((x, y)) => attributes.with_position(LogicalPosition::new(x, y)),
        None => attributes,
    };
    let pump = shell.desk.pump.clone();
    let drags = Arc::new(Mutex::new(drags::Drags::new(&ask.app)));
    let desk = Arc::clone(&shell.desk);
    let client = client::client(host.clone(), &ask.surface, pump, desk, Arc::clone(&drags));
    let pane = match Pane::open(event_loop, attributes, &ask.url, client) {
        Ok(pane) => pane,
        Err(why) => {
            Channel::Shell
                .error(format!("{}'s window did not open ({why})", ask.app))
                .about("app", &ask.app)
                .say();
            return;
        }
    };
    let browser = pane.browser.clone();
    let id = browser.as_ref().map(ImplBrowser::identifier);
    // Destroyed while it opened: it goes as soon as it is held.
    let wanted = host.app_opened(&ask.surface, browser);
    let window = pane.window.id();
    // A new OS window: no fill or pin the desk gave an earlier one of this window holds.
    control::forget(&ask.window);
    if wanted {
        pane.show_and_focus();
    }
    sized(&pane.window, &drags);
    let held = AppWindow {
        pane,
        window: ask.window,
        app: ask.app,
        drags,
    };
    if let Some(old) = shell.apps.insert(&ask.surface, window, id, held) {
        close_browser(shell, old);
    }
    if !wanted {
        close(shell, &ask.surface);
    }
}

/// The runtime closed the app's window (its surface's `destroy`): the OS window closes, its
/// place kept.
pub fn close(shell: &mut Shell, surface: &str) {
    if let Some(app) = shell.apps.get(surface) {
        places::keep(&app.window, &app.pane.window);
    }
    if let Some(browser) = shell.apps.ask_close(surface) {
        close_browser(shell, browser);
    }
}

fn close_browser(shell: &Shell, browser: i32) {
    if let Some(app) = shell.apps.going(browser) {
        crate::sight::show(&app.pane.window, false);
        app.pane.close(true);
    }
}

/// Browser `browser` agreed to close (`DoClose`): its window lets go of its view and goes, which
/// destroys the browser (`OnBeforeClose` follows).
pub fn agreed(shell: &mut Shell, browser: i32) {
    if let Some(app) = shell.apps.agreed(browser) {
        app.pane.let_go();
    }
}

/// Browser `browser` is gone.
pub fn closed(shell: &mut Shell, browser: i32) {
    drop(shell.apps.closed(browser));
}

/// The page of surface `surface` loaded: it has the keys if its window has the focus.
pub fn loaded(shell: &mut Shell, surface: &str) {
    if let Some(app) = shell.apps.get(surface)
        && app.pane.window.has_focus()
        && let Some(host) = app.pane.host()
    {
        host.set_focus(1);
    }
}

/// The page of surface `surface` has a new title: its window's.
pub fn titled(shell: &mut Shell, surface: &str, title: &str) {
    if let Some(app) = shell.apps.get(surface)
        && !title.trim().is_empty()
    {
        app.pane.window.set_title(title);
    }
}

/// An event of OS window `id`, which is none of the shell's own windows: an app window's, if any.
pub fn window_event(shell: &mut Shell, id: WindowId, event: &WindowEvent) {
    let Some(app) = (shell.apps.surface_of(id)).and_then(|s| shell.apps.get(s)) else {
        return;
    };
    match event {
        WindowEvent::CloseRequested if !shell.quitting => {
            let run = json!({ "command": CLOSE, "args": { "window": app.window } });
            shell.desk.pages.emit(Role::Main, RUN, run);
        }
        WindowEvent::Focused(true) => {
            if let Some(host) = app.pane.host() {
                host.set_focus(1);
            }
            // The OS window has the keys: it is the desk's window in use.
            let window = app.window.clone();
            if let Some(compositor) = shell.compositor.as_mut() {
                compositor.run_window_op(&Op::Focus, &window);
            }
        }
        WindowEvent::Resized(size) => {
            app.pane.resized(*size);
            sized(&app.pane.window, &app.drags);
            moved(&shell.desk.pump);
        }
        WindowEvent::Moved(_) => moved(&shell.desk.pump),
        // Minimized or wholly covered: its page is hidden, so it takes no frames (#147, #235).
        WindowEvent::Occluded(occluded) => {
            #[cfg(target_os = "macos")]
            if let Some(host) = app.pane.host() {
                crate::mac::set_hidden(host.window_handle(), *occluded);
            }
            let _ = occluded;
        }
        _ => {}
    }
}

/// The page of OS window `window` is as large as its inside: a drag past it is over nothing.
fn sized(window: &Window, drags: &Mutex<drags::Drags>) {
    let size = window.inner_size().to_logical::<f64>(window.scale_factor());
    let mut drags = drags.lock().unwrap_or_else(|e| e.into_inner());
    drags.set_size(size.width, size.height);
}

/// An app window moved or resized: every app window's place is kept once they rest.
fn moved(pump: &Pump) {
    static NUDGE: OnceLock<Sender<()>> = OnceLock::new();
    let nudge = NUDGE.get_or_init(|| {
        let pump = pump.clone();
        crate::main_frame::debounce(move || pump.run(|shell, _| keep_all(shell)))
    });
    let _ = nudge.send(());
}

/// Keep where every open app window is now, and tell the window manager (`OutFrame`).
fn keep_all(shell: &mut Shell) {
    let mut frames = Vec::new();
    for surface in shell.apps.surfaces() {
        if let Some(app) = shell.apps.get(&surface) {
            places::keep(&app.window, &app.pane.window);
            if let Some(f) = crate::main_frame::frame_of(&app.pane.window) {
                frames.push((app.window.clone(), Rect::new(f.x, f.y, f.width, f.height)));
            }
        }
    }
    if let Some(compositor) = shell.compositor.as_mut() {
        for (window, frame) in frames {
            compositor.run_window_op(&Op::OutFrame { frame }, &window);
        }
    }
}

/// Bring the OS window of window `window`, out of the canvas, to the front with the keys: the desk
/// made it the window in use (`desk.windows.focus`, Eris, a reopen).
pub fn raise(shell: &mut Shell, window: &str) {
    let surface = (shell.apps.surfaces().into_iter())
        .find(|s| shell.apps.get(s).is_some_and(|app| app.window == window));
    if let Some(app) = surface.and_then(|s| shell.apps.get(&s)) {
        app.pane.window.set_minimized(false);
        app.pane.show_and_focus();
    }
}

/// Window > Move to endue: the app window in front docks back to its place on the canvas.
pub fn dock_front(shell: &mut Shell) {
    let front = (shell.apps.surfaces().into_iter())
        .filter_map(|s| {
            shell
                .apps
                .get(&s)
                .map(|app| (app.pane.window.has_focus(), app.window.clone()))
        })
        .find_map(|(focused, window)| focused.then_some(window));
    // Through the runtime's command: it asks the app for its state before its page loads again.
    if let Some(window) = front {
        let run = json!({ "command": DOCK, "args": { "window": window } });
        shell.desk.pages.emit(Role::Main, RUN, run);
    }
}

/// The desk quits: every app window closes.
pub fn close_all(shell: &mut Shell) {
    for surface in shell.apps.surfaces() {
        close(shell, &surface);
    }
}

#[cfg(test)]
mod tests;
