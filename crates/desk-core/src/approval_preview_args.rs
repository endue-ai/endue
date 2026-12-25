//! A command's args on its approval card (ADR 0078), as JSON of at most 4 KiB.

use desk_bridge::{ApprovalPreview, ApprovalPreviewKind};
use serde_json::{Map, Value};

use super::{MAX_SHORT, preview};

/// The fewest characters args too long leave of each text before they are cut as a whole.
const LEAST: usize = 16;

/// A command's args as JSON (`{}` without any). Args too long keep every name: their long texts end
/// in "…", so a long message still says to whom it goes.
pub(crate) fn args_preview(args: Option<&Map<String, Value>>) -> ApprovalPreview {
    let args = Value::Object(args.cloned().unwrap_or_default());
    let mut text = args.to_string();
    let cut = text.len() > MAX_SHORT;
    let mut most = MAX_SHORT / 2;
    while text.len() > MAX_SHORT && most >= LEAST {
        text = shortened(&args, most).to_string();
        most /= 2;
    }
    preview(ApprovalPreviewKind::Args, text, cut, MAX_SHORT)
}

/// `value` with each text of more than `most` characters cut to them.
fn shortened(value: &Value, most: usize) -> Value {
    match value {
        Value::String(text) if text.chars().count() > most => {
            Value::String(text.chars().take(most).chain(['…']).collect())
        }
        Value::Array(items) => items.iter().map(|v| shortened(v, most)).collect(),
        Value::Object(map) => map
            .iter()
            .map(|(name, v)| (name.clone(), shortened(v, most)))
            .collect::<Map<_, _>>()
            .into(),
        other => other.clone(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn shown(args: Value) -> (Value, bool) {
        let shown = args_preview(args.as_object());
        assert!(shown.text.len() <= MAX_SHORT);
        (
            serde_json::from_str(&shown.text).expect("whole JSON"),
            shown.truncated == Some(true),
        )
    }

    #[test]
    fn args_that_fit_are_shown_as_they_are() {
        let args = json!({ "to": ["min@example.com"], "body": "짧은 글" });
        assert_eq!(shown(args.clone()), (args, false));
        assert_eq!(args_preview(None).text, "{}");
    }

    #[test]
    fn a_long_message_still_says_to_whom_it_goes_and_what_goes_with_it() {
        let body = "검토 부탁드립니다. ".repeat(900);
        let (said, cut) = shown(json!({
            "body": body, "to": ["min@example.com"], "subject": "견적서",
            "attachments": ["/tmp/견적서_1223.pdf"],
        }));
        assert!(cut);
        assert_eq!(said["to"], json!(["min@example.com"]));
        assert_eq!(said["subject"], "견적서");
        assert_eq!(said["attachments"], json!(["/tmp/견적서_1223.pdf"]));
        let start = said["body"].as_str().unwrap();
        assert!(
            start.ends_with('…') && start.chars().count() > 300,
            "{start}"
        );
    }

    #[test]
    fn args_of_many_long_texts_stay_within_the_limit() {
        let rows: Vec<String> = (0..2000).map(|n| format!("row {n}")).collect();
        let shown = args_preview(json!({ "rows": rows }).as_object());
        assert!(shown.text.len() <= MAX_SHORT);
        assert_eq!(shown.truncated, Some(true));
    }
}
