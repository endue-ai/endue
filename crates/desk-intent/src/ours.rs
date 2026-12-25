//! What a line may ask of the desk's own windows (`ours.json`, ADR 0999): per act a command of the
//! desk's and its arguments, the acts in another app whose words ask for it at the desk, what must be
//! there first, and what Eris says once it ran. The decision model is told of the catalogue alone: a
//! row it picks is done here where the person is at the desk.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use crate::catalogue::said_by;

/// Begins the key of each of them.
pub const OURS: &str = "desk.";

/// What must be there for an act to do anything.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum OwnNeed {
    /// A window on the desktop in front.
    Windows,
    /// Another one beside the one it is about.
    Others,
    /// Another tab in the window in use.
    Tabs,
    /// Another desktop.
    Desktops,
    /// A window that was closed.
    Closed,
}

/// What Eris says of an act that does it so many times (ADR 1001): how many are in the list `of` in its
/// command's answer goes into her words as `{count}`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Counts {
    pub of: String,
    /// What she says where the list is empty, by language.
    pub none: BTreeMap<String, String>,
    /// What she says where the answer has some `left`, with how many as `{left}`.
    pub more: BTreeMap<String, String>,
}

/// What she says of so many.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Counted {
    pub said: String,
    /// It is more than that they are done: there was none, or some are left.
    pub noted: bool,
}

/// One act. `args` holds `$window` and `$tab` where the ids of the window it is about and of its tab go,
/// and `$number` where the number said does, each by itself or in a list; `$window?` is left out where
/// the one in use is meant and not known, and `$number?`, how many, where none is said.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Own {
    pub key: String,
    /// The acts in another app, a row of the catalogue mostly, that this is in a window of the desk's.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub like: Vec<String>,
    pub command: String,
    pub args: Map<String, Value>,
    /// The app whose window alone it is done in.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub app: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub needs: Option<OwnNeed>,
    /// Why it did nothing is a line for the person.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub tells: bool,
    /// It answers something where it did anything.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub answers: bool,
    /// What Eris says once it ran, by language; without it, what the first row it is like does.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub said: BTreeMap<String, String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub counts: Option<Counts>,
}

/// What a line and the desk give an act.
#[derive(Debug, Clone, Copy, Default)]
pub struct Meant<'a> {
    pub window: Option<&'a str>,
    pub tab: Option<&'a str>,
    pub number: Option<u32>,
}

impl Own {
    /// All of them.
    pub fn builtin() -> Vec<Self> {
        // A test reads the file, as it does the catalogue.
        serde_json::from_str(include_str!("../ours.json")).unwrap_or_default()
    }

    /// Whether `act`, by its own key or by one it is like, asks for it.
    pub fn is_for(&self, act: &str) -> bool {
        self.key == act || self.like.iter().any(|like| like == act)
    }

    /// Whether it is about one window, the one a line names or the one in use.
    pub fn in_a_window(&self) -> bool {
        let tabs = self.needs == Some(OwnNeed::Tabs);
        tabs || self.app.is_some() || self.args.values().any(has_window)
    }

    /// Its command's arguments for what is `meant`; `None` where that lacks something.
    pub fn fill(&self, meant: Meant<'_>) -> Option<Map<String, Value>> {
        let mut out = Map::new();
        for (name, value) in &self.args {
            let unsaid = (value == "$window?" && meant.window.is_none())
                || (value == "$number?" && meant.number.is_none());
            if unsaid {
                continue;
            }
            out.insert(name.clone(), filled(value, meant)?);
        }
        Some(out)
    }

    /// What Eris says of it in `lang`, if it has words of its own.
    pub fn said(&self, lang: &str) -> Option<&str> {
        said_by(&self.said, lang)
    }

    /// What Eris says in `lang` of an act that counts, by what its command `answer`s; `None` where the
    /// answer does not tell what came of it, and of an act that counts nothing.
    pub fn counted(&self, lang: &str, answer: &Value) -> Option<Counted> {
        let counts = self.counts.as_ref()?;
        let count = answer.get(&counts.of)?.as_array()?.len();
        let left = answer.get("left").and_then(Value::as_u64).unwrap_or(0);
        let words = match (count, left) {
            (0, 0) => &counts.none,
            (0, _) => return None,
            (_, 0) => &self.said,
            _ => &counts.more,
        };
        let said = said_by(words, lang)?.replace("{count}", &count.to_string());
        Some(Counted {
            said: said.replace("{left}", &left.to_string()),
            noted: count == 0 || left > 0,
        })
    }
}

fn has_window(value: &Value) -> bool {
    match value {
        Value::String(text) => text.starts_with("$window"),
        Value::Array(all) => all.iter().any(has_window),
        _ => false,
    }
}

/// `value` with what is `meant` in place of its name.
fn filled(value: &Value, meant: Meant<'_>) -> Option<Value> {
    Some(match value {
        Value::String(text) => match text.as_str() {
            "$window" | "$window?" => Value::from(meant.window?),
            "$tab" => Value::from(meant.tab?),
            "$number" => Value::from(meant.number?),
            // "0개 열어 줘" asks for nothing that can be done.
            "$number?" => Value::from(meant.number.filter(|number| *number > 0)?),
            _ => value.clone(),
        },
        Value::Array(all) => {
            let all = all.iter().map(|value| filled(value, meant));
            Value::Array(all.collect::<Option<_>>()?)
        }
        _ => value.clone(),
    })
}
