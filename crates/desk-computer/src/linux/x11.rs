//! X11 directly (x11rb, pure Rust): the monitors from RandR, the window list and window acts from
//! the window manager's EWMH properties, screenshots with GetImage on the root window, and input
//! with XTest (`x11_input`). X has no permission for any of it: any client of the display may.
//! Coordinates are the root window's pixels, so a display's scale is 1.

use std::sync::Mutex;

use x11rb::connection::Connection as _;
use x11rb::protocol::randr::ConnectionExt as _;
use x11rb::protocol::xproto::{
    Atom, AtomEnum, ClientMessageEvent, ConnectionExt as _, EventMask, ImageFormat, MapState,
    Window as XWindow,
};
use x11rb::rust_connection::RustConnection;

use super::numbers::{coordinate, length};
use super::pixels::{self, Image};
use crate::screen::{Capture, Display, Screenshot, Target, Window, WindowScope};
use crate::{Error, ErrorCode, Point, Rect, invalid, not_found};

pub(crate) struct X11 {
    pub(super) conn: RustConnection,
    pub(super) root: XWindow,
    atoms: Atoms,
    /// The keyboard map, read on first typed key (`x11_input`).
    pub(super) keymap: Mutex<Option<super::keysyms::KeyMap>>,
}

struct Atoms {
    client_list: Atom,
    pid: Atom,
    name: Atom,
    utf8: Atom,
    active: Atom,
    close: Atom,
    change_state: Atom,
}

pub(super) fn failed(what: &str, error: impl std::fmt::Display) -> Error {
    Error::new(
        ErrorCode::IoError,
        format!("{what}: the X server answered {error}"),
    )
}

impl X11 {
    /// The display `DISPLAY` names.
    pub(crate) fn connect() -> Result<Self, Error> {
        let (conn, screen) = RustConnection::connect(None).map_err(|e| {
            Error::new(
                ErrorCode::Unsupported,
                format!("the X display cannot be reached ({e}); check DISPLAY and XAUTHORITY"),
            )
        })?;
        let root = conn.setup().roots[screen].root;
        let intern = |name: &str| -> Result<Atom, Error> {
            Ok(conn
                .intern_atom(false, name.as_bytes())
                .map_err(|e| failed("naming an atom", e))?
                .reply()
                .map_err(|e| failed("naming an atom", e))?
                .atom)
        };
        let atoms = Atoms {
            client_list: intern("_NET_CLIENT_LIST_STACKING")?,
            pid: intern("_NET_WM_PID")?,
            name: intern("_NET_WM_NAME")?,
            utf8: intern("UTF8_STRING")?,
            active: intern("_NET_ACTIVE_WINDOW")?,
            close: intern("_NET_CLOSE_WINDOW")?,
            change_state: intern("WM_CHANGE_STATE")?,
        };
        Ok(Self {
            conn,
            root,
            atoms,
            keymap: Mutex::new(None),
        })
    }

    fn cardinals(&self, window: XWindow, property: Atom, kind: impl Into<Atom>) -> Vec<u32> {
        self.conn
            .get_property(false, window, property, kind, 0, 4096)
            .ok()
            .and_then(|cookie| cookie.reply().ok())
            .and_then(|reply| reply.value32().map(Iterator::collect))
            .unwrap_or_default()
    }

    fn text(&self, window: XWindow) -> Option<String> {
        let read = |property: Atom, kind: Atom| {
            self.conn
                .get_property(false, window, property, kind, 0, 1024)
                .ok()?
                .reply()
                .ok()
                .map(|reply| String::from_utf8_lossy(&reply.value).into_owned())
                .filter(|text| !text.is_empty())
        };
        read(self.atoms.name, self.atoms.utf8)
            .or_else(|| read(AtomEnum::WM_NAME.into(), AtomEnum::STRING.into()))
    }

    pub(crate) fn displays(&self) -> Result<Vec<Display>, Error> {
        let monitors = self
            .conn
            .randr_get_monitors(self.root, true)
            .map_err(|e| failed("listing the monitors", e))?
            .reply()
            .map_err(|e| failed("listing the monitors", e))?
            .monitors;
        let mut displays: Vec<Display> = monitors
            .iter()
            .map(|m| {
                let bounds = Rect::new(
                    f64::from(m.x),
                    f64::from(m.y),
                    f64::from(m.width),
                    f64::from(m.height),
                );
                // The whole monitor: _NET_WORKAREA spans every monitor, so it is not read here.
                Display {
                    id: m.name,
                    bounds,
                    work: bounds,
                    scale: 1.0,
                    main: m.primary,
                    builtin: false,
                }
            })
            .collect();
        if displays.is_empty() {
            let geometry = self
                .conn
                .get_geometry(self.root)
                .map_err(|e| failed("reading the screen", e))?
                .reply()
                .map_err(|e| failed("reading the screen", e))?;
            let bounds = Rect::new(0.0, 0.0, geometry.width.into(), geometry.height.into());
            displays.push(Display {
                id: self.root,
                bounds,
                work: bounds,
                scale: 1.0,
                main: true,
                builtin: false,
            });
        }
        if !displays.iter().any(|d| d.main) {
            displays[0].main = true;
        }
        displays.sort_by_key(|d| !d.main);
        Ok(displays)
    }

    /// The window manager's client windows, front to back.
    pub(crate) fn windows(&self, scope: WindowScope) -> Result<Vec<Window>, Error> {
        let mut stacking = self.cardinals(self.root, self.atoms.client_list, AtomEnum::WINDOW);
        stacking.reverse();
        let mut windows = Vec::new();
        for id in stacking {
            let Some(bounds) = self.bounds(id) else {
                continue;
            };
            let on_screen = self
                .conn
                .get_window_attributes(id)
                .ok()
                .and_then(|c| c.reply().ok())
                .is_some_and(|a| a.map_state == MapState::VIEWABLE);
            if scope == WindowScope::OnScreen && !on_screen {
                continue;
            }
            let pid = self.pid(id).unwrap_or(0);
            windows.push(Window {
                id,
                pid,
                app: super::apps::proc_name(pid).unwrap_or_default(),
                bundle_id: super::apps::desktop_id_of(pid),
                title: self.text(id),
                bounds,
                layer: 0,
                on_screen,
                alpha: 1.0,
            });
        }
        Ok(windows)
    }

    fn pid(&self, window: XWindow) -> Option<i32> {
        let pid = *self
            .cardinals(window, self.atoms.pid, AtomEnum::CARDINAL)
            .first()?;
        i32::try_from(pid).ok().filter(|p| *p > 0)
    }

    fn bounds(&self, window: XWindow) -> Option<Rect> {
        let geometry = self.conn.get_geometry(window).ok()?.reply().ok()?;
        let at = self
            .conn
            .translate_coordinates(window, self.root, 0, 0)
            .ok()?
            .reply()
            .ok()?;
        Some(Rect::new(
            at.dst_x.into(),
            at.dst_y.into(),
            geometry.width.into(),
            geometry.height.into(),
        ))
    }

    /// The pid of the active window's app (`_NET_ACTIVE_WINDOW`).
    pub(crate) fn active_pid(&self) -> Option<i32> {
        let window = *self
            .cardinals(self.root, self.atoms.active, AtomEnum::WINDOW)
            .first()?;
        self.pid(window)
    }

    /// The client windows of `pid`.
    pub(crate) fn windows_of(&self, pid: i32) -> Vec<XWindow> {
        self.cardinals(self.root, self.atoms.client_list, AtomEnum::WINDOW)
            .into_iter()
            .filter(|w| self.pid(*w) == Some(pid))
            .collect()
    }

    /// Where the client windows of `pid` are.
    pub(crate) fn bounds_of(&self, pid: i32) -> Vec<Rect> {
        self.windows_of(pid)
            .into_iter()
            .filter_map(|w| self.bounds(w))
            .collect()
    }

    /// The pids that own a client window.
    pub(crate) fn pids(&self) -> Vec<i32> {
        let mut pids: Vec<i32> = self
            .cardinals(self.root, self.atoms.client_list, AtomEnum::WINDOW)
            .into_iter()
            .filter_map(|w| self.pid(w))
            .collect();
        pids.sort_unstable();
        pids.dedup();
        pids
    }

    fn message(&self, window: XWindow, kind: Atom, data: [u32; 5]) -> Result<(), Error> {
        let event = ClientMessageEvent::new(32, window, kind, data);
        let mask = EventMask::SUBSTRUCTURE_REDIRECT | EventMask::SUBSTRUCTURE_NOTIFY;
        self.conn
            .send_event(false, self.root, mask, event)
            .map_err(|e| failed("asking the window manager", e))?;
        self.conn
            .flush()
            .map_err(|e| failed("asking the window manager", e))
    }

    /// Activate (`_NET_ACTIVE_WINDOW`, as a pager asks), iconify (`WM_CHANGE_STATE`) or close
    /// (`_NET_CLOSE_WINDOW`, as the title bar's Close does, so the app may ask to save) every
    /// window of `pid`; activation raises the frontmost one only.
    pub(crate) fn act(&self, pid: i32, op: crate::apps::AppOp) -> Result<(), Error> {
        use crate::apps::AppOp;
        let windows = self.windows_of(pid);
        if windows.is_empty() {
            return Err(not_found(format!(
                "the app of pid {pid} has no window on this display"
            )));
        }
        match op {
            AppOp::Activate => {
                let front = *windows.last().unwrap_or(&windows[0]);
                self.message(front, self.atoms.active, [2, 0, 0, 0, 0])
            }
            AppOp::Hide => windows
                .iter()
                .try_for_each(|w| self.message(*w, self.atoms.change_state, [3, 0, 0, 0, 0])),
            AppOp::Quit => windows
                .iter()
                .try_for_each(|w| self.message(*w, self.atoms.close, [0, 2, 0, 0, 0])),
        }
    }

    pub(crate) fn pointer(&self) -> Result<Point, Error> {
        let reply = self
            .conn
            .query_pointer(self.root)
            .map_err(|e| failed("reading the pointer", e))?
            .reply()
            .map_err(|e| failed("reading the pointer", e))?;
        Ok(Point::new(reply.root_x.into(), reply.root_y.into()))
    }

    /// How long ago the last input reached the X server (MIT-SCREEN-SAVER), XTest's included
    /// (ADR 0784).
    pub(crate) fn input_age(&self) -> Result<std::time::Duration, Error> {
        use x11rb::protocol::screensaver::ConnectionExt as _;
        let reply = self
            .conn
            .screensaver_query_info(self.root)
            .map_err(|e| failed("reading when input last came", e))?
            .reply()
            .map_err(|e| failed("reading when input last came", e))?;
        Ok(std::time::Duration::from_millis(u64::from(
            reply.ms_since_user_input,
        )))
    }

    /// The root window's pixels in `area`.
    fn grab(&self, area: Rect) -> Result<Image, Error> {
        let what = "a screenshot";
        let (x, y) = (coordinate(area.x), coordinate(area.y));
        let (w, h) = (length(area.width), length(area.height));
        let reply = self
            .conn
            .get_image(ImageFormat::Z_PIXMAP, self.root, x, y, w, h, !0)
            .map_err(|e| failed(what, e))?
            .reply()
            .map_err(|e| failed(what, e))?;
        let format = self
            .conn
            .setup()
            .pixmap_formats
            .iter()
            .find(|f| f.depth == reply.depth)
            .ok_or_else(|| {
                invalid(format!(
                    "the X server has no format for depth {}",
                    reply.depth
                ))
            })?;
        if self.conn.setup().image_byte_order != x11rb::protocol::xproto::ImageOrder::LSB_FIRST {
            return Err(Error::new(
                ErrorCode::Unsupported,
                "the X server sends its pixels most significant byte first, which cannot be captured",
            ));
        }
        pixels::from_x(
            &reply.data,
            w.into(),
            h.into(),
            format.bits_per_pixel,
            format.scanline_pad,
        )
    }

    pub(crate) fn screenshot(&self, capture: &Capture) -> Result<Screenshot, Error> {
        let displays = self.displays()?;
        let bounds = match capture.target {
            Target::MainDisplay => displays[0].bounds,
            Target::Display(id) => displays
                .iter()
                .find(|d| d.id == id)
                .map(|d| d.bounds)
                .ok_or_else(|| not_found(format!("there is no display {id}")))?,
            Target::Window(id) => self
                .bounds(id)
                .ok_or_else(|| not_found(format!("there is no window {id}")))?,
            Target::Region(region) => region,
        };
        let screen = displays
            .iter()
            .fold(Rect::default(), |all, d| union(all, d.bounds));
        let bounds =
            clip(bounds, screen).ok_or_else(|| invalid(format!("{bounds} is off the screen")))?;
        let (width, height) = capture.pixels(bounds, 1.0)?;
        let image = self.grab(bounds)?.scaled(width, height);
        Screenshot::from_rgba(image.width, image.height, &image.rgba, bounds)
    }
}

fn union(a: Rect, b: Rect) -> Rect {
    if !a.is_usable() {
        return b;
    }
    let (x, y) = (a.x.min(b.x), a.y.min(b.y));
    let right = (a.x + a.width).max(b.x + b.width);
    let bottom = (a.y + a.height).max(b.y + b.height);
    Rect::new(x, y, right - x, bottom - y)
}

/// `area` within `screen`, in whole pixels.
fn clip(area: Rect, screen: Rect) -> Option<Rect> {
    let x = area.x.max(screen.x).floor();
    let y = area.y.max(screen.y).floor();
    let right = (area.x + area.width).min(screen.x + screen.width).ceil();
    let bottom = (area.y + area.height).min(screen.y + screen.height).ceil();
    let clipped = Rect::new(x, y, right - x, bottom - y);
    clipped.is_usable().then_some(clipped)
}
