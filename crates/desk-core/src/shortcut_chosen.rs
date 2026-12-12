//! The person's choice of shortcuts, as the Shortcuts app keeps it in its setting `chosen`
//! (ADR 0640): `[{ id, name, tier, phrases }]`. What does not fit is left out, never guessed: an
//! entry without a shortcut identifier, a second entry for one shortcut or its command. A tier
//! other than `now` is `ask`, so a value from a newer app waits rather than runs.

use std::collections::BTreeSet;

use desk_sys::shortcuts::is_identifier;
use serde_json::Value;

use crate::core_shortcuts::command_of;

/// The most shortcuts a choice holds, the most phrases one has, and their lengths in characters.
const MAX_CHOSEN: usize = 200;
const MAX_PHRASES: usize = 16;
const MAX_PHRASE: usize = 80;
const MAX_NAME: usize = 200;

/// How an agent's call of a chosen shortcut waits.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Tier {
    /// It runs with no card.
    Now,
    /// It waits for the person's yes, as their approval level says.
    Ask,
}

impl Tier {
    pub(crate) fn name(self) -> &'static str {
        match self {
            Self::Now => "now",
            Self::Ask => "ask",
        }
    }
}

/// One chosen shortcut.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Chosen {
    pub(crate) id: String,
    pub(crate) name: String,
    pub(crate) tier: Tier,
    pub(crate) phrases: Vec<String>,
}

/// The choice in `value`, in its order.
pub(crate) fn chosen_from(value: &Value) -> Vec<Chosen> {
    let Some(entries) = value.as_array() else {
        return Vec::new();
    };
    let mut commands = BTreeSet::new();
    entries
        .iter()
        .filter_map(entry)
        .filter(|c| commands.insert(command_of(&c.id)))
        .take(MAX_CHOSEN)
        .collect()
}

fn entry(value: &Value) -> Option<Chosen> {
    let id = value.get("id")?.as_str()?;
    if !is_identifier(id) {
        return None;
    }
    let name = value
        .get("name")
        .and_then(Value::as_str)
        .unwrap_or(id)
        .trim();
    let name: String = name.chars().take(MAX_NAME).collect();
    let tier = match value.get("tier").and_then(Value::as_str) {
        Some("now") => Tier::Now,
        _ => Tier::Ask,
    };
    let phrases = value.get("phrases").and_then(Value::as_array);
    let phrases = phrases.into_iter().flatten().filter_map(Value::as_str);
    let phrases = phrases
        .map(str::trim)
        .filter(|p| !p.is_empty() && p.chars().count() <= MAX_PHRASE)
        .map(str::to_owned)
        .take(MAX_PHRASES)
        .collect();
    Some(Chosen {
        id: id.to_owned(),
        name: if name.is_empty() { id.to_owned() } else { name },
        tier,
        phrases,
    })
}
