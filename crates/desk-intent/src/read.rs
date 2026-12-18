//! Reading an answer (ADR 0462). A pick runs only when it is not `chat`, its confidence reaches the
//! threshold of the line's language for the model that answered (the stricter one for any other
//! model), every value it needs was found, and it came in time. A number is read from the line by
//! code, never by the model. Anything else is a turn of the brain, with why.

use std::collections::BTreeMap;
use std::time::Duration;

use desk_spoken::{Lang, number};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use crate::catalogue::{Catalogue, Need};
use crate::questions::{ACTION, APP, CHAT, ON};
use crate::wire::{Decided, Decision};

/// Why a line goes to the brain.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Reason {
    Long,
    Attached,
    SignedOut,
    Offline,
    OtherBrain,
    Notice,
    /// endue AI answered a while ago that it serves no decision relay (`UNSERVED`).
    Unserved,
    /// The desk has no decision client.
    NoClient,
    /// The language has no scored set.
    Unscored,
    /// The relay answered no decision: timeout, error, unconfigured or notice.
    Undecided(String),
    /// The client failed.
    Failed,
    Late,
    Chat,
    /// Below the threshold, or no confidence at all.
    Unsure,
    /// A key that is no row's.
    Unknown(String),
    /// A value the row needs was not found: `app`, `on` or `number`.
    Missing(&'static str),
}

/// A command to run now, as the person's own act.
#[derive(Debug, Clone, PartialEq)]
pub struct Pick {
    pub key: String,
    pub command: String,
    pub args: Map<String, Value>,
    /// What Eris says once it ran.
    pub said: String,
}

/// Run the pick, or hand the line to the brain.
#[derive(Debug, Clone, PartialEq)]
pub enum Way {
    Pick(Pick),
    Brain(Reason),
}

/// One language's scored set: the model it was scored on, the threshold for that model, the
/// stricter one for any other, and what scoring measured.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Scored {
    pub model: String,
    pub threshold: f64,
    pub stricter: f64,
    /// False acts at the threshold, over the examples.
    pub false_acts: f64,
    /// How many examples would act at the threshold, over the examples.
    pub acts: f64,
    pub examples: usize,
}

/// The thresholds by language (`thresholds.json`); a language without a scored set is null.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(transparent)]
pub struct Thresholds(pub BTreeMap<String, Option<Scored>>);

impl Thresholds {
    /// The desk's own, as the last scoring committed them.
    pub fn builtin() -> Self {
        serde_json::from_str(include_str!("../thresholds.json")).unwrap_or_default()
    }

    pub fn of(&self, lang: &str) -> Option<&Scored> {
        self.0.get(lang).and_then(Option::as_ref)
    }
}

/// `ko` when the line holds Hangul, else `en`.
pub fn language_of(line: &str) -> &'static str {
    let hangul =
        |c: char| ('\u{AC00}'..='\u{D7A3}').contains(&c) || ('\u{3131}'..='\u{318E}').contains(&c);
    if line.chars().any(hangul) { "ko" } else { "en" }
}

/// The first number from 0 to 100 the line says: digits, or a word desk-spoken reads as one.
pub fn number_in(line: &str, lang: &str) -> Option<u32> {
    let digits: String = line
        .chars()
        .skip_while(|c| !c.is_ascii_digit())
        .take_while(char::is_ascii_digit)
        .collect();
    let lang = if lang == "ko" { Lang::Ko } else { Lang::En };
    let found = if digits.is_empty() {
        line.split_whitespace().find_map(|word| number(word, lang))
    } else {
        digits.parse().ok()
    };
    found.filter(|n| *n <= 100)
}

/// What to do with `decision` about `line`, asked with the running `apps` in key order, answered
/// after `took` when `deadline` was the wait.
pub fn read(
    decision: &Decision,
    catalogue: &Catalogue,
    thresholds: &Thresholds,
    line: &str,
    apps: &[String],
    took: Duration,
    deadline: Duration,
) -> Way {
    let decided = match decision {
        Decision::Undecided(no) => return Way::Brain(Reason::Undecided(no.reason.clone())),
        Decision::Decided(yes) => yes,
    };
    if took > deadline {
        return Way::Brain(Reason::Late);
    }
    let lang = language_of(line);
    let Some(scored) = thresholds.of(lang) else {
        return Way::Brain(Reason::Unscored);
    };
    match pick(decided, catalogue, scored, line, lang, apps) {
        Ok(pick) => Way::Pick(pick),
        Err(reason) => Way::Brain(reason),
    }
}

fn pick(
    decided: &Decided,
    catalogue: &Catalogue,
    scored: &Scored,
    line: &str,
    lang: &str,
    apps: &[String],
) -> Result<Pick, Reason> {
    let action = decided.answers.get(ACTION).ok_or(Reason::Unsure)?;
    if action.choice == CHAT {
        return Err(Reason::Chat);
    }
    let row = catalogue
        .row(&action.choice)
        .ok_or_else(|| Reason::Unknown(action.choice.clone()))?;
    let threshold = if decided.model == scored.model {
        scored.threshold
    } else {
        scored.stricter
    };
    if action.confidence.is_none_or(|c| c < threshold) {
        return Err(Reason::Unsure);
    }
    let chosen = |question: &str| {
        decided
            .answers
            .get(question)
            .filter(|a| a.confidence.is_some_and(|c| c >= threshold))
            .map(|a| a.choice.as_str())
    };
    let (mut app, mut on, mut amount) = (None, None, None);
    for need in row.needs() {
        match need {
            Need::App { optional } => {
                let key = chosen(APP).and_then(|k| k.strip_prefix('a'));
                let index = key.and_then(|k| k.parse::<usize>().ok());
                app = index
                    .and_then(|i| apps.get(i.checked_sub(1)?))
                    .map(String::as_str);
                if app.is_none() && !optional {
                    return Err(Reason::Missing("app"));
                }
            }
            Need::On => {
                on = match chosen(ON) {
                    Some("on") => Some(true),
                    Some("off") => Some(false),
                    _ => return Err(Reason::Missing("on")),
                };
            }
            Need::Number => {
                amount = Some(number_in(line, lang).ok_or(Reason::Missing("number"))?);
            }
        }
    }
    Ok(Pick {
        key: row.key.clone(),
        command: row.command.clone(),
        args: row.fill(app, on, amount),
        said: row.said(lang).to_owned(),
    })
}
