//! What an act does, in words (ADR 0896). The approval card, the banner and the replay say it in
//! the desk's language and name the control it reaches as the screen names it, with its kind, and
//! the exact text it types; a password field's text is said nowhere. An act whose control nothing
//! names is said by its place, as `desk-computer` says it. The same words in English are the act's
//! summary, for the agent and the log.

use desk_computer::Action;
use desk_computer::apps::{App, AppOp, Launch};
use desk_computer::ax::{AxAction, Element, Setting};
use desk_computer::gesture::Gesture;
use desk_computer::input::{Button, Mouse};
use desk_computer::screen::WindowAct;

use super::aim::Aim;
use super::control_words::{LINE, control, marked, quote};
use super::plan_words::Step;
use super::words::{english, find, phrase, say};
use crate::Language;

/// The most of a text the card shows below its line.
const WHOLE: usize = 4_000;

/// One act in words: `what` it does and that with the app it is in, in English for the agent and
/// the log and in the desk's language for the person, and the whole text it types when the line
/// cuts it.
pub(super) struct Said {
    pub(super) summary: String,
    pub(super) banner: String,
    pub(super) card: String,
    pub(super) detail: Option<String>,
}

/// Where an act takes place: the app it reaches, and the one a drag ends on when it is another.
pub(super) struct Where<'a> {
    pub(super) app: Option<&'a App>,
    pub(super) end: Option<&'a str>,
}

impl Said {
    pub(super) fn of(
        language: Option<Language>,
        actions: &[Action],
        aim: &Aim,
        at: &Where<'_>,
    ) -> Self {
        let banner = said(language, actions, aim, at.app);
        let summary = said(None, actions, aim, at.app);
        Self {
            summary: placed(None, summary, actions, at),
            card: placed(language, banner.clone(), actions, at),
            banner,
            detail: detail(actions, aim).or_else(|| question(language, aim)),
        }
    }
}

/// A `verb` of an app's connector in words, with what it is `about`, and the same with its app: a
/// verb of the person's own connector by its name.
pub(super) fn verb(
    language: Option<Language>,
    verb: &str,
    about: Option<&str>,
    app: &App,
) -> (String, String) {
    let own = || say(language, "do.own", &[("verb", &quote(language, verb))]);
    let what = find(language, &format!("do.{verb}")).map_or_else(own, str::to_owned);
    let what = match about {
        Some(about) => {
            let about = quote(language, about);
            say(language, "do.about", &[("what", &what), ("about", &about)])
        }
        None => what,
    };
    let card = say(language, "in", &[("what", &what), ("app", &app.name)]);
    (what, card)
}

/// `what` with the app it is done in, or the two apps a drag spans.
fn placed(language: Option<Language>, what: String, actions: &[Action], at: &Where<'_>) -> String {
    let from = at.app.map(|app| app.name.as_str());
    match (from, at.end) {
        (from, Some(to)) => {
            let from = from.unwrap_or("the screen");
            say(
                language,
                "across",
                &[("what", &what), ("from", from), ("to", to)],
            )
        }
        (Some(app), None) if !names_app(actions) => {
            say(language, "in", &[("what", &what), ("app", app)])
        }
        _ => what,
    }
}

/// Whether the act is about an app itself, so its words name it already.
fn names_app(actions: &[Action]) -> bool {
    actions.iter().all(|action| {
        matches!(
            action,
            Action::App { .. } | Action::Launch(_) | Action::Open(_) | Action::Visit(_)
        )
    })
}

/// The text an act types, as its line says it.
fn typed(language: Option<Language>, text: &str, into: Option<&Element>) -> String {
    if into.is_some_and(Element::is_secure) {
        phrase(language, "hidden").to_owned()
    } else {
        quote(language, text)
    }
}

/// The whole of what an act types, or of the address it opens, for the card, when its line cuts it.
fn detail(actions: &[Action], aim: &Aim) -> Option<String> {
    let text = actions.iter().find_map(|action| match action {
        Action::Text(text) => Some(text),
        Action::Set {
            setting: Setting::Value(text),
            ..
        } => Some(text),
        Action::Visit(visit) => Some(&visit.url),
        _ => None,
    })?;
    whole(text).filter(|_| !aim.secure())
}

/// The whole of `text`, when a line cuts it.
pub(super) fn whole(text: &str) -> Option<String> {
    let whole = text.trim();
    let cut = whole.chars().count() > LINE || whole.lines().count() > 1;
    cut.then(|| match whole.char_indices().nth(WHOLE) {
        Some((end, _)) => format!("{}…", &whole[..end]),
        None => whole.to_owned(),
    })
}

/// The question a control that only says yes agrees to, in the screen's own words.
fn question(language: Option<Language>, aim: &Aim) -> Option<String> {
    let words = aim.asked.as_ref()?.words.as_deref()?;
    let line: Vec<&str> = words.split_whitespace().collect();
    Some(marked(language, &line.join(" ")))
}

/// What `actions` do, in words, one after another.
fn said(language: Option<Language>, actions: &[Action], aim: &Aim, app: Option<&App>) -> String {
    let chords: Vec<String> = actions
        .iter()
        .map_while(|action| match action {
            Action::Key(chord) => Some(chord.to_string()),
            _ => None,
        })
        .collect();
    if !english(language) && !chords.is_empty() && chords.len() == actions.len() {
        return keys(language, &chords.join(", "), aim);
    }
    actions
        .iter()
        .map(|action| one(language, action, aim, app))
        .reduce(|a, b| say(language, "then", &[("a", &a), ("b", &b)]))
        .unwrap_or_default()
}

fn one(language: Option<Language>, action: &Action, aim: &Aim, app: Option<&App>) -> String {
    let element = aim.element.as_ref();
    let en = english(language);
    let it = |place: String| match element {
        Some(element) => control(language, element),
        None => say(language, "place", &[("at", &place)]),
    };
    let on = |key, it: &str| say(language, key, &[("it", it)]);
    let named = |pid: i32| app.map_or_else(|| format!("pid {pid}"), |app| app.name.clone());
    match action {
        // English says an act on nothing named by its place, as it always did.
        Action::Mouse(Mouse::Click { .. }) | Action::Perform { .. } | Action::Set { .. }
            if en && element.is_none() =>
        {
            action.describe()
        }
        Action::Mouse(Mouse::Click { at, button, count }) => {
            let said = on(click(*button, *count), &it(at.to_string()));
            // The name says what is there; for the agent, where it lands stays the click's own.
            if en { format!("{said} at {at}") } else { said }
        }
        Action::Mouse(Mouse::Drag { .. }) if en && element.is_none() && aim.end.is_none() => {
            action.describe()
        }
        Action::Mouse(Mouse::Drag { from, to }) => {
            let end = match &aim.end {
                Some(end) => control(language, end),
                None => say(language, "place", &[("at", &to.to_string())]),
            };
            let values = [("it", it(from.to_string())), ("end", end)];
            let values = values
                .each_ref()
                .map(|(part, value)| (*part, value.as_str()));
            say(language, "drag", &values)
        }
        Action::Gesture(_) if en && element.is_none() && aim.end.is_none() => action.describe(),
        Action::Gesture(gesture) => {
            let mouse = Action::Mouse(gesture.mouse);
            with(language, one(language, &mouse, aim, app), gesture)
        }
        Action::Mouse(_) if en => action.describe(),
        Action::Mouse(Mouse::Move { to }) => say(language, "move", &[("to", &to.to_string())]),
        Action::Mouse(Mouse::Scroll { dx, dy, .. }) => scroll(language, *dx, *dy),
        Action::Key(chord) => keys(language, &chord.to_string(), aim),
        Action::Text(_) if en && element.is_none() => action.describe(),
        Action::Text(text) => {
            let text = typed(language, text, element);
            match element.filter(|e| e.takes_text() || e.name().is_some()) {
                Some(field) => {
                    let field = control(language, field);
                    say(language, "type.into", &[("text", &text), ("it", &field)])
                }
                None => say(language, "type", &[("text", &text)]),
            }
        }
        Action::Perform { action, element } => on(perform(*action), &it(element.describe())),
        Action::Set {
            element: at,
            setting,
        } => match setting {
            Setting::Focused(_) => on("focus", &it(at.describe())),
            Setting::Value(value) => {
                let text = typed(language, value, element);
                let values = [("it", it(at.describe())), ("text", text)];
                let values = values
                    .each_ref()
                    .map(|(part, value)| (*part, value.as_str()));
                say(language, "fill", &values)
            }
        },
        Action::Launch(_) if en => action.describe(),
        Action::Launch(Launch::BundleId(id) | Launch::Path(id)) => {
            on("open", app.map_or(id, |app| &app.name))
        }
        Action::App { op, pid } => match op {
            AppOp::Activate => on("front", &named(*pid)),
            AppOp::Hide => on("hide", &named(*pid)),
            AppOp::Quit => on("quit", &named(*pid)),
            AppOp::ForceQuit => on("quit.force", &named(*pid)),
        },
        Action::Window { act, .. } => match &aim.window {
            Some(window) => {
                let titled = window
                    .title
                    .clone()
                    .filter(|title| !title.trim().is_empty());
                let title = titled.unwrap_or_else(|| window.app.clone());
                match act {
                    WindowAct::Frame(_) => on("window.frame", &quote(language, &title)),
                    act => Step::Window(*act, title).said(language),
                }
            }
            None => action.describe(),
        },
        Action::Open(open) if en => open.to_string(),
        Action::Open(open) => {
            let file = open.file.file_name().unwrap_or_default().to_string_lossy();
            let what = on("open", &quote(language, &file));
            say(language, "in", &[("what", &what), ("app", &open.app.name)])
        }
        Action::Visit(visit) => {
            let what = on("open", &quote(language, &visit.url));
            say(
                language,
                "in",
                &[("what", &what), ("app", &visit.browser.name)],
            )
        }
    }
}

/// `what` a gesture does, with the points it passes, the keys held through it and its hold.
fn with(language: Option<Language>, what: String, gesture: &Gesture) -> String {
    let mut said = what;
    if !gesture.through.is_empty() {
        let n = gesture.through.len().to_string();
        said = say(language, "past", &[("what", &said), ("n", &n)]);
    }
    if !gesture.modifiers.is_empty() {
        let keys = gesture.modifiers.to_string();
        said = say(language, "held.keys", &[("what", &said), ("keys", &keys)]);
    }
    if !gesture.hold.is_zero() {
        let n = gesture.hold.as_secs_f64().to_string();
        said = say(language, "held.button", &[("what", &said), ("n", &n)]);
    }
    said
}

/// Chords, and the control they press: the button Return goes to, or the one the keys are on when it
/// takes no text.
fn keys(language: Option<Language>, chords: &str, aim: &Aim) -> String {
    let ready = aim.asked.as_ref().and_then(|asked| asked.button.as_ref());
    let on = || aim.element.as_ref().filter(|e| !e.takes_text());
    let pressed = ready.or_else(on).filter(|e| e.name().is_some());
    match pressed {
        Some(element) => {
            let it = control(language, element);
            say(language, "keys.on", &[("keys", chords), ("it", &it)])
        }
        None => say(language, "keys", &[("keys", chords)]),
    }
}

fn scroll(language: Option<Language>, dx: i32, dy: i32) -> String {
    let part = |by: i32, ahead, back| {
        let key = if by > 0 { ahead } else { back };
        (by != 0).then(|| say(language, key, &[("n", &by.unsigned_abs().to_string())]))
    };
    [
        part(dy, "scroll.down", "scroll.up"),
        part(dx, "scroll.right", "scroll.left"),
    ]
    .into_iter()
    .flatten()
    .reduce(|a, b| say(language, "then", &[("a", &a), ("b", &b)]))
    .unwrap_or_default()
}

fn click(button: Button, count: u8) -> &'static str {
    match (button, count) {
        (Button::Left, 2) => "click.double",
        (Button::Left, 3) => "click.triple",
        (Button::Left, _) => "click",
        (Button::Right, _) => "click.right",
        (Button::Middle, _) => "click.middle",
    }
}

fn perform(action: AxAction) -> &'static str {
    match action {
        AxAction::Press => "press",
        AxAction::Pick => "pick",
        AxAction::ShowMenu => "menu",
        AxAction::Increment => "step.up",
        AxAction::Decrement => "step.down",
        AxAction::Confirm => "confirm",
        AxAction::Cancel => "cancel",
        AxAction::Raise => "front",
    }
}

#[cfg(test)]
#[path = "act_words_tests.rs"]
mod tests;
