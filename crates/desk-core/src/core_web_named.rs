//! What an agent's act on a web page may cost (ADR 0974), read as an act on the computer is (ADR
//! 0896): the page says what the act reaches (`WebViews::named`), and the one risk table reads its
//! name, or, for a button that only says yes, the words round it. A link that leads to another page
//! costs what following it does, nothing, unless its short name pays, deletes or sends; Return in a
//! field costs what its form's button does, or sends where the field is for a message. A page that
//! cannot be read at all says nothing, and its act waits for the person.

use std::cmp::Reverse;

use desk_bridge::{ApprovalRisk, WebAction, WebKeyName};
use desk_spoken::Risk;
use serde::Deserialize;

use crate::computer::bridge_risk;

/// The longest name of a link that is a word to press: more is a headline.
const HEADLINE: usize = 20;
/// Words of a notice about cookies, which every site shows and whose yes costs nothing.
const COOKIES: [&str; 3] = ["cookie", "쿠키", "クッキー"];

/// What the page says of the element an act reaches, and of the part of the page it stands in.
#[derive(Clone, Debug, Default, PartialEq, Eq, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct WebNamed {
    /// Its kind as `web.read` writes it (`link`, `button`, `field`…), empty where nothing has the
    /// keys.
    pub kind: String,
    pub name: String,
    /// Whether it is a link to another page of the web.
    pub leads: bool,
    /// Whether it is a field that searches.
    pub searches: bool,
    /// Whether it is a password's field: what is typed there is said nowhere.
    pub secret: bool,
    /// The button Return presses for a field: its form's.
    pub submit: Option<String>,
    /// How many buttons and links the part has.
    pub buttons: u64,
    /// The part's lines.
    pub lines: Vec<WebLine>,
    /// The names of the part's fields that hold what was written there.
    pub written: Vec<String>,
}

/// A line of a page, and whether it is a heading.
#[derive(Clone, Debug, Default, PartialEq, Eq, Deserialize)]
#[serde(default)]
pub struct WebLine {
    pub text: String,
    pub heading: bool,
}

/// What an act on a page costs.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Cost {
    /// Nothing the page says: a small act.
    None,
    Of(Risk),
    /// The page could not be read.
    Unread,
}

impl Cost {
    pub(crate) fn risk(self) -> Option<ApprovalRisk> {
        match self {
            Self::Of(risk) => Some(bridge_risk(risk)),
            Self::None | Self::Unread => None,
        }
    }

    /// Whether it is asked for at every call, whatever the person allowed on the site.
    pub(crate) fn every_time(self) -> bool {
        matches!(self, Self::Of(Risk::Pay | Risk::Delete))
    }

    fn of(risk: Option<Risk>) -> Self {
        risk.map_or(Self::None, Self::Of)
    }
}

/// The element `action` reaches: none for the one that has the keys.
pub(crate) fn reaches(action: &WebAction) -> Option<&str> {
    match action {
        WebAction::WebPress(press) => Some(&press.r#ref),
        WebAction::WebType(typed) => typed.r#ref.as_deref(),
        WebAction::WebKey(key) => key.r#ref.as_deref(),
        _ => None,
    }
}

impl WebNamed {
    /// What `action`, which reaches this, costs.
    pub(crate) fn cost(&self, action: &WebAction) -> Cost {
        let field = matches!(self.kind.as_str(), "field" | "select");
        match action {
            WebAction::WebPress(_) => self.pressed(),
            WebAction::WebType(_) => self.returned(),
            WebAction::WebKey(key) => match key.key {
                WebKeyName::Enter if self.kind.is_empty() => Cost::None,
                WebKeyName::Enter if self.kind == "field" => self.returned(),
                WebKeyName::Enter => self.pressed(),
                // On a link and on the page itself it only scrolls.
                WebKeyName::Space if field || self.leads || self.kind.is_empty() => Cost::None,
                WebKeyName::Space => self.pressed(),
                WebKeyName::Backspace | WebKeyName::Delete if !field => Cost::Of(Risk::Delete),
                _ => Cost::None,
            },
            _ => Cost::None,
        }
    }

    fn pressed(&self) -> Cost {
        let name = self.name.trim();
        if matches!(self.kind.as_str(), "field" | "select") {
            return Cost::None;
        }
        if name.is_empty() {
            // A button that is only a picture, beside a message that waits to go.
            let sends = self.kind == "button" && self.holds_message();
            return Cost::of(sends.then_some(Risk::Send));
        }
        if self.leads {
            let short = name.chars().count() <= HEADLINE;
            let named = short.then(|| Risk::named(name)).flatten();
            return Cost::of(
                named.filter(|risk| matches!(risk, Risk::Pay | Risk::Delete | Risk::Send)),
            );
        }
        self.button(name)
    }

    /// What a button named `name` in this part costs.
    fn button(&self, name: &str) -> Cost {
        let own = Risk::control(&self.role(), name);
        let yes = Risk::says_yes("button", name);
        // "Reply" opens a field for it, and sends what is written there.
        let sends = (yes || Risk::line_break(name).is_some()) && self.holds_message();
        let sends = sends.then_some(Risk::Send);
        let asked = yes.then(|| self.asked()).flatten().map(|(risk, _)| risk);
        let found = [own, sends, asked].into_iter().flatten().min();
        Cost::of(found.filter(|risk| *risk != Risk::Agree || !self.of_cookies(name)))
    }

    /// Whether the part has a field for a message or a comment with something written in it.
    fn holds_message(&self) -> bool {
        let mut fields = self.written.iter();
        fields.any(|field| Risk::line_break(field).is_some())
    }

    /// What Return costs with the keys on this field.
    fn returned(&self) -> Cost {
        let name = self.name.trim();
        if self.searches || Risk::searches(name) {
            return Cost::None;
        }
        if let Some(sends) = Risk::line_break(name) {
            return Cost::Of(sends);
        }
        match self.submit.as_deref().map(str::trim) {
            Some(submit) if !submit.is_empty() => {
                let button = Self {
                    kind: "button".to_owned(),
                    ..self.clone()
                };
                button.button(submit)
            }
            _ => Cost::None,
        }
    }

    /// What a button that only says yes agrees to, in the page's own words: the one `action` presses,
    /// or the one Return presses from a field.
    pub(crate) fn question(&self, action: &WebAction) -> Option<&str> {
        let name = match action {
            _ if self.kind != "field" => &self.name,
            WebAction::WebType(_) => self.submit.as_deref()?,
            WebAction::WebKey(key) if key.key == WebKeyName::Enter => self.submit.as_deref()?,
            _ => return None,
        };
        let yes = Risk::says_yes("button", name.trim());
        yes.then(|| self.asked()).flatten().map(|(_, line)| line)
    }

    /// The dearest thing the part's lines ask for, and the longest line that does. Beside one button
    /// alone a plain line only tells of something: a question has a way out of it.
    fn asked(&self) -> Option<(Risk, &str)> {
        let alone = self.buttons < 2;
        let asks = |line: &&WebLine| !alone || line.heading || line.text.contains(['?', '？']);
        let lines = self.lines.iter().filter(asks);
        lines
            .filter_map(|line| Some((Risk::asked(&line.text, line.heading)?, &*line.text)))
            .min_by_key(|(risk, line)| (*risk, Reverse(line.len())))
    }

    fn of_cookies(&self, name: &str) -> bool {
        let lines = self.lines.iter().map(|line| line.text.as_str());
        lines.chain([name]).any(|text| {
            let text = text.to_lowercase();
            COOKIES.iter().any(|word| text.contains(word))
        })
    }

    /// Its kind as the risk table reads roles: a button's whole name is read, of the rest a short one.
    fn role(&self) -> String {
        match self.kind.as_str() {
            "radio" => "radiobutton".to_owned(),
            kind => kind.to_owned(),
        }
    }
}

#[cfg(test)]
#[path = "core_web_named_tests.rs"]
mod tests;
