//! The little a window manager does, for a display without one: which windows there are, from the
//! back to the front, which of them is in front, and who has the keyboard.

use x11rb::connection::Connection as _;
use x11rb::protocol::xproto::{
    AtomEnum, ConfigureWindowAux, ConnectionExt as _, InputFocus, PropMode, StackMode, Window,
    WindowClass,
};
use x11rb::rust_connection::RustConnection;
use x11rb::wrapper::ConnectionExt as _;

use super::x11::{Answer, atom};

const WINDOWS: &str = "_NET_CLIENT_LIST_STACKING";
/// Which window is in front, and what the ask to bring one there is called.
pub const FRONT: &str = "_NET_ACTIVE_WINDOW";

/// A window and the ring over it, from the back to the front.
pub type Both = [Window; 2];

/// Put a window in front of the others, with the keyboard, and its ring over it.
pub fn come_to_front(conn: &RustConnection, both: Both) -> Answer<()> {
    if managed(conn)? {
        return Ok(());
    }
    let mut windows = others(conn, both)?;
    windows.extend(both);
    for window in both {
        let above = ConfigureWindowAux::new().stack_mode(StackMode::ABOVE);
        conn.configure_window(window, &above)?;
    }
    arrange(conn, &windows)
}

/// Take a window and its ring away, so the window behind them is in front again.
pub fn leave(both: Both) -> Answer<()> {
    let (conn, _) = RustConnection::connect(None)?;
    if managed(&conn)? {
        return Ok(());
    }
    arrange(&conn, &others(&conn, both)?)
}

fn managed(conn: &RustConnection) -> Answer<bool> {
    let manager = property(conn, "_NET_SUPPORTING_WM_CHECK")?;
    Ok(!manager.is_empty())
}

/// What a window is made for, while it is there.
fn class(conn: &RustConnection, window: Window) -> Option<WindowClass> {
    let asked = conn.get_window_attributes(window).ok()?;
    Some(asked.reply().ok()?.class)
}

/// The windows that are still there, but for `gone`.
fn others(conn: &RustConnection, gone: Both) -> Answer<Vec<Window>> {
    let mut windows = property(conn, WINDOWS)?;
    windows.retain(|other| !gone.contains(other) && class(conn, *other).is_some());
    Ok(windows)
}

fn property(conn: &RustConnection, name: &str) -> Answer<Vec<Window>> {
    let root = conn.setup().roots[0].root;
    let read = conn.get_property(false, root, atom(conn, name)?, AtomEnum::WINDOW, 0, 64)?;
    let read = read.reply()?;
    Ok(read.value32().map(Iterator::collect).unwrap_or_default())
}

fn arrange(conn: &RustConnection, windows: &[Window]) -> Answer<()> {
    let root = conn.setup().roots[0].root;
    // A ring is over everything and in front of nothing.
    let shows = |window: &&Window| class(conn, **window) == Some(WindowClass::INPUT_OUTPUT);
    let front = windows.iter().rfind(shows).copied();
    let say = |name: &str, windows: &[Window]| -> Answer<()> {
        let name = atom(conn, name)?;
        conn.change_property32(PropMode::REPLACE, root, name, AtomEnum::WINDOW, windows)?;
        Ok(())
    };
    say(WINDOWS, windows)?;
    say(FRONT, front.as_slice())?;
    if let Some(front) = front {
        conn.set_input_focus(InputFocus::PARENT, front, x11rb::CURRENT_TIME)?;
    }
    conn.sync()?;
    Ok(())
}
