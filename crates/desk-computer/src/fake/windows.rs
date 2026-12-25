//! A `FakeComputer`'s windows and documents: acting on a window as the OS lets one be acted on, and
//! the app a document opens in.

use std::path::Path;

use super::State;
use super::apps::{bring_forward, known};
use crate::open::Opener;
use crate::screen::{Window, WindowAct};
use crate::{Error, ErrorCode, Rect, not_found};

/// Act on the window `id`; answers it as it is after, `None` once closed.
pub(super) fn act(state: &mut State, id: u32, act: &WindowAct) -> Result<Option<Window>, Error> {
    let index = state
        .windows
        .iter()
        .position(|w| w.id == id)
        .ok_or_else(|| not_found(format!("there is no window {id}")))?;
    let full = state.full_screen.contains(&id);
    let refuse = |why: &str| Err(Error::new(ErrorCode::Unsupported, why.to_owned()));
    match act {
        WindowAct::Frame(_) if state.fixed.contains(&id) => {
            return refuse("the window keeps its own size");
        }
        WindowAct::Frame(_) if full => {
            return refuse("the window is in its own full-screen space: take it out first");
        }
        WindowAct::Frame(frame) => state.windows[index].bounds = *frame,
        WindowAct::Minimize => state.windows[index].on_screen = false,
        WindowAct::Restore => state.windows[index].on_screen = true,
        WindowAct::Raise if state.stay.contains(&id) => {
            return refuse("the window did not come to the front");
        }
        WindowAct::Raise => {
            // The window list is front to back: the raised window leads it, on screen, its app in front.
            let mut window = state.windows.remove(index);
            window.on_screen = true;
            state.windows.insert(0, window.clone());
            if state.apps.iter().any(|app| app.pid == window.pid) {
                bring_forward(&mut state.apps, window.pid);
            }
            return Ok(Some(window));
        }
        WindowAct::FullScreen(on) => {
            state.full_screen.retain(|w| *w != id);
            if *on {
                state.full_screen.push(id);
            }
        }
        WindowAct::Close => {
            state.windows.remove(index);
            return Ok(None);
        }
    }
    Ok(Some(state.windows[index].clone()))
}

/// Where a Mac's title bar has the button that does `act`: close, minimise and full screen, side by
/// side from the left. `None` for any other act and for a window that is not on the screen.
pub(super) fn button(state: &State, id: u32, act: &WindowAct) -> Option<Rect> {
    let along = match act {
        WindowAct::Close => 0.0,
        WindowAct::Minimize => 20.0,
        WindowAct::FullScreen(true) => 40.0,
        _ => return None,
    };
    let window = state.windows.iter().find(|w| w.id == id && w.on_screen)?;
    let Rect { x, y, .. } = window.bounds;
    Some(Rect::new(x + 13.0 + along, y + 7.0, 14.0, 14.0))
}

/// The app that would open `file`: the one asked for, or its type's default.
pub(super) fn opener(state: &State, file: &Path, app: Option<&str>) -> Result<Opener, Error> {
    let bundle = match app {
        Some(id) => id,
        None => {
            let extension = file
                .extension()
                .and_then(|e| e.to_str())
                .map(str::to_ascii_lowercase)
                .unwrap_or_default();
            state
                .defaults
                .get(&extension)
                .ok_or_else(|| not_found(format!("no app opens {} files", file.display())))?
        }
    };
    known(state, bundle)
}
