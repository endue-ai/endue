//! An act on a web page in words (ADR 0974), as the card of an act on the computer says one: the
//! control by its name and its kind, with the site, in the desk's language. Below that line stands
//! the whole of a text it cuts, or the question a button that only says yes agrees to. What is
//! typed for a password is said nowhere.

use desk_bridge::{WebAction, WebKeyName, WebStep};
use desk_computer::ax::Element;

use super::act_words::whole;
use super::control_words::{control, marked, quote};
use super::words::{phrase, say};
use crate::Language;
use crate::core_web::WebNamed;
use crate::http_binding::host_of;

/// The longest site a line names; of a longer one its end, which says whose it is.
const SITE: usize = 40;

/// An act on a page as a card says it: its line, and what stands below it.
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct PageSaid {
    pub(crate) line: String,
    pub(crate) below: Option<String>,
}

/// What `action` does on the page at `at` with what it reaches, as the page `named` it: a page that
/// could not be read named nothing. None for an act no card holds.
pub(crate) fn page_act(
    language: Option<Language>,
    action: &WebAction,
    named: Option<&WebNamed>,
    at: &str,
) -> Option<PageSaid> {
    let button = |name: &str| control(language, &element("button", name));
    let it = named
        .filter(|named| !named.kind.is_empty())
        .map(|named| control(language, &element(kind(named), &named.name)));
    // Return in a field presses its form's button; other keys there are the field's own.
    let submit = named
        .and_then(|named| named.submit.as_deref())
        .filter(|name| !name.trim().is_empty())
        .map(button);
    let mut below = None;
    let line = match action {
        WebAction::WebPress(_) => {
            let it = it.unwrap_or_else(|| phrase(language, "unread").to_owned());
            say(language, "press", &[("it", &it)])
        }
        WebAction::WebType(typed) => {
            let secret = named.is_some_and(|named| named.secret);
            below = whole(&typed.text).filter(|_| !secret);
            let text = if secret {
                phrase(language, "hidden").to_owned()
            } else {
                quote(language, &typed.text)
            };
            let typing = match it {
                Some(it) => say(language, "type.into", &[("text", &text), ("it", &it)]),
                None => say(language, "type", &[("text", &text)]),
            };
            let enter = keys(language, "Return", submit);
            say(language, "then", &[("a", &typing), ("b", &enter)])
        }
        WebAction::WebKey(key) => match key.key {
            WebKeyName::Enter => keys(language, "Return", submit.or(it)),
            WebKeyName::Space => keys(language, "Space", it),
            WebKeyName::Backspace => keys(language, "Backspace", it),
            _ => keys(language, "Delete", it),
        },
        _ => return None,
    };
    let asked = named.and_then(|named| named.question(action));
    Some(PageSaid {
        line: placed(language, &line, at),
        below: below.or_else(|| asked.map(|words| marked(language, words))),
    })
}

/// A step to a page a form was sent for, which may send that form again.
pub(crate) fn page_resend(language: Option<Language>, step: WebStep, at: &str) -> PageSaid {
    let step = match step {
        WebStep::Back => "do.back",
        WebStep::Forward => "do.forward",
        WebStep::Reload | WebStep::Stop => "do.reload",
    };
    let line = say(language, "web.resend", &[("what", phrase(language, step))]);
    PageSaid {
        line: placed(language, &line, at),
        below: None,
    }
}

/// Pressing the key named `key`, on `it` when that is known.
fn keys(language: Option<Language>, key: &str, it: Option<String>) -> String {
    match it {
        Some(it) => say(language, "keys.on", &[("keys", key), ("it", &it)]),
        None => say(language, "keys", &[("keys", key)]),
    }
}

/// `what` with the site of the page at `at`, when it is of one.
fn placed(language: Option<Language>, what: &str, at: &str) -> String {
    let Some(host) = host_of(at) else {
        return what.to_owned();
    };
    let site = match host.chars().count().checked_sub(SITE) {
        Some(over) if over > 0 => format!("…{}", host.chars().skip(over + 1).collect::<String>()),
        _ => host,
    };
    say(language, "in", &[("what", what), ("app", &site)])
}

/// The kind of what the page `named`, a password's field apart.
fn kind(named: &WebNamed) -> &str {
    if named.secret {
        "password"
    } else {
        &named.kind
    }
}

/// The element a page's `kind` is on the computer.
fn element(kind: &str, name: &str) -> Element {
    let role = match kind {
        "link" => "AXLink",
        "button" => "AXButton",
        "checkbox" => "AXCheckBox",
        "radio" => "AXRadioButton",
        "tab" => "AXTabButton",
        "select" => "AXPopUpButton",
        "field" => "AXTextField",
        "password" => "AXSecureTextField",
        _ => "AXRow",
    };
    let element = Element::new(role);
    if name.trim().is_empty() {
        element
    } else {
        element.title(name)
    }
}

#[cfg(test)]
#[path = "page_words_tests.rs"]
mod tests;
