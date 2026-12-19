//! A task as steps (ADR 0833): what a person or an agent did on the computer, by app, role and
//! title, never by a point on the screen, so a step finds its element again after windows move.
//!
//! A `Writer` takes what was done, one thing at a time, and writes the steps: an app's `Open`
//! only when the app changes, a press into a field and the text that follows it as one `Set`, a
//! field's later value in place of its earlier one, chords in a row as one `Keys`. What no step can
//! say (a point with nothing named under it, a drag, a document opened) is counted as `left`, and
//! a secure field's value is never written: it is left too. The agents' trail and the watching of
//! the person (`watch`) share it. Pure.

use crate::apps::App;
use crate::ax::{Element, normalize_role};

/// The most steps a task holds; more are left.
pub const MAX_STEPS: usize = 50;
/// A title or a value is cut to this many characters.
pub const MAX_TITLE: usize = 500;
pub const MAX_VALUE: usize = 2_000;
/// The most chords one keys step holds.
pub const MAX_CHORDS: usize = 16;

/// The roles whose value is what the person types: content, never a name.
const FIELDS: [&str; 5] = [
    "textfield",
    "textarea",
    "combobox",
    "searchfield",
    "securetextfield",
];

/// What a step does.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Doing {
    /// Bring the app forward, launching it when it does not run.
    Open,
    /// Press the element (AXPress).
    Press,
    /// Put this text into the field.
    Set(String),
    /// Press these chords in the app in front (`cmd+s`).
    Keys(Vec<String>),
}

/// An element as a step names it: its role and the words a person reads on it.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct Named {
    pub role: String,
    pub title: Option<String>,
}

/// The app a step happens in.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StepApp {
    pub bundle_id: String,
    pub name: String,
}

impl StepApp {
    /// The app as a step names it; `None` for an app without a bundle id.
    pub fn of(app: &App) -> Option<Self> {
        let bundle_id = app.bundle_id.as_deref()?.trim();
        if bundle_id.is_empty() {
            return None;
        }
        let name = cut(&app.name, MAX_TITLE);
        Some(Self {
            name: if name.is_empty() {
                bundle_id.to_owned()
            } else {
                name
            },
            bundle_id: bundle_id.to_owned(),
        })
    }
}

/// One step of a task.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Step {
    pub app: StepApp,
    /// The element pressed or set; `None` for `Open` and `Keys`.
    pub element: Option<Named>,
    pub doing: Doing,
}

/// `text` trimmed and cut to `max` characters.
fn cut(text: &str, max: usize) -> String {
    text.trim().chars().take(max).collect()
}

/// Whether an element of `role` holds what the person types.
pub fn is_field(role: &str) -> bool {
    FIELDS.contains(&normalize_role(role).as_str())
}

/// Whether `element` is a password field or other secure input, by its role or subrole.
pub fn is_secure(element: &Element) -> bool {
    let secure = |role: &str| normalize_role(role) == "securetextfield";
    secure(&element.role) || element.subrole.as_deref().is_some_and(secure)
}

/// Whether `element` takes typing: a field by its role or subrole.
pub fn takes_text(element: &Element) -> bool {
    is_field(&element.role) || element.subrole.as_deref().is_some_and(is_field)
}

/// How a step names `element`: its role, and its title, else its description; an element that
/// holds no typing may be named by its value too (a static text, a menu's choice). A field's
/// value is what was typed into it, so it never names the field.
pub fn named(element: &Element) -> Named {
    let words = |text: &Option<String>| {
        text.as_deref()
            .map(|t| cut(t, MAX_TITLE))
            .filter(|t| !t.is_empty())
    };
    let value = if takes_text(element) {
        None
    } else {
        words(&element.value)
    };
    Named {
        role: cut(&element.role, 64),
        title: words(&element.title)
            .or_else(|| words(&element.description))
            .or(value),
    }
}

/// A field being typed into: the app and how the step names it.
#[derive(Debug, Clone, PartialEq)]
struct Field {
    app: StepApp,
    named: Named,
    secure: bool,
}

/// Steps as they are written.
#[derive(Debug, Clone, Default)]
pub struct Writer {
    steps: Vec<Step>,
    left: u32,
    /// The field a press or the focus went to last, which typing goes into.
    field: Option<Field>,
}

impl Writer {
    pub fn new() -> Self {
        Self::default()
    }

    fn push(&mut self, step: Step) {
        if self.steps.len() >= MAX_STEPS {
            self.left += 1;
        } else {
            self.steps.push(step);
        }
    }

    /// The app the last step happened in.
    fn last_app(&self) -> Option<&StepApp> {
        self.steps.last().map(|step| &step.app)
    }

    /// What no step can say happened.
    pub fn leave(&mut self) {
        self.left += 1;
    }

    /// `app` came to the front, or was opened: an `Open` when the steps were in another app.
    pub fn open(&mut self, app: &App) {
        let Some(at) = StepApp::of(app) else {
            return self.leave();
        };
        if self.last_app() != Some(&at) {
            self.field = None;
            self.push(Step {
                app: at,
                element: None,
                doing: Doing::Open,
            });
        }
    }

    /// Make sure the steps are in `app` before one happens there.
    fn into_app(&mut self, app: &App) -> Option<StepApp> {
        let at = StepApp::of(app)?;
        if self.last_app() != Some(&at) {
            self.open(app);
        }
        Some(at)
    }

    /// `element` of `app` was pressed: a field takes the focus (the text after it is its value),
    /// anything else is a `Press`.
    pub fn press(&mut self, app: &App, element: &Element) {
        if takes_text(element) {
            return self.focus(app, element);
        }
        let Some(at) = self.into_app(app) else {
            return self.leave();
        };
        self.field = None;
        self.push(Step {
            app: at,
            element: Some(named(element)),
            doing: Doing::Press,
        });
    }

    /// The field `element` of `app` took the focus: typing goes into it. Not a field: nothing.
    pub fn focus(&mut self, app: &App, element: &Element) {
        if !takes_text(element) {
            return;
        }
        let Some(at) = self.into_app(app) else {
            return self.leave();
        };
        self.field = Some(Field {
            app: at,
            named: named(element),
            secure: is_secure(element),
        });
    }

    /// The field `element` of `app` holds `value` now: a `Set`, in place of one of the same field
    /// just before it. A secure field's value is never written: it is left.
    pub fn set(&mut self, app: &App, element: &Element, value: &str) {
        if is_secure(element) {
            return self.leave();
        }
        let Some(at) = self.into_app(app) else {
            return self.leave();
        };
        let named = named(element);
        let value = cut_value(value);
        if let Some(last) = self.steps.last_mut()
            && last.app == at
            && last.element.as_ref() == Some(&named)
            && matches!(last.doing, Doing::Set(_))
        {
            last.doing = Doing::Set(value);
            return;
        }
        self.field = Some(Field {
            app: at.clone(),
            named: named.clone(),
            secure: false,
        });
        self.push(Step {
            app: at,
            element: Some(named),
            doing: Doing::Set(value),
        });
    }

    /// `text` was typed in `app`: into the field the focus went to (`focus` read before the
    /// typing, else the last pressed field), as its `Set`. Typing into nothing named, or into a
    /// secure field, is left.
    pub fn text(&mut self, app: &App, focus: Option<&Element>, text: &str) {
        if let Some(element) = focus.filter(|e| takes_text(e)) {
            self.focus(app, element);
        }
        let at = StepApp::of(app);
        let Some(field) = self.field.clone().filter(|f| Some(&f.app) == at.as_ref()) else {
            return self.leave();
        };
        if field.secure {
            return self.leave();
        }
        // Typing after a set of the same field adds to it, as the keys did.
        let before = match self.steps.last() {
            Some(Step {
                app,
                element: Some(named),
                doing: Doing::Set(value),
            }) if *app == field.app && *named == field.named => value.clone(),
            _ => String::new(),
        };
        let value = format!("{before}{text}");
        if let Some(last) = self.steps.last_mut()
            && !before.is_empty()
        {
            last.doing = Doing::Set(cut_value(&value));
            return;
        }
        self.push(Step {
            app: field.app,
            element: Some(field.named),
            doing: Doing::Set(cut_value(&value)),
        });
    }

    /// `chords` were pressed in `app`: one `Keys` with the chords pressed just before in it.
    pub fn keys(&mut self, app: &App, chords: &[String]) {
        let Some(at) = self.into_app(app) else {
            return self.leave();
        };
        if let Some(Step {
            app: last,
            doing: Doing::Keys(held),
            ..
        }) = self.steps.last_mut()
            && *last == at
            && held.len() + chords.len() <= MAX_CHORDS
        {
            held.extend(chords.iter().cloned());
            return;
        }
        let chords: Vec<String> = chords.iter().take(MAX_CHORDS).cloned().collect();
        if chords.is_empty() {
            return;
        }
        self.push(Step {
            app: at,
            element: None,
            doing: Doing::Keys(chords),
        });
    }

    /// The steps so far.
    pub fn steps(&self) -> &[Step] {
        &self.steps
    }

    /// The steps, and how many things no step could say.
    pub fn finish(self) -> (Vec<Step>, u32) {
        (self.steps, self.left)
    }
}

fn cut_value(value: &str) -> String {
    value.chars().take(MAX_VALUE).collect()
}
