//! `Windows`, the `Computer` of a Windows desk: each call enters a session (COM, per-monitor DPI
//! awareness) and hands over to the module that speaks to the OS.

use super::{apps, capture, events, process, screen, session, uia, uia_act};
use crate::apps::{App, AppOp, Launch};
use crate::ax::{AxAction, Budget, Element, ElementRef, Query, Setting, Tree};
use crate::input::Event;
use crate::permissions::{Permission, Permissions};
use crate::screen::{Capture, Display, Screenshot, Window, WindowScope};
use crate::{Computer, Error, ErrorCode, Focus, Permit, Point};

pub(crate) struct Windows;

impl Windows {
    pub(crate) fn new() -> Self {
        Self
    }
}

impl Computer for Windows {
    /// Windows asks for no grant to read other apps' interfaces, post input or capture the
    /// screen: both are granted. What it refuses, driving an app above the desk's integrity
    /// level, each call says itself.
    fn permissions(&self) -> Result<Permissions, Error> {
        Ok(Permissions {
            accessibility: true,
            screen_recording: true,
            bundle_id: process::own_file_name(),
        })
    }

    fn request(&self, _: Permission) -> Result<bool, Error> {
        Ok(true)
    }

    fn open_settings(&self, permission: Permission) -> Result<(), Error> {
        Err(Error::new(
            ErrorCode::Unsupported,
            format!(
                "Windows has no setting for {}: the desk needs no grant for it",
                permission.label()
            ),
        ))
    }

    fn displays(&self) -> Result<Vec<Display>, Error> {
        let _session = session::enter();
        screen::displays()
    }

    fn windows(&self, scope: WindowScope) -> Result<Vec<Window>, Error> {
        let _session = session::enter();
        Ok(screen::windows(scope))
    }

    fn window_at(&self, point: Point) -> Result<Option<Window>, Error> {
        let _session = session::enter();
        let id = screen::id(events::window_at(point));
        let windows = screen::windows(WindowScope::OnScreen);
        Ok(windows.into_iter().find(|window| window.id == id))
    }

    fn screenshot(&self, capture: &Capture) -> Result<Screenshot, Error> {
        let _session = session::enter();
        capture::screenshot(capture)
    }

    fn focused(&self) -> Result<Focus, Error> {
        let _session = session::enter();
        uia_act::focused()
    }

    fn tree(&self, root: &ElementRef, budget: Budget) -> Result<Tree, Error> {
        let _session = session::enter();
        uia::tree(root, budget)
    }

    fn find(
        &self,
        root: &ElementRef,
        query: &Query,
        budget: Budget,
    ) -> Result<Vec<Element>, Error> {
        let _session = session::enter();
        uia::find(root, query, budget)
    }

    fn apps(&self) -> Result<Vec<App>, Error> {
        let _session = session::enter();
        Ok(apps::running())
    }

    fn pointer_position(&self) -> Result<Point, Error> {
        let _session = session::enter();
        events::pointer_position()
    }

    fn input_age(&self) -> Result<std::time::Duration, Error> {
        events::input_age()
    }

    fn pressing(&self) -> Result<bool, Error> {
        Ok(events::pressing())
    }

    fn post(&self, event: &Event, _: &Permit) -> Result<(), Error> {
        let _session = session::enter();
        events::post(event)
    }

    fn perform(
        &self,
        element: &ElementRef,
        action: AxAction,
        _: &Permit,
    ) -> Result<Element, Error> {
        let _session = session::enter();
        uia_act::perform(element, action)
    }

    fn set(&self, element: &ElementRef, setting: &Setting, _: &Permit) -> Result<Element, Error> {
        let _session = session::enter();
        uia_act::set(element, setting)
    }

    fn launch(&self, launch: &Launch, _: &Permit) -> Result<App, Error> {
        let _session = session::enter();
        apps::launch(launch)
    }

    fn app(&self, pid: i32, op: AppOp, _: &Permit) -> Result<App, Error> {
        let _session = session::enter();
        apps::act(pid, op)
    }
}
