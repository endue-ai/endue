//! A computer in memory, for tests here and in the crates above. It records every call in order
//! (with the time on its clock, when it has one), answers scripted displays, windows, screenshots,
//! accessibility trees and apps, and follows the OS's rules: AX calls and input need
//! Accessibility, screenshots need Screen Recording, window titles are hidden without it. `set`
//! changes its trees, so a later read shows the new value.

use std::collections::BTreeMap;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;

use crate::apps::{App, AppOp, Launch};
use crate::ax::{AxAction, Budget, Element, ElementRef, Node, Query, Setting};
use crate::front::Front;
use crate::input::Event;
use crate::open::Open;
use crate::permissions::Permission;
use crate::screen::{Capture, Display, Screenshot, Target, Window, WindowAct, WindowScope};
use crate::{Clock, Error, Point, Rect};

mod computer;

/// One call a `FakeComputer` received.
#[derive(Debug, Clone, PartialEq)]
pub enum Call {
    Permissions,
    Request(Permission),
    OpenSettings(Permission),
    Displays,
    Windows(WindowScope),
    Screenshot(Capture),
    Focused,
    Tree(ElementRef, Budget),
    Find(ElementRef, Query, Budget),
    Apps,
    FrontApp,
    Front(i32),
    ElementAt(Point),
    Post(Event),
    Perform(ElementRef, AxAction),
    Set(ElementRef, Setting),
    Launch(Launch),
    App(i32, AppOp),
    Window(u32, WindowAct),
    Open(Open),
}

impl Call {
    /// Whether it acts on the computer (what only `Control` may call).
    pub fn is_act(&self) -> bool {
        matches!(
            self,
            Call::Post(_)
                | Call::Perform(..)
                | Call::Set(..)
                | Call::Launch(_)
                | Call::App(..)
                | Call::Window(..)
                | Call::Open(_)
        )
    }
}

/// What the fake answers, and what it was asked.
#[derive(Default)]
struct State {
    accessibility: bool,
    screen_recording: bool,
    /// What `request` turns a missing permission into.
    answer: bool,
    displays: Vec<Display>,
    windows: Vec<Window>,
    shots: Vec<(Target, Screenshot)>,
    trees: BTreeMap<i32, Node>,
    apps: Vec<App>,
    installed: Vec<App>,
    /// The focused window and element of the active app, by path.
    focus: (Option<Vec<u32>>, Option<Vec<u32>>),
    pointer: Point,
    next_pid: i32,
    /// Windows that keep their size, and those in their own full-screen space.
    fixed: Vec<u32>,
    full_screen: Vec<u32>,
    /// The default app's bundle id for each extension (lowercase, no dot).
    defaults: BTreeMap<String, String>,
    /// What `front` answers for each pid; unscripted ones read the window list.
    fronts: BTreeMap<i32, Result<Front, Error>>,
    /// What `element_at` finds, first match first: the element under any point of each rect.
    hits: Vec<(Rect, Element)>,
    /// When the person's own keyboard or pointer input came, on the clock (`input_age`).
    touches: Vec<Duration>,
    /// Whether the desk's own posted input counts as input too, as on most systems.
    counts_own: bool,
    /// How many presses of the pointer's button the person made (`presses`, ADR 0833).
    presses: u64,
    calls: Vec<(Duration, Call)>,
}

/// A `Computer` in memory. Starts with both permissions granted, `request` granting what is asked,
/// one 1440 × 900 Retina main display (its work area below a 25-point menu bar, above a 75-point
/// Dock) and nothing else.
pub struct FakeComputer {
    state: Mutex<State>,
    clock: Option<Arc<dyn Clock>>,
}

impl FakeComputer {
    pub fn new() -> Self {
        let display = Display {
            id: 1,
            bounds: Rect::new(0.0, 0.0, 1440.0, 900.0),
            work: Rect::new(0.0, 25.0, 1440.0, 800.0),
            scale: 2.0,
            main: true,
            builtin: true,
        };
        Self {
            state: Mutex::new(State {
                accessibility: true,
                screen_recording: true,
                answer: true,
                displays: vec![display],
                next_pid: 10_000,
                ..State::default()
            }),
            clock: None,
        }
    }

    /// Windows that refuse a new size, as a fixed-size window does.
    pub fn with_fixed(self, ids: Vec<u32>) -> Self {
        self.state().fixed = ids;
        self
    }

    pub fn with_permissions(self, accessibility: bool, screen_recording: bool) -> Self {
        {
            let mut state = self.state();
            state.accessibility = accessibility;
            state.screen_recording = screen_recording;
        }
        self
    }

    /// Whether `request` grants a missing permission (the person says yes).
    pub fn with_answer(self, grant: bool) -> Self {
        self.state().answer = grant;
        self
    }

    pub fn with_displays(self, displays: Vec<Display>) -> Self {
        self.state().displays = displays;
        self
    }

    /// Front to back.
    pub fn with_windows(self, windows: Vec<Window>) -> Self {
        self.state().windows = windows;
        self
    }

    /// What a capture of `target` shows, whatever its bounds; an unscripted target is `not_found`.
    pub fn with_screenshot(self, target: Target, shot: Screenshot) -> Self {
        self.state().shots.push((target, shot));
        self
    }

    /// The accessibility tree of `pid`, its application element at the root; paths index into it.
    pub fn with_tree(self, pid: i32, root: Node) -> Self {
        self.state().trees.insert(pid, root);
        self
    }

    /// The running apps; the first active one is frontmost.
    pub fn with_apps(self, apps: Vec<App>) -> Self {
        self.state().apps = apps;
        self
    }

    /// Apps `launch` can start, found by bundle id or path; they get a new pid.
    pub fn with_installed(self, apps: Vec<App>) -> Self {
        self.state().installed = apps;
        self
    }

    /// The default app for an extension (`xlsx`), by bundle id; it must be installed to open.
    pub fn with_default_app(self, extension: &str, bundle_id: &str) -> Self {
        let key = extension.to_ascii_lowercase();
        self.state().defaults.insert(key, bundle_id.to_owned());
        self
    }

    /// What `front(pid)` answers while Accessibility is granted: what the app shows, or an error
    /// (a slow app's `timeout`). Unscripted, and without Accessibility, it reads the window list.
    pub fn with_front(self, pid: i32, front: Result<Front, Error>) -> Self {
        self.state().fronts.insert(pid, front);
        self
    }

    /// What `element_at` answers for a point in `rect` while Accessibility is granted; the first
    /// rect that holds the point wins, and a point in none is `not_found`.
    pub fn with_hit(self, rect: Rect, element: Element) -> Self {
        self.state().hits.push((rect, element));
        self
    }

    /// The frontmost app's focused window and element, by path in its tree.
    pub fn with_focus(self, window: Option<Vec<u32>>, element: Option<Vec<u32>>) -> Self {
        self.state().focus = (window, element);
        self
    }

    /// The person's own keyboard or pointer input came at each of `times` on the clock given to
    /// `with_clock`; `input_age` answers from them (ADR 0784). Without a clock it is `unsupported`.
    pub fn with_touches(self, times: Vec<Duration>) -> Self {
        self.state().touches = times;
        self
    }

    /// The desk's own posted input counts as input for `input_age`, as most systems count it.
    pub fn counting_own_input(self) -> Self {
        self.state().counts_own = true;
        self
    }

    /// The person touches the keyboard or pointer now, on the fake's clock.
    pub fn touch(&self) {
        let at = self.clock.as_ref().map(|c| c.now()).unwrap_or_default();
        self.state().touches.push(at);
    }

    /// The person presses the pointer's button at `at`, as watching counts it (ADR 0833): the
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

    /// Stamp every call with this clock's time (see `timeline`).
    pub fn with_clock(mut self, clock: Arc<dyn Clock>) -> Self {
        self.clock = Some(clock);
        self
    }

    /// Every call, in order.
    pub fn calls(&self) -> Vec<Call> {
        self.state().calls.iter().map(|(_, c)| c.clone()).collect()
    }

    /// Every call with the time it came, on the clock given to `with_clock` (zero without one).
    pub fn timeline(&self) -> Vec<(Duration, Call)> {
        self.state().calls.clone()
    }

    /// The acting calls only, in order.
    pub fn acts(&self) -> Vec<Call> {
        self.calls().into_iter().filter(Call::is_act).collect()
    }

    /// The input events posted, in order.
    pub fn posted(&self) -> Vec<Event> {
        self.calls()
            .into_iter()
            .filter_map(|call| match call {
                Call::Post(event) => Some(event),
                _ => None,
            })
            .collect()
    }

    /// The text typed so far: `Event::Text` chunks, with `\n` for Return and `\t` for Tab presses.
    pub fn typed(&self) -> String {
        let mut typed = String::new();
        for event in self.posted() {
            match event {
                Event::Text { text } => typed.push_str(&text),
                Event::KeyDown { key, modifiers } if modifiers.is_empty() => match key {
                    crate::keys::Key::Return => typed.push('\n'),
                    crate::keys::Key::Tab => typed.push('\t'),
                    _ => {}
                },
                _ => {}
            }
        }
        typed
    }

    /// The tree of `pid` as it is now.
    pub fn tree_of(&self, pid: i32) -> Option<Node> {
        self.state().trees.get(&pid).cloned()
    }

    /// Bring the running app `pid` to the front, as the person would by clicking it.
    pub fn bring_to_front(&self, pid: i32) {
        for app in &mut self.state().apps {
            app.active = app.pid == pid;
        }
    }

    /// The running apps as they are now.
    pub fn running(&self) -> Vec<App> {
        self.state().apps.clone()
    }

    /// Where the pointer is after the posted events.
    pub fn pointer(&self) -> Point {
        self.state().pointer
    }

    fn state(&self) -> MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Record `call` and hand the state to the answer.
    fn record(&self, call: Call) -> MutexGuard<'_, State> {
        let at = self.clock.as_ref().map(|c| c.now()).unwrap_or_default();
        let mut state = self.state();
        state.calls.push((at, call));
        state
    }
}

impl Default for FakeComputer {
    fn default() -> Self {
        Self::new()
    }
}

/// A clock that moves only when slept on or advanced, for rate-limit tests.
#[derive(Debug, Default)]
pub struct FakeClock {
    now: Mutex<Duration>,
    slept: Mutex<Vec<Duration>>,
}

impl FakeClock {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn advance(&self, by: Duration) {
        *self.now.lock().unwrap_or_else(|e| e.into_inner()) += by;
    }

    /// Every sleep asked of it, in order.
    pub fn sleeps(&self) -> Vec<Duration> {
        self.slept.lock().unwrap_or_else(|e| e.into_inner()).clone()
    }
}

impl Clock for FakeClock {
    fn now(&self) -> Duration {
        *self.now.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn sleep(&self, duration: Duration) {
        self.slept
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .push(duration);
        self.advance(duration);
    }
}
