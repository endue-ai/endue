//! The Linux computer (ADR 0491): the accessibility bus (AT-SPI over D-Bus) for the interface
//! tree, its actions and the focus, in every session; the screen and input through the desktop
//! portal on Wayland (RemoteDesktop with a ScreenCast source, and Screenshot), and directly on
//! X11 (XTest, GetImage, RandR, EWMH). Which one is the session's: `session`.
//!
//! What a session cannot do is answered per call, in words the person can act on: no session at
//! all, no portal on this compositor, an app that exposes no tree, a dialog cancelled. Nothing
//! here is `unsafe`: zbus and x11rb are pure Rust. Connections open on first use and are kept.

use std::sync::Mutex;

use crate::apps::{App, AppOp, Installed, Launch};
use crate::ax::{AxAction, Budget, Element, ElementRef, Query, Setting, Tree};
use crate::input::Event;
use crate::permissions::{Permission, Permissions};
use crate::screen::{Capture, Display, Screenshot, Window, WindowScope};
use crate::{Computer, Error, ErrorCode, Focus, Permit, Point, Rect};

mod a11y;
mod a11y_act;
mod apps;
mod atspi;
mod bus;
mod desktop;
mod frames;
mod installed;
mod keysyms;
mod numbers;
mod parts;
mod pixels;
mod place;
mod portal;
mod remote;
mod roles;
mod session;
mod token;
mod wayland;
mod x11;
mod x11_front;
mod x11_input;
mod x11_shape;

use parts::Parts;
use session::{Session, Vars};

pub(crate) struct Linux {
    session: Session,
    parts: Mutex<Parts>,
}

impl Linux {
    pub(crate) fn new() -> Self {
        Self::in_session(Session::detect(&Vars::read()))
    }

    fn in_session(session: Session) -> Self {
        Self {
            session,
            parts: Mutex::new(Parts::default()),
        }
    }

    fn graphical(&self) -> Result<Session, Error> {
        match self.session {
            Session::None => Err(session::no_session()),
            session => Ok(session),
        }
    }

    /// Whether input can be sent now without asking the person.
    fn input_ready(&self) -> Result<bool, Error> {
        Ok(match self.graphical()? {
            Session::X11 => self.x11()?.has_xtest(),
            _ => {
                let remote = self.remote()?;
                remote.version().is_some() && remote.allowed()
            }
        })
    }

    fn running_apps(&self) -> Result<Vec<App>, Error> {
        let session = self.graphical()?;
        let listed = self.a11y().and_then(|a11y| a11y.apps());
        let mut apps: Vec<App> = match &listed {
            Ok(listed) => listed
                .iter()
                .map(|(pid, name, active)| apps::describe(*pid, Some(name.clone()), *active))
                .collect(),
            Err(_) => Vec::new(),
        };
        if session == Session::X11 {
            let x11 = self.x11()?;
            let active = x11.active_pid();
            for app in &mut apps {
                app.active = Some(app.pid) == active;
            }
            for pid in x11.pids() {
                if !apps.iter().any(|a| a.pid == pid) {
                    apps.push(apps::describe(pid, None, Some(pid) == active));
                }
            }
        } else {
            listed?;
        }
        apps.sort_by_key(|app| app.pid);
        apps.dedup_by_key(|app| app.pid);
        Ok(apps)
    }
}

/// `unsupported`: what a Wayland session keeps from every app.
fn untold(what: &str) -> Error {
    let why = format!("Wayland does not tell an app {what}");
    Error::new(ErrorCode::Unsupported, why)
}

impl Computer for Linux {
    fn permissions(&self) -> Result<Permissions, Error> {
        let session = self.graphical()?;
        // Without a session bus no app tells its controls: the screen can still be seen.
        let (reachable, enabled) = self.a11y().map_or((false, false), |a11y| a11y.status());
        let screen_recording = match session {
            Session::X11 => self.x11().is_ok(),
            _ => wayland::has_screenshot(&self.dbus()?),
        };
        Ok(Permissions {
            accessibility: reachable && enabled && self.input_ready().unwrap_or(false),
            screen_recording,
            bundle_id: None,
        })
    }

    fn request(&self, permission: Permission) -> Result<bool, Error> {
        let session = self.graphical()?;
        match permission {
            Permission::Accessibility => {
                self.a11y()?.enable()?;
                if session == Session::Wayland {
                    self.remote()?.streams()?;
                }
                Ok(self.permissions()?.accessibility)
            }
            Permission::ScreenRecording => match session {
                Session::X11 => Ok(self.x11().is_ok()),
                _ => match wayland::grab(&self.dbus()?) {
                    Ok(_) => Ok(true),
                    Err(e)
                        if matches!(e.code, ErrorCode::Cancelled | ErrorCode::PermissionDenied) =>
                    {
                        Ok(false)
                    }
                    Err(e) => Err(e),
                },
            },
        }
    }

    fn open_settings(&self, permission: Permission) -> Result<(), Error> {
        self.graphical()?;
        let what = match permission {
            Permission::Accessibility => {
                "turn on assistive technologies in the desktop's accessibility settings, and \
                 request the Accessibility permission: on Wayland the desktop then asks to let \
                 the desk control input"
            }
            Permission::ScreenRecording => {
                "request the Screen Recording permission: on Wayland the desktop asks when the \
                 desk first takes a screenshot; X11 asks nothing"
            }
        };
        Err(Error::new(
            ErrorCode::Unsupported,
            format!(
                "Linux has no settings page that grants {}; {what}",
                permission.label()
            ),
        ))
    }

    fn displays(&self) -> Result<Vec<Display>, Error> {
        match self.graphical()? {
            Session::X11 => self.x11()?.displays(),
            _ => wayland::displays(self.remote()?.as_ref()),
        }
    }

    fn windows(&self, scope: WindowScope) -> Result<Vec<Window>, Error> {
        if self.graphical()? == Session::X11 {
            return self.x11()?.windows(scope);
        }
        let windows = self.a11y()?.windows()?;
        Ok(windows
            .into_iter()
            .enumerate()
            .map(|(index, (pid, app, element))| Window {
                id: u32::try_from(index + 1).unwrap_or(u32::MAX),
                pid,
                app,
                bundle_id: apps::desktop_id_of(pid),
                title: element.title,
                bounds: element
                    .frame
                    .unwrap_or_else(|| Rect::new(0.0, 0.0, 0.0, 0.0)),
                layer: 0,
                on_screen: true,
                alpha: 1.0,
            })
            .collect())
    }

    fn window_at(&self, point: Point) -> Result<Option<Window>, Error> {
        match self.graphical()? {
            Session::X11 => self.x11()?.window_at(point),
            _ => Ok(Window::first_at(
                self.windows(WindowScope::OnScreen)?,
                point,
            )),
        }
    }

    fn screenshot(&self, capture: &Capture) -> Result<Screenshot, Error> {
        match self.graphical()? {
            Session::X11 => self.x11()?.screenshot(capture),
            _ => wayland::screenshot(&self.dbus()?, self.remote()?.as_ref(), capture),
        }
    }

    fn focused(&self) -> Result<Focus, Error> {
        let session = self.graphical()?;
        let front = match session {
            Session::X11 => self.x11()?.active_pid(),
            _ => None,
        };
        match self.a11y().and_then(|a11y| a11y.focused(front)) {
            Ok((pid, mut window, mut element)) => {
                self.place(pid, window.iter_mut().chain(element.iter_mut()));
                Ok(Focus {
                    app: apps::describe(pid, None, true),
                    window,
                    element,
                })
            }
            Err(error) if session == Session::X11 => {
                let pid = front.ok_or(error)?;
                Ok(Focus {
                    app: apps::describe(pid, None, true),
                    window: None,
                    element: None,
                })
            }
            Err(error) => Err(error),
        }
    }

    fn tree(&self, root: &ElementRef, budget: Budget) -> Result<Tree, Error> {
        let mut tree = self.a11y()?.tree(root, budget)?;
        if let Some(&window) = root.path.first() {
            if let Some(by) = self.offsets(root.pid, &[window]).get(&window) {
                frames::shift_node(&mut tree.root, *by);
            }
        } else {
            let windows: Vec<u32> = (0..numbers::position(tree.root.children.len())).collect();
            let offsets = self.offsets(root.pid, &windows);
            for (index, child) in tree.root.children.iter_mut().enumerate() {
                if let Some(by) = offsets.get(&numbers::position(index)) {
                    frames::shift_node(child, *by);
                }
            }
        }
        Ok(tree)
    }

    fn find(
        &self,
        root: &ElementRef,
        query: &Query,
        budget: Budget,
    ) -> Result<Vec<Element>, Error> {
        let mut found = self.a11y()?.find(root, query, budget)?;
        self.place(root.pid, found.iter_mut());
        Ok(found)
    }

    fn apps(&self) -> Result<Vec<App>, Error> {
        self.running_apps()
    }

    fn pointer_position(&self) -> Result<Point, Error> {
        match self.graphical()? {
            Session::X11 => self.x11()?.pointer(),
            _ => Err(untold("where the pointer is; take a screenshot instead")),
        }
    }

    fn input_age(&self) -> Result<std::time::Duration, Error> {
        match self.graphical()? {
            Session::X11 => self.x11()?.input_age(),
            _ => Err(untold("when input last came")),
        }
    }

    fn pressing(&self) -> Result<bool, Error> {
        match self.graphical()? {
            Session::X11 => self.x11()?.pressing(),
            _ => Err(untold("whether a button is down")),
        }
    }

    fn installed(&self) -> Result<Vec<Installed>, Error> {
        Ok(installed::installed(&desktop::data_dirs()))
    }

    fn post(&self, event: &Event, _: &Permit) -> Result<(), Error> {
        match self.graphical()? {
            Session::X11 => {
                let x11 = self.x11()?;
                if !x11.has_xtest() {
                    return Err(Error::new(
                        ErrorCode::Unsupported,
                        "the X server has no XTest extension, so input cannot be sent; enable \
                         it in the X server's configuration",
                    ));
                }
                x11.post(event)
            }
            _ => {
                let remote = self.remote()?;
                if !remote.allowed() {
                    return Err(wayland::not_allowed("synthesized input"));
                }
                remote.post(event)
            }
        }
    }

    fn perform(
        &self,
        element: &ElementRef,
        action: AxAction,
        _: &Permit,
    ) -> Result<Element, Error> {
        let mut done = self.a11y()?.perform(element, action)?;
        self.place(element.pid, [&mut done]);
        Ok(done)
    }

    fn set(&self, element: &ElementRef, setting: &Setting, _: &Permit) -> Result<Element, Error> {
        let mut done = self.a11y()?.set(element, setting)?;
        self.place(element.pid, [&mut done]);
        Ok(done)
    }

    fn launch(&self, launch: &Launch, permit: &Permit) -> Result<App, Error> {
        self.graphical()?;
        launch.check()?;
        let (app, running) = apps::launch(launch, || self.running_apps().unwrap_or_default())?;
        if running {
            return self.app(app.pid, AppOp::Activate, permit);
        }
        Ok(app)
    }

    fn app(&self, pid: i32, op: AppOp, _: &Permit) -> Result<App, Error> {
        let session = self.graphical()?;
        let mut app = self
            .running_apps()?
            .into_iter()
            .find(|app| app.pid == pid)
            .ok_or_else(|| crate::not_found(format!("no app runs with pid {pid}")))?;
        match (session, op) {
            (Session::X11, op) => self.x11()?.act(&mut app, op)?,
            (_, AppOp::Activate) => self.a11y()?.raise(pid)?,
            (_, op) => {
                let why = format!(
                    "Wayland does not let one app {} another; ask the person, or use the app's \
                     own menu through its accessibility tree",
                    op.verb()
                );
                return Err(Error::new(ErrorCode::Unsupported, why));
            }
        }
        Ok(app)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn without_a_session_nothing_is_reached() {
        let linux = Linux::in_session(Session::None);
        let error = linux.permissions().unwrap_err();
        assert_eq!(error.code, ErrorCode::Unsupported);
        assert!(error.message.contains("WAYLAND_DISPLAY"));
        assert!(linux.parts().dbus.is_none() && linux.parts().x11.is_none());
        assert_eq!(linux.apps().unwrap_err().code, ErrorCode::Unsupported);
    }
}
