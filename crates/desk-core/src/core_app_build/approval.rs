//! The approval of handing an app to a coding agent (ADR 0952): `desk.eris.app.build` waits for the
//! person every time, whatever the level, an always grant or a conversation answer, since it spends
//! their usage on a prompt Eris wrote; a changed prompt is a new question. The card's text is its
//! arguments with the whole prompt, last, so a prompt too long to carry loses only its end: the
//! talk line says the agent, the name and the summary, with the prompt a click away.

use desk_bridge::{ApprovalPreview, ApprovalPreviewKind};
use serde_json::{Map, Value};

use crate::approval_preview::args_preview;

/// Eris's tool that hands an app to a coding agent.
pub(crate) const COMMAND: &str = "desk.eris.app.build";
/// The most of the arguments a card carries, as for any text in words.
const MAX: usize = 64 << 10;
/// The arguments the card carries, in this order.
const SHOWN: [&str; 5] = ["agent", "app", "name", "summary", "prompt"];

pub(crate) fn every_time(id: &str) -> bool {
    id == COMMAND
}

/// The card's text for an invocation of `id` with `args`: for this command its arguments with the
/// whole prompt last, for any other its arguments as every command's are shown.
pub(crate) fn preview(id: &str, args: Option<&Map<String, Value>>) -> ApprovalPreview {
    if id != COMMAND {
        return args_preview(args);
    }
    let mut parts = Vec::new();
    for key in SHOWN {
        if let Some(value) = args.and_then(|a| a.get(key)).filter(|v| v.is_string()) {
            parts.push(format!("{}:{value}", Value::from(key)));
        }
    }
    let mut text = format!("{{{}}}", parts.join(","));
    let cut = text.len() > MAX;
    if cut {
        let mut end = MAX;
        while !text.is_char_boundary(end) {
            end -= 1;
        }
        text.truncate(end);
    }
    ApprovalPreview {
        kind: ApprovalPreviewKind::Args,
        text,
        truncated: cut.then_some(true),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn args(value: Value) -> Option<Map<String, Value>> {
        value.as_object().cloned()
    }

    #[test]
    fn the_card_carries_the_agent_name_and_summary_before_the_whole_prompt() {
        let given = args(
            json!({ "prompt": "Build a weather app.\nShow the week ahead.",
            "summary": "A weather app for Seoul.", "name": "Weather", "agent": "claude",
            "other": "never shown" }),
        );
        let shown = preview(COMMAND, given.as_ref());
        assert_eq!(shown.kind, ApprovalPreviewKind::Args);
        assert_eq!(
            shown.text,
            r#"{"agent":"claude","name":"Weather","summary":"A weather app for Seoul.","prompt":"Build a weather app.\nShow the week ahead."}"#
        );
        assert_eq!(shown.truncated, None);
        let parsed: Value = serde_json::from_str(&shown.text).unwrap();
        assert_eq!(
            parsed["prompt"],
            "Build a weather app.\nShow the week ahead."
        );
        // Any other command's arguments are shown as before.
        let other = preview("desk.eris.app.make", given.as_ref());
        assert!(other.text.contains("never shown"));
    }

    #[test]
    fn a_long_prompt_is_cut_at_its_end_on_a_character_with_the_cut_said() {
        let prompt = "날씨".repeat(20_000);
        let given = args(json!({ "name": "Weather", "summary": "s", "prompt": prompt }));
        let shown = preview(COMMAND, given.as_ref());
        assert!(shown.text.len() <= MAX);
        assert!(
            shown
                .text
                .starts_with(r#"{"name":"Weather","summary":"s","prompt":"날씨"#)
        );
        assert_eq!(shown.truncated, Some(true));
    }
}
