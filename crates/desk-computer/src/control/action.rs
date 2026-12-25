//! What `Control` may do to the computer, who lets it, and what it answers once done.

use crate::apps::{App, AppOp, Launch};
use crate::ax::{AxAction, Element, ElementRef, Setting};
use crate::gesture::Gesture;
use crate::input::Mouse;
use crate::keys::Chord;
use crate::open::Open;
use crate::screen::{Window, WindowAct};
use crate::visit::Visit;

use super::describe;

/// Something `Control` may do to the computer.
#[derive(Debug, Clone, PartialEq)]
pub enum Action {
    Mouse(Mouse),
    /// A click or a drag with keys held, the button held, or points on its way (ADR 0899).
    Gesture(Gesture),
    /// Press a chord.
    Key(Chord),
    /// Type text as it is written, in any script.
    Text(String),
    Perform {
        element: ElementRef,
        action: AxAction,
    },
    Set {
        element: ElementRef,
        setting: Setting,
    },
    Launch(Launch),
    App {
        pid: i32,
        op: AppOp,
    },
    /// Act on another app's window by its id (ADR 0476).
    Window {
        id: u32,
        act: WindowAct,
    },
    /// Open a document in an app (ADR 0477); a program is refused before the guard is asked.
    Open(Open),
    /// Open a web page in a browser (ADR 0986).
    Visit(Visit),
}

impl Action {
    /// The action in words before it runs, as the guard's card shows it: `click left at (120, 340)`.
    pub fn describe(&self) -> String {
        describe::action(self)
    }

    /// The mouse action it is, plain or in a gesture.
    pub fn mouse(&self) -> Option<&Mouse> {
        match self {
            Action::Mouse(mouse) => Some(mouse),
            Action::Gesture(gesture) => Some(&gesture.mouse),
            _ => None,
        }
    }
}

/// The guard's answer.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Verdict {
    Allow,
    /// Refuse, with a reason for people; the action answers `permission_denied`.
    Refuse(String),
}

/// Decides whether an action may run, before anything of it reaches the computer. It may block
/// while it asks the person (the core's approval card, ADR 0078); the action waits, holding no
/// queue. A closure `Fn(&Action) -> Verdict` is a guard.
pub trait Guard: Send + Sync {
    fn check(&self, action: &Action) -> Verdict;
}

impl<F: Fn(&Action) -> Verdict + Send + Sync> Guard for F {
    fn check(&self, action: &Action) -> Verdict {
        self(action)
    }
}

/// What an action did.
#[derive(Debug, Clone, PartialEq)]
pub struct Done {
    pub action: Action,
    /// How many events went out: input events, or 1 for an AX or app action.
    pub events: u32,
    /// What it did, for people and the log: `clicked left at (120, 340)`.
    pub summary: String,
    /// The element an AX action reached.
    pub element: Option<Element>,
    /// The app an app action reached.
    pub app: Option<App>,
    /// The window a window act left, as it is after (none once closed).
    pub window: Option<Window>,
    /// The app got an AX action and did not answer in time: it may have done it, so it is not
    /// done again; look first.
    pub unsure: bool,
}
