//! Reading an answer (ADR 0462). A pick runs only when it is not `chat`, its confidence reaches the
//! threshold of the line's language for the model that answered (the stricter one for any other
//! model), every value it needs was found, and it came in time. A number and a site are read from the
//! line by code, never by the model, and an app that does not run is only opened (ADR 0988). Anything
//! else is a turn of the brain, with why.

use std::collections::BTreeMap;
use std::time::Duration;

use desk_spoken::{Lang, number};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use crate::catalogue::{Catalogue, Need, OPEN, Values};
use crate::questions::{ACTION, APP, CHAT, NO_APP, ON};
use crate::there::There;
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
    /// A value the row needs was not found: `app`, `on`, `number` or `site`; or what it would be done
    /// with or on is not there.
    Missing(&'static str),
    /// What it says may mean something else where it was said (ADR 0985).
    Ambiguous,
    /// What it asks for was tried, and came to nothing (ADR 0977, ADR 0985).
    Tried,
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

impl Scored {
    /// How sure an answer of `model` has to be: a model the set was not scored on, more so.
    pub fn threshold_for(&self, model: &str) -> f64 {
        if model == self.model {
            self.threshold
        } else {
            self.stricter
        }
    }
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

    /// Whether a line in some language may be asked about.
    pub fn any(&self) -> bool {
        self.0.values().any(Option::is_some)
    }
}

/// The first number from 0 to 100 the line says: digits, or a word desk-spoken reads as one.
pub fn number_in(line: &str, lang: &str) -> Option<u32> {
    let digits: String = line
        .chars()
        .skip_while(|c| !c.is_ascii_digit())
        .take_while(char::is_ascii_digit)
        .collect();
    let lang = Lang::from_code(lang).unwrap_or(Lang::En);
    let found = if digits.is_empty() {
        line.split_whitespace().find_map(|word| number(word, lang))
    } else {
        digits.parse().ok()
    };
    found.filter(|n| *n <= 100)
}

/// What to do with `decision` about `line`, in the language `lang`, asked with `there` for what it may
/// mean, answered after `took` when `deadline` was the wait.
pub fn read(
    decision: &Decision,
    catalogue: &Catalogue,
    thresholds: &Thresholds,
    (line, lang): (&str, &str),
    there: &There,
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
    let Some(scored) = thresholds.of(lang) else {
        return Way::Brain(Reason::Unscored);
    };
    let threshold = scored.threshold_for(&decided.model);
    match pick(decided, catalogue, threshold, (line, lang), there) {
        Ok(pick) => Way::Pick(pick),
        Err(reason) => Way::Brain(reason),
    }
}

/// What `decided` picks for `line` where each answer that it takes has to be as sure as `threshold`.
pub(crate) fn pick(
    decided: &Decided,
    catalogue: &Catalogue,
    threshold: f64,
    (line, lang): (&str, &str),
    there: &There,
) -> Result<Pick, Reason> {
    let action = decided.answers.get(ACTION).ok_or(Reason::Unsure)?;
    if action.choice == CHAT {
        return Err(Reason::Chat);
    }
    let row = catalogue
        .row(&action.choice)
        .ok_or_else(|| Reason::Unknown(action.choice.clone()))?;
    if action.confidence.is_none_or(|c| c < threshold) {
        return Err(Reason::Unsure);
    }
    let site = there.page();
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
                let index = key.and_then(|k| k.parse::<usize>().ok()?.checked_sub(1));
                let named = index.and_then(|i| there.apps().nth(i));
                let named = named.filter(|(_, runs)| *runs || row.key == OPEN);
                app = named.map(|(name, _)| name);
                // One the line may name is left out only when it surely names none: the act would be
                // in the app in front.
                let none = chosen(APP) == Some(NO_APP) || !decided.answers.contains_key(APP);
                if app.is_none() && !(optional && none) {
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
            Need::Site if site.is_none() => return Err(Reason::Missing("site")),
            Need::Site => {}
        }
    }
    let values = Values {
        app,
        on,
        number: amount,
        site,
        line,
    };
    Ok(Pick {
        key: row.key.clone(),
        command: row.command.clone(),
        args: row.fill(values),
        said: row.said(lang).to_owned(),
    })
}
