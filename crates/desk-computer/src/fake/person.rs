//! What happens on a `FakeComputer` while a test runs: the person's hands on it, and what an act
//! changes.

use std::sync::MutexGuard;
use std::time::Duration;

use super::apps::start;
use super::{Call, FakeComputer, State};
use crate::apps::{App, Installed, Launch};
use crate::ax::{Element, Node};
use crate::front::Front;
use crate::screen::{Display, Screenshot, Target, Window};
use crate::text::TextLine;
use crate::{Error, ErrorCode, Point, Rect, not_found};

impl FakeComputer {
    /// The person touches the keyboard or pointer now, on the fake's clock.
    pub fn touch(&self) {
        let at = self.clock.as_ref().map(|c| c.now()).unwrap_or_default();
        self.state().touches.push(at);
    }

    /// The person presses the pointer's button at `at`, as watching counts it (ADR 0851): the
    /// pointer moves there and the count of presses goes up.
    pub fn press_at(&self, at: Point) {
        let mut state = self.state();
        state.pointer = at;
        state.presses += 1;
    }

    /// The focus moves, as the person moves it: the active app's window and element by path.
    pub fn move_focus(&self, window: Option<Vec<u32>>, element: Option<Vec<u32>>) {
        self.state().focus = (window, element);
    }

    /// The person types into the element at `path` of `pid`'s tree: its value is `value` now.
    pub fn type_into(&self, pid: i32, path: &[u32], value: &str) {
        let mut state = self.state();
        let node = state.trees.get_mut(&pid).and_then(|root| {
            path.iter().try_fold(root, |node, &i| {
                node.children.get_mut(usize::try_from(i).ok()?)
            })
        });
        if let Some(node) = node {
            node.element.value = Some(value.to_owned());
        }
    }

    /// The person holds the pointer's button down, or lets it go (`pressing`, ADR 0899).
    pub fn hold_button(&self, down: bool) {
        self.state().pressing = down;
    }

    /// Whether the person sees the system's pointer now (`show_pointer`, ADR 0925).
    pub fn sees_pointer(&self) -> bool {
        !self.state().hidden
    }

    /// The system refuses to hide or show the pointer from now on, or does it again.
    pub fn refuses_pointer(&self, refuses: bool) {
        self.state().keeps_pointer = refuses;
    }

    /// `show_pointer`, recorded.
    pub(super) fn arrow(&self, show: bool) -> Result<(), Error> {
        let mut state = self.record(Call::ShowPointer(show));
        if state.keeps_pointer {
            return Err(none("way to hide the pointer"));
        }
        state.hidden = !show;
        Ok(())
    }

    /// The person plugs a display in or out, or moves one: these are the displays now.
    pub fn arrange(&self, displays: Vec<Display>) {
        self.state().displays = displays;
    }

    /// The windows from now on, front to back: one opened, closed or came over another.
    pub fn set_windows(&self, windows: Vec<Window>) {
        self.state().windows = windows;
    }

    /// The person opens the app `bundle_id`, which runs or is installed: it is in front then.
    pub fn starts(&self, bundle_id: &str) -> Result<App, Error> {
        start(&mut self.state(), &Launch::BundleId(bundle_id.to_owned()))
    }

    /// The app `pid` quits, and its windows go with it.
    pub fn quits(&self, pid: i32) {
        let mut state = self.state();
        state.apps.retain(|app| app.pid != pid);
        state.windows.retain(|window| window.pid != pid);
    }

    /// The windows with these ids let every press through, as an overlay does.
    pub fn lets_through(&self, ids: Vec<u32>) {
        self.state().through = ids;
    }

    /// `element` is what is under any point of `rect` from now on, over what was there.
    pub fn put_under(&self, rect: Rect, element: Element) {
        self.state().hits.insert(0, (rect, element));
    }

    /// `pid` shows `root` from now on, as an app that changed by itself.
    pub fn show(&self, pid: i32, root: Node) {
        self.state().trees.insert(pid, root);
    }

    /// `target` looks like `shot` from now on.
    pub fn paint(&self, target: Target, shot: Screenshot) {
        let mut state = self.state();
        state.shots.retain(|(painted, _)| *painted != target);
        state.shots.push((target, shot));
    }

    /// The next act changes what `pid` shows to `root`; called again, the act after it.
    pub fn after(&self, pid: i32, root: Node) {
        self.state().after.push((pid, root));
    }

    /// `after`, on the fake before it is shared.
    pub fn with_after(self, pid: i32, root: Node) -> Self {
        self.after(pid, root);
        self
    }

    /// `pid` shows `fronts` from now on, one after another, a reading each, and then the last one: a page
    /// that takes its time to come.
    pub fn comes_to(&self, pid: i32, fronts: Vec<Result<Front, Error>>) {
        self.state().fronts.insert(pid, fronts);
    }

    /// The next act leaves these windows on the screen: a click opened one.
    pub fn brings(&self, windows: Vec<Window>) {
        self.state().brings = Some(windows);
    }

    /// The next act leaves the keys on the element at `path` of the active app, as a Tab does.
    pub fn leads_to(&self, path: Vec<u32>) {
        self.state().leads = Some(path);
    }

    /// The windows once the next screenshot is taken: one came up meanwhile.
    pub fn opens(&self, windows: Vec<Window>) {
        self.state().opens = Some(windows);
    }

    /// The apps `installed` lists; without this the fake answers `unsupported`.
    pub fn with_listed(self, apps: Vec<Installed>) -> Self {
        self.state().listed = Some(apps);
        self
    }

    /// The icon `icon` answers for `bundle_id`, as PNG bytes.
    pub fn with_icon(self, bundle_id: &str, png: Vec<u8>) -> Self {
        self.state().icons.insert(bundle_id.to_owned(), png);
        self
    }

    /// How long what an act did may take to show, as `settle` says it; no time at all without this.
    pub fn with_settle(self, settle: Duration) -> Self {
        self.state().settle = settle;
        self
    }

    /// The lines `read_text` reads in any screenshot; without this it answers `unsupported`.
    pub fn with_text(self, lines: Vec<TextLine>) -> Self {
        self.state().text = Some(lines);
        self
    }

    /// The first `pictures` asked for after the next act come only at `develop`, as on a slow
    /// system, each as the screen was when it was asked for.
    pub fn hold_pictures(&self, pictures: usize) {
        self.state().slow = pictures;
    }

    /// The pictures that were held come now, and no more are held.
    pub fn develop(&self) {
        let mut state = self.state();
        (state.slow, state.held) = (0, 0);
        state.developed += 1;
        drop(state);
        self.developed.notify_all();
    }

    /// What `target` looks like now, once the picture of it is there. A window that came up
    /// meanwhile is there then.
    pub(super) fn picture(
        &self,
        mut state: MutexGuard<'_, State>,
        target: Target,
    ) -> Result<Screenshot, Error> {
        if let Some(windows) = state.opens.take() {
            state.windows = windows;
        }
        let shot = state.shots.iter().find(|(painted, _)| *painted == target);
        let shot = shot.map(|(_, shot)| shot.clone());
        if state.held > 0 {
            state.held -= 1;
            let asked = state.developed;
            drop((self.developed).wait_while(state, |state| state.developed == asked));
        }
        shot.ok_or_else(|| not_found(format!("nothing to capture for {target:?}")))
    }

    /// An act came: what it changes is there now.
    pub(super) fn changed(&self) {
        let mut state = self.state();
        state.held += std::mem::take(&mut state.slow);
        if let Some(windows) = state.brings.take() {
            state.windows = windows;
        }
        if let Some(path) = state.leads.take() {
            state.focus.1 = Some(path);
        }
        if !state.after.is_empty() {
            let (pid, root) = state.after.remove(0);
            state.trees.insert(pid, root);
        }
    }
}

/// What `pid` shows, where a test says so.
pub(super) fn front(state: &mut State, pid: i32) -> Option<Result<Front, Error>> {
    let fronts = state.fronts.get_mut(&pid)?;
    match fronts.len() {
        0 | 1 => fronts.first().cloned(),
        _ => Some(fronts.remove(0)),
    }
}

pub(super) fn none(what: &str) -> Error {
    Error::new(ErrorCode::Unsupported, format!("the fake has no {what}"))
}
