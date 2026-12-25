//! `FakeComputer`'s answers.

use std::marker::PhantomData;
use std::path::Path;

use super::apps::{frontmost, start};
use super::inside::ends;
use super::person::none;
use super::{Call, FakeComputer, State, apps, person, windows};
use crate::apps::{App, AppOp, Installed, Launch};
use crate::ax::{self, AxAction, Budget, Element, ElementRef, Node, Query, Setting, Source, Tree};
use crate::front::Front;
use crate::input::Event;
use crate::inside::Inside;
use crate::open::{Open, Opener};
use crate::permissions::{Permission, Permissions, missing};
use crate::screen::{Capture, Display, Screenshot, Window, WindowAct, WindowScope};
use crate::text::TextLine;
use crate::visit::Visit;
use crate::{Computer, Error, Focus, Permit, Rect, invalid, not_found};

/// A scripted tree as a walk source, which tells what an element offers apart, as a Mac does.
struct Scripted<'a>(PhantomData<&'a Node>);

impl<'a> Source for Scripted<'a> {
    type Handle = &'a Node;

    fn children(&mut self, of: &&'a Node) -> Vec<&'a Node> {
        of.children.iter().collect()
    }

    fn element(&mut self, of: &&'a Node) -> Element {
        let mut element = of.element.clone();
        element.actions.clear();
        element
    }

    fn actions(&mut self, of: &&'a Node) -> Option<Vec<String>> {
        Some(of.element.actions.clone())
    }
}

pub(super) fn need(state: &State, permission: Permission, what: &str) -> Result<(), Error> {
    let granted = match permission {
        Permission::Accessibility => state.accessibility,
        Permission::ScreenRecording => state.screen_recording,
    };
    if granted {
        return Ok(());
    }
    Err(missing(permission, what))
}

fn node_at<'a>(root: &'a Node, path: &[u32]) -> Option<&'a Node> {
    path.iter()
        .try_fold(root, |node, &i| node.children.get(usize::try_from(i).ok()?))
}

fn node_at_mut<'a>(root: &'a mut Node, path: &[u32]) -> Option<&'a mut Node> {
    path.iter().try_fold(root, |node, &i| {
        node.children.get_mut(usize::try_from(i).ok()?)
    })
}

fn gone(target: &ElementRef) -> Error {
    not_found(format!("there is no {}", target.describe()))
}

/// The node `target` names, checked against what it expects.
fn resolve<'a>(state: &'a State, target: &ElementRef) -> Result<&'a Node, Error> {
    let root = state.trees.get(&target.pid).ok_or_else(|| gone(target))?;
    let node = node_at(root, &target.path).ok_or_else(|| gone(target))?;
    target.check(&node.element)?;
    Ok(node)
}

/// The element at `path` of `pid`'s tree, with its path.
fn element_at(state: &State, pid: i32, path: &[u32]) -> Option<Element> {
    let node = node_at(state.trees.get(&pid)?, path)?;
    let mut element = node.element.clone();
    element.path = path.to_vec();
    Some(element)
}

impl Computer for FakeComputer {
    fn pointer_position(&self) -> Result<crate::Point, Error> {
        Ok(self.pointer())
    }

    fn show_pointer(&self, show: bool) -> Result<(), Error> {
        self.arrow(show)
    }

    fn permissions(&self) -> Result<Permissions, Error> {
        let state = self.record(Call::Permissions);
        Ok(Permissions {
            accessibility: state.accessibility,
            screen_recording: state.screen_recording,
            bundle_id: None,
        })
    }

    fn request(&self, permission: Permission) -> Result<bool, Error> {
        let mut state = self.record(Call::Request(permission));
        let answer = state.answer;
        let granted = match permission {
            Permission::Accessibility => &mut state.accessibility,
            Permission::ScreenRecording => &mut state.screen_recording,
        };
        *granted |= answer;
        Ok(*granted)
    }

    fn open_settings(&self, permission: Permission) -> Result<(), Error> {
        drop(self.record(Call::OpenSettings(permission)));
        Ok(())
    }

    fn displays(&self) -> Result<Vec<Display>, Error> {
        Ok(self.record(Call::Displays).displays.clone())
    }

    fn windows(&self, scope: WindowScope) -> Result<Vec<Window>, Error> {
        let state = self.record(Call::Windows(scope));
        let titles = state.screen_recording;
        Ok(state
            .windows
            .iter()
            .filter(|w| scope == WindowScope::All || w.on_screen)
            .cloned()
            .map(|mut window| {
                if !titles {
                    window.title = None;
                }
                window
            })
            .collect())
    }

    fn window_at(&self, point: crate::Point) -> Result<Option<Window>, Error> {
        let mut windows = self.windows(WindowScope::OnScreen)?;
        let through = &self.state().through;
        windows.retain(|window| !through.contains(&window.id));
        Ok(Window::first_at(windows, point))
    }

    fn screenshot(&self, capture: &Capture) -> Result<Screenshot, Error> {
        let state = self.record(Call::Screenshot(*capture));
        need(&state, Permission::ScreenRecording, "a screenshot")?;
        self.picture(state, capture.target)
    }

    fn focused(&self) -> Result<Focus, Error> {
        let state = self.record(Call::Focused);
        need(&state, Permission::Accessibility, "reading the focus")?;
        let app = frontmost(&state)
            .cloned()
            .ok_or_else(|| not_found("no app is frontmost"))?;
        let at = |path: &Option<Vec<u32>>| {
            path.as_deref()
                .and_then(|path| element_at(&state, app.pid, path))
        };
        Ok(Focus {
            window: at(&state.focus.0),
            element: at(&state.focus.1),
            app,
        })
    }

    fn element_at(&self, point: crate::Point) -> Result<Element, Error> {
        let state = self.record(Call::ElementAt(point));
        need(&state, Permission::Accessibility, "hit-testing the screen")?;
        let hit = state.hits.iter().find(|(rect, _)| rect.contains(point));
        hit.map(|(_, element)| element.clone())
            .ok_or_else(|| not_found("nothing is under that point"))
    }

    /// The deepest element of the front app's tree whose frame holds the point.
    fn path_at(&self, point: crate::Point) -> Result<Vec<u32>, Error> {
        let pid = frontmost(&self.state()).map(|app| app.pid).unwrap_or(0);
        let tree = self.tree(
            &ElementRef::app(pid),
            Budget::new(ax::MAX_DEPTH, ax::MAX_NODES),
        )?;
        let under = |node: &&Node| node.element.frame.is_some_and(|f| f.contains(point));
        let deepest = tree.root.flatten().into_iter().rfind(under);
        deepest
            .map(|node| node.element.path.clone())
            .ok_or_else(|| not_found("nothing is under that point"))
    }

    fn default_button(&self, pid: i32) -> Result<Option<Element>, Error> {
        let state = self.state();
        need(&state, Permission::Accessibility, "reading the focus")?;
        let path = state.default_button.as_deref();
        Ok(path.and_then(|path| element_at(&state, pid, path)))
    }

    fn front(&self, pid: i32) -> Result<Front, Error> {
        let mut state = self.record(Call::Front(pid));
        if state.accessibility
            && let Some(front) = person::front(&mut state, pid)
        {
            return front;
        }
        let titles = state.screen_recording;
        let mut front = Front::from_windows(&state.windows, pid);
        if !titles {
            front.title = None;
        }
        Ok(front)
    }

    fn tree(&self, root: &ElementRef, budget: Budget) -> Result<Tree, Error> {
        let state = self.record(Call::Tree(root.clone(), budget));
        need(
            &state,
            Permission::Accessibility,
            "reading the accessibility tree",
        )?;
        let node = resolve(&state, root)?;
        Ok(ax::tree(
            &mut Scripted(PhantomData),
            root.pid,
            node,
            root.path.clone(),
            budget,
        ))
    }

    fn find(
        &self,
        root: &ElementRef,
        query: &Query,
        budget: Budget,
    ) -> Result<Vec<Element>, Error> {
        let state = self.record(Call::Find(root.clone(), query.clone(), budget));
        need(&state, Permission::Accessibility, "finding elements")?;
        let node = resolve(&state, root)?;
        Ok(ax::find(
            &mut Scripted(PhantomData),
            node,
            root.path.clone(),
            query,
            budget,
        ))
    }

    fn apps(&self) -> Result<Vec<App>, Error> {
        Ok(self.record(Call::Apps).apps.clone())
    }

    fn input_age(&self) -> Result<std::time::Duration, Error> {
        let state = self.state();
        let own = state.calls.iter();
        let own = own.filter(|(_, call)| state.counts_own && matches!(call, Call::Post(_)));
        let came = state.touches.iter().copied().chain(own.map(|(at, _)| *at));
        self.since(came)
    }

    fn typed_age(&self) -> Result<std::time::Duration, Error> {
        self.since(self.state().typed.iter().copied())
    }

    fn presses(&self) -> Result<u64, Error> {
        Ok(self.state().presses)
    }

    fn pressing(&self) -> Result<bool, Error> {
        Ok(self.state().pressing)
    }

    fn settle(&self) -> std::time::Duration {
        self.state().settle
    }

    fn installed(&self) -> Result<Vec<Installed>, Error> {
        let state = self.record(Call::Installed);
        state.listed.clone().ok_or_else(|| none("installed apps"))
    }

    fn icon(&self, bundle_id: &str, pixels: u32) -> Result<Option<Vec<u8>>, Error> {
        let state = self.record(Call::Icon(bundle_id.to_owned(), pixels));
        // A fake given no icons stands for a computer that cannot draw them.
        if state.icons.is_empty() {
            return Err(none("app icons"));
        }
        Ok(state.icons.get(bundle_id).cloned())
    }

    fn read_text(&self, _: &Screenshot) -> Result<Vec<TextLine>, Error> {
        let state = self.record(Call::ReadText);
        state.text.clone().ok_or_else(|| none("text recognition"))
    }

    fn front_app(&self) -> Result<Option<App>, Error> {
        let state = self.record(Call::FrontApp);
        Ok(state.apps.iter().find(|app| app.active).cloned())
    }

    fn post(&self, event: &Event, _: &Permit) -> Result<(), Error> {
        let mut state = self.record(Call::Post(event.clone()));
        need(&state, Permission::Accessibility, "synthesized input")?;
        if let Some(at) = event.place() {
            state.pointer = at;
        }
        drop(state);
        if ends(event) {
            self.changed();
        }
        Ok(())
    }

    fn posts_inside(&self) -> bool {
        self.state().inside
    }

    fn post_inside(&self, inside: &Inside, event: &Event, _: &Permit) -> Result<(), Error> {
        self.goes_inside(inside, event)
    }

    fn perform(&self, target: &ElementRef, action: AxAction, _: &Permit) -> Result<Element, Error> {
        let state = self.record(Call::Perform(target.clone(), action));
        need(&state, Permission::Accessibility, "an accessibility action")?;
        let node = resolve(&state, target)?;
        let actions = &node.element.actions;
        if !actions.is_empty() && !actions.iter().any(|a| a == action.name()) {
            return Err(invalid(format!(
                "{} ({}) does not offer {}",
                target.describe(),
                node.element.role,
                action.name()
            )));
        }
        let mut element = node.element.clone();
        element.path = target.path.clone();
        drop(state);
        self.changed();
        Ok(element)
    }

    fn set(&self, target: &ElementRef, setting: &Setting, _: &Permit) -> Result<Element, Error> {
        let mut state = self.record(Call::Set(target.clone(), setting.clone()));
        need(&state, Permission::Accessibility, "setting an attribute")?;
        resolve(&state, target)?;
        let root = state
            .trees
            .get_mut(&target.pid)
            .ok_or_else(|| gone(target))?;
        let node = node_at_mut(root, &target.path).ok_or_else(|| gone(target))?;
        match setting {
            Setting::Value(value) => node.element.value = Some(value.clone()),
            Setting::Focused(focused) => node.element.focused = *focused,
        }
        let mut element = node.element.clone();
        element.path = target.path.clone();
        Ok(element)
    }

    fn launch(&self, launch: &Launch, _: &Permit) -> Result<App, Error> {
        let mut state = self.record(Call::Launch(launch.clone()));
        start(&mut state, launch)
    }

    fn app(&self, pid: i32, op: AppOp, _: &Permit) -> Result<App, Error> {
        apps::act(&mut self.record(Call::App(pid, op)), pid, op)
    }

    fn window(&self, id: u32, act: &WindowAct, _: &Permit) -> Result<Option<Window>, Error> {
        let mut state = self.record(Call::Window(id, *act));
        need(&state, Permission::Accessibility, "acting on a window")?;
        windows::act(&mut state, id, act)
    }

    fn window_button(&self, id: u32, act: &WindowAct) -> Result<Option<Rect>, Error> {
        Ok(windows::button(&self.state(), id, act))
    }

    fn opener(&self, file: &Path, app: Option<&str>) -> Result<Opener, Error> {
        windows::opener(&self.state(), file, app)
    }

    fn open(&self, open: &Open, _: &Permit) -> Result<App, Error> {
        let mut state = self.record(Call::Open(open.clone()));
        start(&mut state, &Launch::BundleId(open.app.bundle_id.clone()))
    }

    fn browser(&self, app: Option<&str>) -> Result<Opener, Error> {
        apps::browser(&self.state(), app)
    }

    fn visit(&self, visit: &Visit, _: &Permit) -> Result<App, Error> {
        let mut state = self.record(Call::Visit(visit.clone()));
        start(
            &mut state,
            &Launch::BundleId(visit.browser.bundle_id.clone()),
        )
    }
}
