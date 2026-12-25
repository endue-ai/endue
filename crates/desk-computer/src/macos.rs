//! The macOS computer: Accessibility (AXUIElement) for the interface tree and its actions, CGEvent
//! for input, CoreGraphics for displays and the window list, ScreenCaptureKit for screenshots
//! (CGWindowListCreateImage before macOS 14), and NSWorkspace for apps and System Settings.
//!
//! This is the one module in desk-computer allowed `unsafe` (the workspace denies it everywhere
//! else). The C APIs take out-pointers, and the generated Objective-C bindings mark ScreenCaptureKit
//! methods `unsafe` because their contracts cannot be proven; each block calls one function with
//! the arguments its documentation asks for. Nothing unsafe leaves the module: `MacOs` is a safe
//! `Computer`, and each call checks the TCC permission it needs before it reaches the OS, because
//! without Accessibility the OS drops posted events silently and answers AX calls with errors.
#![allow(unsafe_code)]

use crate::apps::{App, AppOp, Installed, Launch};
use crate::ax::{AxAction, Budget, Element, ElementRef, Query, Setting, Tree};
use crate::front::Front;
use crate::input::Event;
use crate::inside::Inside;
use crate::open::{Open, Opener};
use crate::permissions::{Permission, Permissions, missing};
use crate::screen::{Capture, Display, Screenshot, Window, WindowAct, WindowScope};
use crate::text::{TextLine, in_order};
use crate::visit::Visit;
use crate::{Computer, Error, Focus, Permit, Rect};

mod apps;
mod arrow;
mod awake;
mod ax;
mod capture;
mod cf;
mod events;
mod focus;
mod forward;
mod front;
mod icon;
mod image;
mod inside;
mod installed;
mod layout;
mod open;
mod point;
mod screen;
mod tcc;
mod text;
#[cfg(test)]
mod timing;
mod windows;
mod work;

pub(crate) struct MacOs;

impl MacOs {
    pub(crate) fn new() -> Self {
        ax::set_timeout();
        Self
    }
}

/// Whether other apps' window titles can be read (Screen Recording).
fn screen_recording() -> bool {
    tcc::screen_recording()
}

fn require(permission: Permission, what: &str) -> Result<(), Error> {
    let granted = match permission {
        Permission::Accessibility => tcc::accessibility(false),
        Permission::ScreenRecording => tcc::screen_recording(),
    };
    if granted {
        Ok(())
    } else {
        Err(missing(permission, what))
    }
}

impl Computer for MacOs {
    fn pointer_position(&self) -> Result<crate::Point, Error> {
        events::pointer_position()
    }

    fn show_pointer(&self, show: bool) -> Result<(), Error> {
        arrow::show(show)
    }

    fn input_age(&self) -> Result<std::time::Duration, Error> {
        events::input_age()
    }

    fn typed_age(&self) -> Result<std::time::Duration, Error> {
        events::typed_age()
    }

    fn presses(&self) -> Result<u64, Error> {
        Ok(events::presses())
    }

    fn pressing(&self) -> Result<bool, Error> {
        Ok(events::pressing())
    }

    fn installed(&self) -> Result<Vec<Installed>, Error> {
        let home = desk_env::HOME.get().filter(|home| home.is_absolute());
        Ok(installed::installed(home.as_deref()))
    }

    fn read_text(&self, shot: &Screenshot) -> Result<Vec<TextLine>, Error> {
        text::read(shot).map(in_order)
    }

    fn icon(&self, bundle_id: &str, pixels: u32) -> Result<Option<Vec<u8>>, Error> {
        icon::icon(bundle_id, pixels)
    }

    fn permissions(&self) -> Result<Permissions, Error> {
        Ok(Permissions {
            accessibility: tcc::accessibility(false),
            screen_recording: tcc::screen_recording_now(),
            bundle_id: tcc::bundle_id(),
        })
    }

    fn request(&self, permission: Permission) -> Result<bool, Error> {
        Ok(match permission {
            Permission::Accessibility => tcc::accessibility(true),
            Permission::ScreenRecording => tcc::request_screen_recording(),
        })
    }

    fn open_settings(&self, permission: Permission) -> Result<(), Error> {
        tcc::open(permission.settings_url())
    }

    fn displays(&self) -> Result<Vec<Display>, Error> {
        screen::displays()
    }

    fn windows(&self, scope: WindowScope) -> Result<Vec<Window>, Error> {
        screen::windows(scope, tcc::screen_recording())
    }

    fn window_at(&self, point: crate::Point) -> Result<Option<Window>, Error> {
        point::window_at(point, tcc::screen_recording())
    }

    fn screenshot(&self, capture: &Capture) -> Result<Screenshot, Error> {
        require(Permission::ScreenRecording, "a screenshot")?;
        capture::screenshot(capture)
    }

    fn focused(&self) -> Result<Focus, Error> {
        require(Permission::Accessibility, "reading the focus")?;
        focus::focused()
    }

    fn default_button(&self, pid: i32) -> Result<Option<Element>, Error> {
        require(Permission::Accessibility, "reading the focus")?;
        Ok(focus::default_button(pid))
    }

    fn tree(&self, root: &ElementRef, budget: Budget) -> Result<Tree, Error> {
        require(Permission::Accessibility, "reading the accessibility tree")?;
        awake::wake(root.pid);
        ax::tree(root, budget)
    }

    fn find(
        &self,
        root: &ElementRef,
        query: &Query,
        budget: Budget,
    ) -> Result<Vec<Element>, Error> {
        require(Permission::Accessibility, "finding elements")?;
        awake::wake(root.pid);
        ax::find(root, query, budget)
    }

    fn apps(&self) -> Result<Vec<App>, Error> {
        Ok(apps::running())
    }

    fn front_app(&self) -> Result<Option<App>, Error> {
        Ok(apps::front())
    }

    fn element_at(&self, point: crate::Point) -> Result<Element, Error> {
        require(Permission::Accessibility, "hit-testing the screen")?;
        point::element_at(point)
    }

    fn path_at(&self, point: crate::Point) -> Result<Vec<u32>, Error> {
        require(Permission::Accessibility, "hit-testing the screen")?;
        point::path_at(point)
    }

    fn front(&self, pid: i32) -> Result<Front, Error> {
        // Without Accessibility, or when the app names no focused window, the window list gives
        // the title (with Screen Recording).
        let mut front = match tcc::accessibility(false) {
            true => front::front(pid)?,
            false => Front::default(),
        };
        if front.title.is_none() {
            let windows = self.windows(WindowScope::OnScreen)?;
            front.title = Front::from_windows(&windows, pid).title;
        }
        Ok(front)
    }

    fn post(&self, event: &Event, _: &Permit) -> Result<(), Error> {
        require(Permission::Accessibility, "synthesized input")?;
        events::post(event)
    }

    fn posts_inside(&self) -> bool {
        inside::posts_inside()
    }

    fn post_inside(&self, inside: &Inside, event: &Event, _: &Permit) -> Result<(), Error> {
        require(Permission::Accessibility, "synthesized input")?;
        inside::post(inside, event)
    }

    fn perform(
        &self,
        element: &ElementRef,
        action: AxAction,
        _: &Permit,
    ) -> Result<Element, Error> {
        require(Permission::Accessibility, "an accessibility action")?;
        ax::perform(element, action)
    }

    fn set(&self, element: &ElementRef, setting: &Setting, _: &Permit) -> Result<Element, Error> {
        require(Permission::Accessibility, "setting an attribute")?;
        ax::set(element, setting)
    }

    fn launch(&self, launch: &Launch, _: &Permit) -> Result<App, Error> {
        launch.check()?;
        apps::launch(launch)
    }

    fn app(&self, pid: i32, op: AppOp, _: &Permit) -> Result<App, Error> {
        apps::act(pid, op)
    }

    fn window(&self, id: u32, act: &WindowAct, _: &Permit) -> Result<Option<Window>, Error> {
        require(Permission::Accessibility, "acting on a window")?;
        windows::act(id, act)
    }

    fn window_button(&self, id: u32, act: &WindowAct) -> Result<Option<Rect>, Error> {
        require(Permission::Accessibility, "reading a window")?;
        windows::button(id, act)
    }

    fn opener(&self, file: &std::path::Path, app: Option<&str>) -> Result<Opener, Error> {
        open::opener(file, app)
    }

    fn open(&self, open: &Open, _: &Permit) -> Result<App, Error> {
        open::open(open)
    }

    fn browser(&self, app: Option<&str>) -> Result<Opener, Error> {
        open::browser(app)
    }

    fn visit(&self, visit: &Visit, _: &Permit) -> Result<App, Error> {
        open::visit(visit)
    }
}
