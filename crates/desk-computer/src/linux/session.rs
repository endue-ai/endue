//! Which graphical session this process runs in, from the variables the session sets. Pure, so
//! the choice is tested without one.

use crate::{Error, ErrorCode};

/// The graphical session, and so the way to the screen and to input.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub(crate) enum Session {
    /// A Wayland compositor: the desktop portal captures and sends input.
    Wayland,
    /// An X server: GetImage captures and XTest sends input.
    X11,
    /// No display at all: a console, an SSH login, a service or a CI runner.
    None,
}

/// The session variables, as read from the environment.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(crate) struct Vars {
    pub wayland_display: Option<String>,
    pub display: Option<String>,
    pub session_type: Option<String>,
}

impl Vars {
    /// `WAYLAND_DISPLAY`, `DISPLAY` and `XDG_SESSION_TYPE` of this process.
    pub(crate) fn read() -> Self {
        let get = |name: &str| desk_env::named(name).and_then(|value| value.into_string().ok());
        Self {
            wayland_display: get("WAYLAND_DISPLAY"),
            display: get("DISPLAY"),
            session_type: get("XDG_SESSION_TYPE"),
        }
    }
}

fn set(value: &Option<String>) -> bool {
    value.as_deref().is_some_and(|v| !v.trim().is_empty())
}

impl Session {
    /// `WAYLAND_DISPLAY` makes a Wayland session, even with `DISPLAY` set (that is XWayland, which
    /// reaches only X clients); `DISPLAY` alone an X11 one. `XDG_SESSION_TYPE=x11` with both set
    /// is X11. Empty values count as unset; nothing set is no session.
    pub(crate) fn detect(vars: &Vars) -> Self {
        let wayland = set(&vars.wayland_display);
        let x11 = set(&vars.display);
        let said = vars.session_type.as_deref().map(str::trim);
        match (wayland, x11) {
            (true, true) if said == Some("x11") => Session::X11,
            (true, _) => Session::Wayland,
            (false, true) => Session::X11,
            (false, false) => Session::None,
        }
    }
}

/// What every call answers without a session.
pub(crate) fn no_session() -> Error {
    Error::new(
        ErrorCode::Unsupported,
        "computer use needs a graphical session, and this process has none: neither \
         WAYLAND_DISPLAY nor DISPLAY is set; start the desk from a Wayland or X11 desktop",
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn vars(wayland: Option<&str>, display: Option<&str>, kind: Option<&str>) -> Vars {
        Vars {
            wayland_display: wayland.map(str::to_owned),
            display: display.map(str::to_owned),
            session_type: kind.map(str::to_owned),
        }
    }

    #[test]
    fn the_session_follows_the_environment() {
        let detect = |w, d, k| Session::detect(&vars(w, d, k));
        assert_eq!(detect(Some("wayland-0"), None, None), Session::Wayland);
        assert_eq!(
            detect(Some("wayland-0"), Some(":0"), Some("wayland")),
            Session::Wayland,
            "DISPLAY beside WAYLAND_DISPLAY is XWayland"
        );
        assert_eq!(
            detect(Some("wayland-0"), Some(":0"), None),
            Session::Wayland
        );
        assert_eq!(detect(None, Some(":0"), None), Session::X11);
        assert_eq!(detect(None, Some(":1"), Some("x11")), Session::X11);
        assert_eq!(
            detect(Some("wayland-0"), Some(":0"), Some("x11")),
            Session::X11
        );
        assert_eq!(detect(None, None, Some("tty")), Session::None);
        assert_eq!(detect(None, None, None), Session::None);
        assert_eq!(detect(Some(""), Some(" "), Some("wayland")), Session::None);
        assert_eq!(detect(Some(""), Some(":0"), None), Session::X11);
    }

    #[test]
    fn no_session_says_what_to_do() {
        let error = no_session();
        assert_eq!(error.code, ErrorCode::Unsupported);
        assert!(
            error.message.contains("WAYLAND_DISPLAY"),
            "{}",
            error.message
        );
        assert!(
            error.message.contains("DISPLAY is set"),
            "{}",
            error.message
        );
    }
}
