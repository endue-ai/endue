//! What an agent's act changed (ADR 0897). What its app shows is read just before the act and again
//! after it, until it looks different and has settled, or the computer's `settle` has gone by. The
//! answer is `changed`, `same` or `unsure`, with a line on what the act was for: the checkbox is on,
//! the text is in the field, the list moved. An app that draws its own page (a game, a design, a
//! slide show) tells nothing of it in its controls, so before `same` a small picture of its window
//! has to look the same too, and an app that tells nothing at all is waited for by its picture alone.
//! A press that brought its app to the front and shows nothing else is `unsure`: on a Mac the first
//! press in a window behind may only do that. A press on a field is for its keys: with them there
//! already, nothing has to show. Nothing is done again here: after `same` or `unsure` the agent looks
//! before it acts.

use std::time::{Duration, Instant};

use desk_bridge::ComputerOutcome;
use desk_computer::ax::{AxAction, Element, ElementRef, Setting};
use desk_computer::input::{Button, Mouse};
use desk_computer::keys::Key;
use desk_computer::{Action, Computer};

use super::aim::Aim;
use super::shown::{Face, Shown};

/// How often the app is read while it settles, and how long it is left alone between two readings: a
/// Mac's may take longer than the first (ADR 0980).
const AGAIN: Duration = Duration::from_millis(40);
const REST: Duration = Duration::from_millis(5);

/// How long the app is left alone after a reading that `took` so long.
fn rest(took: Duration) -> Duration {
    AGAIN.saturating_sub(took).max(REST)
}

/// What is said of a click that went into its window and changed nothing (ADR 1015).
const BY_HAND: &str = "its app may take only the person's own pointer: the same act once more borrows \
                       that on a card, so try the control by its number or the keys first";

/// What an act did, as the desk saw it.
#[derive(Debug, Clone, PartialEq)]
pub(super) struct Outcome {
    pub(super) seen: ComputerOutcome,
    pub(super) note: Option<String>,
}

impl Outcome {
    /// Of a click that went into its window, with what else there is when it did nothing.
    pub(super) fn of_window(self) -> Self {
        let none = self.seen == ComputerOutcome::Same && self.note.is_none();
        let note = self.note.or_else(|| none.then(|| BY_HAND.to_owned()));
        Self { note, ..self }
    }
}

/// An act about to run, with what its app shows before it.
pub(super) struct Watch {
    pid: Option<i32>,
    /// The control to look at again: by its place in the tree.
    element: Option<ElementRef>,
    /// Whether the act goes to whatever has the keys, so that is what is read.
    typed: Option<String>,
    set: Option<String>,
    scrolls: bool,
    /// Whether the act is a press on a text field, and whether that had the keys before it.
    field: Option<bool>,
    quiet: bool,
    before: Shown,
    /// What the app's window in front looked like.
    face: Option<Face>,
}

/// Whether `action` presses the shortcut of `letter`: Command, or Control where that is the one.
fn shortcut(action: &Action, letter: char) -> bool {
    let Action::Key(chord) = action else {
        return false;
    };
    let held = chord.modifiers;
    (held.command || held.control) && chord.key == Key::Char(letter)
}

/// Whether what `action` does shows in its app: a move of the pointer and a copy do not, and an act
/// on a window or an app answers for itself.
fn shows(action: &Action) -> bool {
    match action {
        Action::Mouse(Mouse::Move { .. }) => false,
        Action::Gesture(_) => true,
        Action::Key(_) => !shortcut(action, 'c'),
        Action::Mouse(_) | Action::Text(_) | Action::Perform { .. } | Action::Set { .. } => true,
        Action::Launch(_)
        | Action::App { .. }
        | Action::Window { .. }
        | Action::Open(_)
        | Action::Visit(_) => false,
    }
}

/// Whether nothing to see may be all there is: a save with nothing new, an Escape with nothing open.
fn quiet(action: &Action) -> bool {
    shortcut(action, 's') || matches!(action, Action::Key(chord) if chord.key == Key::Escape)
}

/// Whether `action` is a plain press: what puts the keys in a field.
fn presses(action: &Action) -> bool {
    match action {
        Action::Perform { action, .. } => *action == AxAction::Press,
        Action::Mouse(Mouse::Click { button, .. }) => *button == Button::Left,
        _ => false,
    }
}

/// Whether what `actions` do shows in their app.
pub(super) fn show(actions: &[Action]) -> bool {
    actions.iter().any(shows)
}

impl Watch {
    /// Read what the app `pid` shows before something is done in it, whatever it is; `quiet` when
    /// nothing to see may be all there is.
    pub(super) fn app(computer: &dyn Computer, pid: i32, quiet: bool) -> Self {
        let pid = (pid > 0).then_some(pid);
        let watch = Self {
            pid,
            element: None,
            typed: None,
            set: None,
            scrolls: false,
            field: None,
            quiet,
            before: Shown::default(),
            face: None,
        };
        // Its window is pictured while its controls are read (ADR 0979).
        std::thread::scope(|scope| {
            let face = scope.spawn(|| Face::of(computer, pid?, None));
            let watch = watch.reads(computer);
            watch.seen(face.join().ok().flatten())
        })
    }

    /// Read what the controls of the app `pid` say before `actions`; `None` for acts that show
    /// nothing. How its window looks is told with `seen`.
    pub(super) fn begin(
        computer: &dyn Computer,
        actions: &[Action],
        aim: &Aim,
        pid: Option<i32>,
    ) -> Option<Self> {
        if !show(actions) {
            return None;
        }
        let pid = pid.filter(|pid| *pid > 0);
        let element = actions.iter().find_map(|action| match action {
            Action::Perform { element, .. } | Action::Set { element, .. } => {
                Some(ElementRef::new(element.pid, element.path.clone()))
            }
            _ => None,
        });
        // A point's or the focus's control is found again by its path, when it has one.
        let aimed = || {
            let element = aim.element.as_ref().filter(|e| !e.path.is_empty())?;
            Some(ElementRef::new(pid?, element.path.clone()))
        };
        let watch = Self {
            pid,
            element: element.or_else(aimed),
            typed: actions.iter().find_map(|action| match action {
                Action::Text(text) => Some(text.clone()),
                _ => None,
            }),
            set: actions.iter().find_map(|action| match action {
                Action::Set {
                    setting: Setting::Value(value),
                    ..
                } => Some(value.clone()),
                _ => None,
            }),
            scrolls: matches!(actions, [Action::Mouse(Mouse::Scroll { .. })]),
            field: aim
                .element
                .as_ref()
                .filter(|e| e.takes_text() && matches!(actions, [one] if presses(one)))
                .map(|e: &Element| e.focused),
            quiet: actions.iter().all(quiet),
            before: Shown::default(),
            face: None,
        };
        Some(watch.reads(computer))
    }

    /// Keep what the app shows now, before the act.
    fn reads(self, computer: &dyn Computer) -> Self {
        let before = self.look(computer);
        Self { before, ..self }
    }

    /// Its window in front looks like `face` before the act.
    pub(super) fn seen(self, face: Option<Face>) -> Self {
        Self { face, ..self }
    }

    fn look(&self, computer: &dyn Computer) -> Shown {
        Shown::now(computer, self.pid, self.element.as_ref())
    }

    /// Whether anything is otherwise in `now` than before the act, the app's coming to the front
    /// left out.
    fn differs(&self, now: &Shown) -> bool {
        *now != self.before && !now.only_came_forward(&self.before, self.pid)
    }

    /// Read the app until it looks different and has settled, or its time is up; `unsure` when it
    /// got the act and did not answer. `None` when nothing changed and nothing had to.
    pub(super) fn end(self, computer: &dyn Computer, unsure: bool) -> Option<Outcome> {
        let (quiet, field) = (self.quiet, self.field);
        let (outcome, last) = self.came_to(computer, unsure);
        let there = field.is_some_and(|before| before || last.has_keys());
        (!(quiet || there) || outcome.seen != ComputerOutcome::Same).then_some(outcome)
    }

    /// What the act came to, and what its app shows by then.
    fn came_to(mut self, computer: &dyn Computer, unsure: bool) -> (Outcome, Shown) {
        let last = self.settled(computer);
        (self.told(computer, &last, unsure), last)
    }

    /// Read the app until it looks different and has settled, or its time is up.
    fn settled(&mut self, computer: &dyn Computer) -> Shown {
        let mut read = Instant::now();
        let until = read + computer.settle();
        let mut last = self.look(computer);
        while Instant::now() < until {
            let rest = rest(read.elapsed());
            std::thread::sleep(rest.min(until.saturating_duration_since(Instant::now())));
            read = Instant::now();
            let now = self.look(computer);
            let there = self.field.is_some() && now.has_keys();
            let settled = now == last && (there || self.differs(&now));
            last = now;
            // An app that tells nothing of its controls shows it in its picture alone.
            let drawn = |face: &mut Face| last.window.is_none() && face.drawn(computer);
            if settled || self.face.as_mut().is_some_and(drawn) {
                break;
            }
        }
        last
    }

    /// What it is told as, with the app showing `last`.
    fn told(&self, computer: &dyn Computer, last: &Shown, unsure: bool) -> Outcome {
        let changed = self.differs(last);
        let not_known = |why: &str| Outcome {
            seen: ComputerOutcome::Unsure,
            note: Some(why.to_owned()),
        };
        // The app did not say, and nothing shows it: it may be on its way.
        if unsure && !changed {
            return not_known(
                "the app got it and has not answered: it may still do it, so look first",
            );
        }
        // Its title bar alone looks otherwise by now, so no picture tells.
        if !changed && *last != self.before {
            return not_known(
                "its app came to the front and nothing else changed: the press may have done only \
                 that, so look before you press again",
            );
        }
        let repainted = match &self.face {
            Some(face) if !changed => face.repainted(computer),
            _ => None,
        };
        let told = self.note(last, repainted);
        let unread = last.window.is_none() && last.element.is_none();
        if repainted == Some(true) && told.is_none() {
            return not_known(if unread {
                "it tells nothing of its controls, but its picture changed: look at it"
            } else {
                // A look at controls that tell enough takes no picture of itself (ADR 0973).
                "its controls are the same but its picture changed: look at it with screenshot: \
                 true"
            });
        }
        let seen = if changed || (self.scrolls && repainted == Some(true)) {
            ComputerOutcome::Changed
        } else if repainted == Some(true) || (unread && repainted.is_none()) {
            ComputerOutcome::Unsure
        } else {
            ComputerOutcome::Same
        };
        Outcome { seen, note: told }
    }

    /// What the act was for, in a line; a field's own text is never in it. `repainted`: whether the
    /// window looks otherwise though its controls are the same.
    fn note(&self, now: &Shown, repainted: Option<bool>) -> Option<String> {
        let (then, element) = (self.before.element.as_ref(), now.element.as_ref());
        if let Some(text) = &self.set {
            let value = element.filter(|e| !e.is_secure())?.value.as_deref();
            let took = value.is_some_and(|value| value.trim() == text.trim());
            return Some(told(
                took,
                "the text is in the field",
                "the field shows other text",
            ));
        }
        if let Some(text) = &self.typed {
            let field = element.filter(|e| e.takes_text() && !e.is_secure())?;
            let value = field.value.as_deref().unwrap_or_default();
            // A line break sends or moves on, and the field may be empty again.
            if text.contains(['\n', '\r', '\t']) {
                return None;
            }
            let took = value.contains(text.trim_end());
            return Some(told(
                took,
                "the text is in the field",
                "the field does not show the text",
            ));
        }
        if self.scrolls {
            let moved = now.window != self.before.window || repainted == Some(true);
            return Some(told(
                moved,
                "it moved",
                "nothing moved: it may be at its end",
            ));
        }
        let (then, on) = (then?.checked()?, element?.checked()?);
        let still = if then == on { "still " } else { "" };
        Some(format!("it is {still}{}", on.word()))
    }
}

fn told(yes: bool, then: &str, otherwise: &str) -> String {
    if yes { then } else { otherwise }.to_owned()
}

#[cfg(test)]
#[path = "outcome_tests.rs"]
mod tests;
