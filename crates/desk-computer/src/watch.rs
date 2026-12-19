//! Watching the person do a task once (ADR 0833), as steps by app, role and title. The core looks
//! at the computer at a steady pace between "watch this" and "done", through reads that need only
//! Accessibility: the app in front, its focused element, the presses of the pointer's button the
//! OS counts (`Computer::presses`), and the element under the pointer at a new press. No key is
//! ever read. `Watcher` turns those looks into steps with the `steps::Writer`:
//!
//! - the app in front changed: its `Open`;
//! - the press count moved: a `Press` of the element under the pointer (once, however many presses
//!   one look saw), a field's press only moves the focus, and a press with nothing named under it
//!   is left;
//! - a field has the focus: its value is followed, and written as a `Set` once it changed from what
//!   it held when the focus came, when a press follows or the focus moves on (the field read once
//!   more then, `Look::again`); a secure field's value is never read, and is left;
//! - the desk's own windows (where the person says "done") are never steps.
//!
//! Pure; the core makes the looks.

use crate::apps::App;
use crate::ax::Element;
use crate::steps::{Step, Writer, is_secure, takes_text};

/// One look at the computer.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Look {
    /// The app in front.
    pub front: Option<App>,
    /// Its focused element, with its path.
    pub focus: Option<Element>,
    /// How many presses of the pointer's button the OS counted so far.
    pub presses: u64,
    /// When `presses` moved since the look before: the element under the pointer, and the app
    /// whose window is there. `None` when nothing named was there.
    pub pressed: Option<(App, Element)>,
    /// When the focus moved: the element that had it at the look before, read again now.
    pub again: Option<Element>,
}

/// The field the focus is in.
#[derive(Debug, Clone)]
struct Focused {
    app: App,
    element: Element,
    /// What it held when the focus came, or at the last step written for it.
    from: Option<String>,
    /// What it holds now, as last seen.
    now: Option<String>,
}

/// Looks, turned into steps.
#[derive(Debug, Clone)]
pub struct Watcher {
    writer: Writer,
    /// The desk's own process, whose windows are never steps.
    desk: i32,
    presses: Option<u64>,
    front: Option<i32>,
    field: Option<Focused>,
    /// Secure fields the focus was in, each left once.
    secure: Vec<(i32, Vec<u32>)>,
}

/// Whether two elements are the same one: the same path and role.
fn same(a: &Element, b: &Element) -> bool {
    a.path == b.path && a.role == b.role
}

impl Watcher {
    /// A watcher of the person, never of the desk's own process `desk`.
    pub fn new(desk: i32) -> Self {
        Self {
            writer: Writer::new(),
            desk,
            presses: None,
            front: None,
            field: None,
            secure: Vec::new(),
        }
    }

    /// Take one look. The first one sets where the count of presses starts.
    pub fn look(&mut self, look: Look) {
        let desk = self.desk;
        let ours = |app: &App| app.pid == desk;
        // The app in front: the desk's own is where the person talks to Eris, never a step.
        let front = look.front.filter(|app| !ours(app));
        if let Some(app) = &front
            && self.front != Some(app.pid)
        {
            self.leave_field(None);
            self.writer.open(app);
            self.front = Some(app.pid);
        }
        let moved = self.presses.is_some_and(|before| look.presses > before);
        self.presses = Some(look.presses);
        if moved {
            match &look.pressed {
                // A press in the desk is the person talking to Eris; a press into a field only
                // moves the focus, which the focus read says.
                Some((app, element)) if ours(app) || takes_text(element) => {}
                Some((app, element)) => {
                    self.flush();
                    self.writer.press(app, element);
                    self.front = Some(app.pid);
                }
                None => self.writer.leave(),
            }
        }
        let focus = match (front, look.focus) {
            (Some(app), Some(element)) if takes_text(&element) => Some((app, element)),
            _ => None,
        };
        let Some((app, element)) = focus else {
            return self.leave_field(look.again.as_ref());
        };
        let still = self
            .field
            .as_ref()
            .is_some_and(|field| field.app.pid == app.pid && same(&field.element, &element));
        if still {
            self.seen(&element);
        } else {
            self.leave_field(look.again.as_ref());
            self.enter(app, element);
        }
    }

    /// The focus came to the field `element` of `app`.
    fn enter(&mut self, app: App, element: Element) {
        if is_secure(&element) {
            let key = (app.pid, element.path.clone());
            if !self.secure.contains(&key) {
                self.secure.push(key);
                self.writer.leave();
            }
            return;
        }
        self.writer.focus(&app, &element);
        let value = element.value.clone();
        self.field = Some(Focused {
            app,
            element,
            from: value.clone(),
            now: value,
        });
    }

    /// The field with the focus holds what `element` says now.
    fn seen(&mut self, element: &Element) {
        if let Some(field) = &mut self.field {
            field.now = element.value.clone();
        }
    }

    /// Write the field's value when it changed since its last step.
    fn flush(&mut self) {
        let Some(field) = &mut self.field else { return };
        if field.now == field.from {
            return;
        }
        let value = field.now.clone().unwrap_or_default();
        field.from = field.now.clone();
        let (app, element) = (field.app.clone(), field.element.clone());
        self.writer.set(&app, &element, &value);
    }

    /// The focus left the field: `again` is it read once more, for what the last keys put in.
    fn leave_field(&mut self, again: Option<&Element>) {
        if let (Some(field), Some(again)) = (&mut self.field, again)
            && same(&field.element, again)
        {
            field.now = again.value.clone();
        }
        self.flush();
        self.field = None;
    }

    /// The steps so far, the field with the focus written as it is now.
    pub fn steps(&self) -> Vec<Step> {
        let mut copy = self.clone();
        copy.flush();
        copy.writer.steps().to_vec()
    }

    /// The steps, and how many things no step could say.
    pub fn finish(mut self) -> (Vec<Step>, u32) {
        self.leave_field(None);
        self.writer.finish()
    }
}
