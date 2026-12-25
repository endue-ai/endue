//! How an errand's checks and answers match what happened: words case and width folded, args that
//! contain what the errand expects, and what ran by any of the ways it may be done. Part of
//! `errand.rs`, which re-exports them.

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

/// What ran: a command by its id, one whose args hold `with`, or any one of several, for what there is
/// more than one way to do.
#[derive(Debug, Clone, PartialEq, Deserialize, Serialize)]
#[serde(untagged)]
pub enum Ran {
    Id(String),
    With {
        command: String,
        #[serde(default)]
        with: Held,
    },
    Any(Vec<Ran>),
}

/// What the args of a call hold: all of this, or of any one of several, for what can be asked in more
/// than one way.
#[derive(Debug, Clone, PartialEq, Deserialize, Serialize)]
#[serde(untagged)]
pub enum Held {
    All(Map<String, Value>),
    Any(Vec<Map<String, Value>>),
}

impl Default for Held {
    fn default() -> Self {
        Self::All(Map::new())
    }
}

impl Held {
    pub fn by(&self, args: &Value) -> bool {
        let holds = |want: &Map<_, _>| contains(args, &Value::Object(want.clone()));
        match self {
            Self::All(want) => holds(want),
            Self::Any(ways) => ways.iter().any(holds),
        }
    }
}

impl Ran {
    /// The commands it may be, any of which will do.
    pub fn commands(&self) -> Vec<&str> {
        match self {
            Self::Id(id) | Self::With { command: id, .. } => vec![id],
            Self::Any(ways) => ways.iter().flat_map(Self::commands).collect(),
        }
    }

    /// Whether a call of `command` with `args` is it.
    pub fn is(&self, command: &str, args: &Value) -> bool {
        match self {
            Self::Id(id) => id == command,
            Self::With { command: id, with } => id == command && with.by(args),
            Self::Any(ways) => ways.iter().any(|way| way.is(command, args)),
        }
    }
}

/// Case and width folded: lower case, and full-width forms as their ASCII letters.
pub fn fold(text: &str) -> String {
    text.chars()
        .map(|c| match c {
            '\u{3000}' => ' ',
            '\u{FF01}'..='\u{FF5E}' => char::from_u32(c as u32 - 0xFEE0).unwrap_or(c),
            _ => c,
        })
        .flat_map(char::to_lowercase)
        .collect()
}

/// Whether `actual` holds `expected`: an object every expected field (recursively), an array an
/// item for every expected item, a string the expected words (folded), anything else the same.
pub fn contains(actual: &Value, expected: &Value) -> bool {
    match (actual, expected) {
        (Value::Object(have), Value::Object(want)) => want
            .iter()
            .all(|(key, want)| have.get(key).is_some_and(|have| contains(have, want))),
        (Value::Object(_), _) => false,
        (_, Value::Object(want)) => want.is_empty(),
        (Value::Array(have), Value::Array(want)) => want
            .iter()
            .all(|want| have.iter().any(|have| contains(have, want))),
        (Value::String(have), Value::String(want)) => fold(have).contains(&fold(want)),
        (have, want) => have == want,
    }
}
