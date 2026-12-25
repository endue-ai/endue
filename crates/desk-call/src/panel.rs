//! What the computer shows of a call: the words in the windows of its call apps, each with where it is
//! and, where the app tells accessibility, the control it is. Many a call's window tells it nothing, so
//! then its picture is read instead, and its round buttons by their colour.

use desk_computer::ax::{Budget, Element, ElementRef, Node, normalize_role};
use desk_computer::picture::Picture;
use desk_computer::screen::{Capture, Target, Window, WindowScope};
use desk_computer::{Computer, Point, Rect};

use crate::spot;
use crate::words::{self, Button};

/// The apps that show a call: the one before macOS 26 and the one since.
pub(crate) const APPS: [&str; 2] = ["com.apple.mobilephone", "com.apple.FaceTime"];
/// Where macOS asks before it calls a number: windows that stand there before any call.
const ASKS: [&str; 2] = ["com.apple.notificationcenterui", "com.apple.controlcenter"];
/// A call's window is read this far.
const BUDGET: Budget = Budget::new(16, 800).bare();
/// A button that belongs to a number stands this near to it, in points.
const NEAR: f64 = 320.0;

/// Where to press.
#[derive(Debug, Clone, PartialEq)]
pub(crate) enum Press {
    Control(ElementRef),
    At(Point),
}

#[derive(Debug, Clone)]
struct Word {
    text: String,
    frame: Option<Rect>,
    press: Option<Press>,
}

/// One window of a call app.
#[derive(Debug, Clone)]
pub(crate) struct Panel {
    /// It opened since the number was dialled, in an app of its own calls.
    fresh: bool,
    words: Vec<Word>,
    green: Option<Point>,
    red: Option<Point>,
}

/// The windows on the screen that may show a call; `before` are those that stood there already. With
/// `closely`, the picture of each is read too, whatever its app tells.
pub(crate) fn read(computer: &dyn Computer, before: &[u32], closely: bool) -> Vec<Panel> {
    let windows = computer.windows(WindowScope::OnScreen).unwrap_or_default();
    let mut panels = Vec::new();
    let mut trees: Vec<(i32, Vec<Node>)> = Vec::new();
    for window in windows {
        let owner = window.bundle_id.as_deref().unwrap_or_default();
        let new = !before.contains(&window.id);
        let calls = APPS.contains(&owner);
        // Another window of the system's that opened with the call may be the call's.
        if !calls && !ASKS.contains(&owner) && !(new && owner.starts_with("com.apple.")) {
            continue;
        }
        if !trees.iter().any(|(pid, _)| *pid == window.pid) {
            let tree = computer.tree(&ElementRef::app(window.pid), BUDGET);
            let children = tree.map(|tree| tree.root.children).unwrap_or_default();
            trees.push((window.pid, children));
        }
        let tree = trees.iter().find(|(pid, _)| *pid == window.pid);
        let told = tree.and_then(|(_, tops)| tops.iter().find(|top| is(top, &window)));
        let mut panel = Panel {
            fresh: calls && new,
            words: Vec::new(),
            green: None,
            red: None,
        };
        if let Some(top) = told {
            controls(top, window.pid, &mut panel.words);
        }
        if closely || panel.words.is_empty() {
            panel.look(computer, &window);
        }
        panels.push(panel);
    }
    panels
}

/// Whether the element `top` is `window`.
fn is(top: &Node, window: &Window) -> bool {
    top.element.frame.is_some_and(|frame| {
        let (a, b) = (frame.center(), window.bounds.center());
        a.distance(b) < 3.0 && (frame.width - window.bounds.width).abs() < 6.0
    })
}

fn controls(node: &Node, pid: i32, words: &mut Vec<Word>) {
    let element = &node.element;
    let button = normalize_role(&element.role) == "button";
    for text in said(element) {
        words.push(Word {
            text,
            frame: element.frame,
            press: button.then(|| Press::Control(element.named_reference(pid))),
        });
    }
    for child in &node.children {
        controls(child, pid, words);
    }
}

/// What a person reads on `element`.
fn said(element: &Element) -> Vec<String> {
    let mut said: Vec<String> = Vec::new();
    for text in [&element.title, &element.description, &element.value] {
        let text = text.as_deref().map(str::trim).unwrap_or_default();
        if !text.is_empty() && !said.iter().any(|one| one == text) {
            said.push(text.to_owned());
        }
    }
    said
}

impl Panel {
    /// Read the window's picture.
    fn look(&mut self, computer: &dyn Computer, window: &Window) {
        let Ok(shot) = computer.screenshot(&Capture::of(Target::Window(window.id))) else {
            return;
        };
        for line in computer.read_text(&shot).unwrap_or_default() {
            self.words.push(Word {
                press: Some(Press::At(line.frame.center())),
                frame: Some(line.frame),
                text: line.text,
            });
        }
        if let Ok(picture) = Picture::of(&shot) {
            self.green = spot::green(&picture, shot.bounds);
            self.red = spot::red(&picture, shot.bounds);
        }
    }

    pub(crate) fn clocks(&self) -> impl Iterator<Item = u64> + '_ {
        self.words
            .iter()
            .filter_map(|word| words::clock(&word.text))
    }

    /// Whether it is about `number`: it says so, or it opened for it.
    pub(crate) fn about(&self, number: &str) -> bool {
        self.fresh || self.number(number).is_some()
    }

    fn number(&self, number: &str) -> Option<&Word> {
        let mut words = self.words.iter();
        words.find(|word| words::shows(&word.text, number))
    }

    /// The button that places the call to `number`, and never one that calls somebody else: it stands
    /// by the number, or alone in a window that opened for this call.
    pub(crate) fn call(&self, number: &str) -> Option<Press> {
        let by = self.number(number).and_then(|word| word.frame);
        let mut near = self.buttons(Button::Call, self.green);
        if let Some(by) = by {
            near.retain(|(at, _)| at.distance(by.center()) < NEAR);
            near.sort_by(|(a, _), (b, _)| {
                a.distance(by.center()).total_cmp(&b.distance(by.center()))
            });
        } else if !self.fresh || near.len() != 1 {
            return None;
        }
        near.into_iter().next().map(|(_, press)| press)
    }

    /// The button that ends the call.
    pub(crate) fn end(&self) -> Option<Press> {
        let ends = self.buttons(Button::End, self.red);
        ends.into_iter().next().map(|(_, press)| press)
    }

    /// The buttons of that name, else the round one of its colour.
    fn buttons(&self, button: Button, round: Option<Point>) -> Vec<(Point, Press)> {
        let named: Vec<(Point, Press)> = self
            .words
            .iter()
            .filter(|word| words::button(&word.text) == Some(button))
            .filter_map(|word| {
                let at = word.frame.map(Rect::center).unwrap_or_default();
                word.press.clone().map(|press| (at, press))
            })
            .collect();
        if !named.is_empty() {
            return named;
        }
        round.map(|at| (at, Press::At(at))).into_iter().collect()
    }
}
