//! Keeps what the checks send inside the practice window. A Mac has one pointer and one keyboard
//! for all: a window of the person's may have come over it, or in front of it, meanwhile.

use desk_computer::input::Mouse;
use desk_computer::{Action, Computer};

use super::window::Window;

/// Whether all of `action` goes to the practice window, or what it would reach instead.
pub fn stays(window: &Window, computer: &dyn Computer, action: &Action) -> Result<(), String> {
    let mut points = match action.mouse().copied() {
        None => Vec::new(),
        Some(Mouse::Move { to }) => vec![to],
        Some(Mouse::Click { at, .. }) => vec![at],
        Some(Mouse::Drag { from, to }) => vec![from, to],
        Some(Mouse::Scroll { at, .. }) => vec![at.ok_or("a scroll without a place")?],
    };
    if let Action::Gesture(gesture) = action {
        points.extend(&gesture.through);
    }
    for point in points {
        if !window.holds(point) {
            return Err(format!("{point} is not in the practice window"));
        }
        let hit = computer.window_at(point).map_err(|e| e.message)?;
        if let Some(over) = hit.filter(|over| over.id != window.id) {
            return Err(format!(
                "a window of {} covers the practice window at {point}",
                over.app
            ));
        }
    }
    if matches!(action, Action::Key(_) | Action::Text(_)) {
        let front = computer.front_app().map_err(|e| e.message)?;
        if front.as_ref().map(|app| app.pid) != Some(window.pid) {
            let name = front.map_or("no app".to_owned(), |app| app.name);
            return Err(format!("{name} is in front, not the practice window"));
        }
    }
    Ok(())
}
