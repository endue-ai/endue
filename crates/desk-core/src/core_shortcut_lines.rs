//! The person's words for a shortcut take a short line's cheapest path (ADR 0640, amending ADR
//! 0472): before the grammar, a line that names one chosen shortcut by a phrase the person gave it
//! or by its name runs that shortcut's command as the person's own act, whatever its tier, as a
//! key they press does. Hands-free hands such a line to the turn path instead of its own grammar,
//! so a phrase means the person's shortcut in every way of asking. What the shortcut prints, when
//! it is short, is what Eris says; otherwise she says she ran it.

use desk_intent::Pick;
use serde_json::{Map, Value};

use crate::core_shortcuts::command_of;
use crate::handler::Core;
use crate::shortcut_phrases::named;

/// The longest output Eris says as her line, in characters.
const SAID_MAX: usize = 200;

impl Core {
    /// Step zero: the chosen shortcut the person's `line` names, as a pick said in `lang`.
    pub(crate) fn shortcut_pick(&self, line: &str, lang: &str) -> Option<Pick> {
        let chosen = self.chosen_shortcuts();
        let shortcut = named(line, &chosen)?;
        let command = command_of(&shortcut.id);
        self.command(&command)?;
        Some(Pick {
            key: format!("shortcuts.{}", shortcut.id),
            command,
            args: Map::new(),
            said: ran_line(lang, &shortcut.name),
        })
    }

    /// Whether the person's `line` names one of their chosen shortcuts.
    pub(crate) fn names_shortcut(&self, line: &str) -> bool {
        named(line, &self.chosen_shortcuts()).is_some()
    }
}

/// What Eris says once `pick` ran and answered `output`: a shortcut's short text output, else
/// nothing new.
pub(crate) fn said_after(pick: &Pick, output: &Value) -> Option<String> {
    if !pick.key.starts_with("shortcuts.") {
        return None;
    }
    let text = output.get("output")?.as_str()?.trim();
    let short = !text.is_empty() && text.chars().count() <= SAID_MAX;
    short.then(|| text.to_owned())
}

/// "Ran it" in the line's language: Korean when the line was, else English.
fn ran_line(lang: &str, name: &str) -> String {
    if lang == "ko" {
        format!("‘{name}’ 단축어를 실행했어요.")
    } else {
        format!("Ran the shortcut “{name}”.")
    }
}
