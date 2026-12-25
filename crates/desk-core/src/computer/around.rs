//! What stands round a control whose own name does not say what a press costs (ADR 0896). "OK" costs
//! what the dialog over it asks for, and Return presses the button a window has ready, or the one
//! beside the field on a page. The part of the window read for it is the largest round the control
//! with no more buttons than a question has, never a whole page, whose words are about other things.
//! What a page says here can only add a card, never save one.

use std::cmp::Reverse;

use desk_computer::ax::{AxAction, Budget, Element, ElementRef, Node, normalize_role};
use desk_computer::input::{Button, Mouse};
use desk_computer::keys::Key;
use desk_computer::{Action, Computer, Point};
use desk_spoken::Risk;

/// How many levels above the control the part it is in may begin: a nearer one where more stands
/// there than is read.
const UP: [usize; 3] = [7, 4, 2];
/// How far down is read from there past the control itself, and how many elements.
const PAST: usize = 4;
const NODES: u32 = 200;
/// The most buttons and links a question has, its close button and a link to more among them. A part
/// with more is a form or a page.
const BUTTONS: usize = 6;

/// Controls that say nothing of the question they stand in, and lists of the person's own things.
const SKIPPED: [&str; 11] = [
    "checkbox",
    "radiobutton",
    "popupbutton",
    "menubutton",
    "menu",
    "menubar",
    "slider",
    "image",
    "table",
    "outline",
    "browser",
];

/// The buttons every window has in its frame, by subrole.
const FRAME: [&str; 4] = [
    "closebutton",
    "minimizebutton",
    "zoombutton",
    "fullscreenbutton",
];

/// What pressing a control costs by what stands round it.
#[derive(Debug, Clone, PartialEq)]
pub(super) struct Asked {
    pub(super) risk: Risk,
    /// The words that ask, as the screen has them.
    pub(super) words: Option<String>,
    /// The button Return presses, when the keys are on something else.
    pub(super) button: Option<Element>,
}

/// What `action` on `element` of the app `pid` costs by what stands round it; `None` where nothing
/// there says so, or where it presses nothing.
pub(super) fn of(
    computer: &dyn Computer,
    pid: i32,
    action: &Action,
    element: Option<&Element>,
) -> Option<Asked> {
    match action.mouse() {
        Some(Mouse::Click {
            at,
            button: Button::Left,
            ..
        }) => return pressed(computer, pid, element?, Some(*at)),
        Some(_) => return None,
        None => {}
    }
    match action {
        Action::Perform {
            action: AxAction::Press | AxAction::Pick,
            ..
        } => pressed(computer, pid, element?, None),
        // Confirming a field is pressing Return in it.
        Action::Perform {
            action: AxAction::Confirm,
            ..
        } => on_return(computer, pid, element),
        Action::Text(text) if text.contains(['\n', '\r']) => on_return(computer, pid, element),
        Action::Key(chord) if chord.modifiers.is_empty() => match chord.key {
            Key::Return => on_return(computer, pid, element),
            Key::Space => pressed(computer, pid, element?, None),
            _ => None,
        },
        _ => None,
    }
}

/// What a control that only says yes agrees to. `at` is where a press goes when nothing else tells
/// its place in the app.
fn pressed(
    computer: &dyn Computer,
    pid: i32,
    element: &Element,
    at: Option<Point>,
) -> Option<Asked> {
    if !Risk::says_yes(&element.role, element.name()?) {
        return None;
    }
    let part = match (element.path.is_empty(), at) {
        (false, _) => Part::round(computer, pid, &element.path),
        (true, Some(at)) => Part::round(computer, pid, &computer.path_at(at).ok()?),
        (true, None) => None,
    }?;
    // One button alone tells that something was done; a question has a way out of it.
    (part.buttons.len() > 1).then(|| part.asked()).flatten()
}

/// What Return costs with the keys on `focus`: by the button the window has ready, by the one the
/// keys are on, or by those beside a field.
fn on_return(computer: &dyn Computer, pid: i32, focus: Option<&Element>) -> Option<Asked> {
    // In a text of several lines Return is a new line, whatever button stands below it.
    if focus.is_some_and(|e| normalize_role(&e.role) == "textarea") {
        return None;
    }
    let ready = computer.default_button(pid).ok().flatten();
    let here = focus.and_then(|element| match element.takes_text() {
        false => pressed(computer, pid, element, None),
        // The window says which button it is; those beside the field count where it does not.
        true if ready.is_some() => None,
        true => beside(computer, pid, element),
    });
    let ready = ready.and_then(|button| {
        let asked = named(&button).or_else(|| pressed(computer, pid, &button, None))?;
        let button = Some(button);
        Some(Asked { button, ..asked })
    });
    let found = [ready, here].into_iter().flatten();
    found.min_by_key(|asked| asked.risk)
}

/// What the button that sends off the one-line `field` costs: a page and a dialog press it for a
/// Return there. A window's own field does what its app makes of it, and a search costs nothing.
fn beside(computer: &dyn Computer, pid: i32, field: &Element) -> Option<Asked> {
    let search = |role: &String| normalize_role(role) == "searchfield";
    let searches = field.subrole.as_ref().is_some_and(search)
        || search(&field.role)
        || field.name().is_some_and(Risk::searches);
    if searches || field.path.is_empty() {
        return None;
    }
    let part = Part::round(computer, pid, &field.path).filter(|part| !part.own)?;
    let costs = |button: &Element| {
        // The one that empties the field is not the one that sends it off.
        let asked = named(button).filter(|_| !button.name().is_some_and(Risk::clears))?;
        let button = Some(button.clone());
        Some(Asked { button, ..asked })
    };
    let dearest = part.buttons.iter().filter_map(costs);
    let dearest = dearest.min_by_key(|asked| asked.risk);
    let yes = |b: &&Element| b.name().is_some_and(|name| Risk::says_yes(&b.role, name));
    dearest.or_else(|| {
        let button = part.buttons.iter().find(yes)?.clone();
        let button = Some(button);
        Some(Asked {
            button,
            ..part.asked()?
        })
    })
}

/// What `button` costs by its own name.
fn named(button: &Element) -> Option<Asked> {
    Some(Asked {
        risk: Risk::control(&button.role, button.name()?)?,
        words: None,
        button: None,
    })
}

/// A part of a window: the lines it says, a heading or not, and what can be pressed in it.
#[derive(Default)]
struct Part {
    lines: Vec<(String, bool)>,
    buttons: Vec<Element>,
    /// Whether it is a plain window of an app and not a dialog, a sheet or a page.
    own: bool,
}

impl Part {
    /// The largest part round what is at `path` that may be one question, up to its dialog. `None`
    /// in a toolbar, and where too much stands round it.
    fn round(computer: &dyn Computer, pid: i32, path: &[u32]) -> Option<Self> {
        let mut last = 0;
        let mut from = None;
        for up in UP {
            // The window is the most: the app itself holds every other one.
            let end = path.len().saturating_sub(up).max(1);
            if end == last || end >= path.len() {
                continue;
            }
            last = end;
            let root = ElementRef::new(pid, path[..end].to_vec());
            let deep = u32::try_from(path.len() - end + PAST).unwrap_or(u32::MAX);
            let tree = computer.tree(&root, Budget::new(deep, NODES).bare()).ok()?;
            if tree.nodes < NODES {
                from = Some(tree.root);
                break;
            }
        }
        let root = from?;
        let mut holders = vec![&root];
        for end in last + 1..path.len() {
            let below = |node: &&Node| node.element.path == path[..end];
            holders.push(holders.last()?.children.iter().find(below)?);
        }
        let mut found = None;
        for holder in holders.into_iter().rev() {
            let role = normalize_role(&holder.element.role);
            if role == "toolbar" {
                return None;
            }
            let mut part = Self::default();
            part.read(holder);
            if part.buttons.len() > BUTTONS {
                break;
            }
            let dialog = is_dialog(&holder.element);
            part.own = role == "window" && !dialog;
            found = Some(part);
            if dialog || matches!(role.as_str(), "window" | "webarea") {
                break;
            }
        }
        found
    }

    fn read(&mut self, node: &Node) {
        let element = &node.element;
        let role = normalize_role(&element.role);
        match role.as_str() {
            "button" | "link" => {
                let frame = element.subrole.as_deref().map(normalize_role);
                if !frame.is_some_and(|frame| FRAME.contains(&frame.as_str())) {
                    self.buttons.push(element.clone());
                }
                return;
            }
            role if SKIPPED.contains(&role) || element.takes_text() => return,
            "statictext" | "text" | "heading" => {
                let said = element.name().map(str::to_owned);
                self.lines
                    .extend(said.map(|said| (said, role == "heading")));
            }
            // What a dialog or a group is called is over all that is in it.
            _ => {
                let titles = [&element.title, &element.description].into_iter().flatten();
                self.lines.extend(titles.map(|title| (title.clone(), true)));
            }
        }
        // One sentence may come in pieces, a word of it bold.
        let text = |node: &Node| normalize_role(&node.element.role) == "statictext";
        for run in node.children.chunk_by(|a, b| text(a) && text(b)) {
            if run.len() > 1 {
                let pieces: Vec<&str> = run.iter().filter_map(|n| n.element.name()).collect();
                self.lines.push((pieces.join(" "), false));
            }
        }
        for child in &node.children {
            self.read(child);
        }
    }

    /// The dearest thing its words ask for, in the longest line that does: a dialog's title says less
    /// than its question.
    fn asked(&self) -> Option<Asked> {
        let costs = |(text, heading): &(String, bool)| {
            let risk = Risk::asked(text, *heading)?;
            let words = Some(text.clone());
            Some(Asked {
                risk,
                words,
                button: None,
            })
        };
        let long = |asked: &Asked| asked.words.as_deref().map_or(0, str::len);
        let found = self.lines.iter().filter_map(costs);
        found.min_by_key(|asked| (asked.risk, Reverse(long(asked))))
    }
}

/// Whether `element` is a dialog, a sheet or an alert, by its role or its subrole.
fn is_dialog(element: &Element) -> bool {
    [Some(&element.role), element.subrole.as_ref()]
        .into_iter()
        .flatten()
        .map(|role| normalize_role(role))
        .any(|role| role == "sheet" || role.ends_with("dialog") || role.ends_with("alert"))
}

#[cfg(test)]
#[path = "around_tests.rs"]
mod tests;
