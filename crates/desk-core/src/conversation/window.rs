//! A turn within its brain's window (ADR 0487). A session may state how many tokens one call to its
//! model holds (`capabilities.window`); each command answer then goes back within a share of it,
//! and one past that share is cut at a line end, saying how many bytes were left out and how to
//! read them, naming the argument that fetches the next part where the command pages. A brain that
//! states no window keeps the usual `RESULT_BYTES`.

use desk_brain::{Brain, ToolDefinition};
use serde_json::Value;

/// The most bytes of one command answer a turn sends, whatever the window.
pub(crate) const RESULT_BYTES: usize = 16_000;
/// The fewest bytes of one answer a turn sends, however small the window.
const LEAST_BYTES: usize = 2_000;
/// Bytes per token, on the safe side for English and Korean alike.
const BYTES_PER_TOKEN: u64 = 3;
/// One answer holds an eighth of the half of the window a turn's results may use.
const SHARE: u64 = 16;
/// The integer arguments by which a command reads on from a place.
const PAGING: [&str; 4] = ["from", "offset", "skip", "start"];

/// The cap of one turn's answers, from the window its session states: known when the session was
/// just created, else asked once.
pub(super) struct Window {
    stated: Option<Option<u64>>,
}

impl Window {
    pub(super) fn new(stated: Option<Option<u64>>) -> Self {
        Self { stated }
    }

    /// The most bytes of one answer, asked of the brain the first time it matters.
    pub(super) fn cap(&mut self, brain: &dyn Brain, session: &str) -> usize {
        let window = *self.stated.get_or_insert_with(|| {
            let shown = brain.get_session(session).ok();
            shown.and_then(|s| s.capabilities?.window)
        });
        cap(window)
    }
}

/// The most bytes of one answer for a brain stating `window` tokens.
pub(crate) fn cap(window: Option<u64>) -> usize {
    window.map_or(RESULT_BYTES, |tokens| {
        let bytes = usize::try_from(tokens.saturating_mul(BYTES_PER_TOKEN) / SHARE);
        bytes
            .unwrap_or(RESULT_BYTES)
            .clamp(LEAST_BYTES, RESULT_BYTES)
    })
}

/// `output` as the brain gets it: as it was within `cap`, else its text (JSON laid out on lines)
/// cut at the last line end within `cap`, then a line on what was left out.
pub(crate) fn fit(output: Value, cap: usize, tool: Option<&ToolDefinition>) -> Value {
    let text = match &output {
        Value::String(text) if text.len() <= cap => return output,
        Value::String(text) => text.clone(),
        other => {
            let laid = serde_json::to_string_pretty(other).unwrap_or_default();
            if other.to_string().len() <= cap {
                return output;
            }
            laid
        }
    };
    let mut end = cap.min(text.len());
    while !text.is_char_boundary(end) {
        end -= 1;
    }
    let end = match text[..end].rfind('\n') {
        Some(line) if line + 1 > end / 2 => line + 1,
        _ => end,
    };
    let shown = &text[..end];
    let left = text.len() - end;
    let gap = if shown.ends_with('\n') { "" } else { "\n" };
    Value::String(format!("{shown}{gap}{}", rest(left, tool)))
}

/// The line after a cut answer.
fn rest(left: usize, tool: Option<&ToolDefinition>) -> String {
    let paging = tool.and_then(|tool| {
        let properties = tool.schema.get("properties")?.as_object()?;
        let arg = PAGING.into_iter().find(|name| {
            properties.get(*name).and_then(|p| p.get("type")) == Some(&Value::from("integer"))
        })?;
        Some(format!(
            "{} reads on with `{arg}`: call it again with `{arg}` past what is shown here.",
            tool.name
        ))
    });
    let how = paging.unwrap_or_else(|| {
        "Call it again asking for less at a time, or for the part after this one.".to_owned()
    });
    format!("[{left} more bytes not shown, to keep the turn within the model's window. {how}]")
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn tool(schema: Value) -> ToolDefinition {
        ToolDefinition {
            name: "endue_web_read".to_owned(),
            description: String::new(),
            schema: schema.as_object().cloned().unwrap(),
        }
    }

    #[test]
    fn the_cap_follows_the_window_within_its_bounds() {
        assert_eq!(cap(None), RESULT_BYTES);
        assert_eq!(cap(Some(4_096)), LEAST_BYTES);
        assert_eq!(cap(Some(32_768)), 6_144);
        assert_eq!(cap(Some(200_000)), RESULT_BYTES);
    }

    #[test]
    fn a_command_that_pages_is_named_with_its_argument() {
        let pages = tool(json!({ "type": "object", "properties": {
            "path": { "type": "string" }, "from": { "type": "integer" } } }));
        let text: String = (0..100)
            .map(|n| format!("{n:04} {}\n", "y".repeat(45)))
            .collect();
        let cut = fit(Value::String(text), 2_000, Some(&pages));
        let said = cut.as_str().unwrap();
        assert!(
            said.contains("endue_web_read reads on with `from`"),
            "{said}"
        );
        assert!(said.contains("3111 more bytes"), "{said}");

        let dated = tool(json!({ "type": "object", "properties": {
            "from": { "type": "string" } } }));
        let cut = fit(Value::String("z".repeat(3_000)), 2_000, Some(&dated));
        assert!(cut.as_str().unwrap().contains("asking for less"));
    }

    #[test]
    fn a_long_json_answer_is_laid_out_and_cut_on_a_line() {
        let rows: Vec<Value> = (0..200)
            .map(|n| json!({ "subject": format!("mail {n}") }))
            .collect();
        let cut = fit(json!({ "messages": rows }), 2_000, None);
        let said = cut.as_str().unwrap();
        let (shown, _) = said.rsplit_once('\n').unwrap();
        assert!(shown.starts_with("{\n  \"messages\": ["), "{shown}");
        assert!(shown.len() <= 2_000);
        assert!(!said.contains("mail 199"));
    }

    #[test]
    fn a_cut_never_splits_a_character() {
        let cut = fit(Value::String("가".repeat(1_000)), 2_000, None);
        let said = cut.as_str().unwrap();
        assert!(said.starts_with(&"가".repeat(666)));
        assert!(said.contains("1002 more bytes"), "{said}");
    }
}
