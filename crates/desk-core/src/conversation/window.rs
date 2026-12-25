//! A turn within its brain's window (ADR 0487). A session may state how many tokens one call to its
//! model holds (`capabilities.window`); each command answer then goes back within a share of it,
//! and one past that share is cut at a line end, saying how many bytes were left out and how to
//! read them, naming the argument that fetches the next part where the command pages. One of a
//! command that does not is kept whole where it can be, and read on in without it (ADR 0893). A brain
//! that states no window keeps the usual `RESULT_BYTES`.

use desk_brain::{Brain, ToolDefinition};
use serde_json::Value;

/// The most bytes of one command answer a turn sends, whatever the window.
pub(crate) const RESULT_BYTES: usize = 16_000;
/// The most of one answer of a command on the folder she works in (ADR 0892): what one of them
/// answers at most, with the line that says how to go on.
const WORK_BYTES: usize = 48_000;
/// The fewest bytes of one answer a turn sends, however small the window.
const LEAST_BYTES: usize = 2_000;
/// Bytes per token, on the safe side for English and Korean alike.
const BYTES_PER_TOKEN: u64 = 3;
/// One answer holds an eighth of the half of the window a turn's results may use.
const SHARE: u64 = 16;
/// One on the folder holds a quarter of that half: the work is what the turn is for.
const WORK_SHARE: u64 = 8;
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

    /// The most bytes of one answer (`work`: of a command on her folder), asked of the brain the
    /// first time it matters.
    pub(super) fn cap(&mut self, brain: &dyn Brain, session: &str, work: bool) -> usize {
        let window = *self.stated.get_or_insert_with(|| {
            let shown = brain.get_session(session).ok();
            shown.and_then(|s| s.capabilities?.window)
        });
        if work {
            within(window, WORK_SHARE, WORK_BYTES)
        } else {
            cap(window)
        }
    }
}

/// The most bytes of one answer for a brain stating `window` tokens.
pub(crate) fn cap(window: Option<u64>) -> usize {
    within(window, SHARE, RESULT_BYTES)
}

/// One part in `share` of `window` tokens, in bytes, `most` at most; `most` when none is stated.
fn within(window: Option<u64>, share: u64, most: usize) -> usize {
    window.map_or(most, |tokens| {
        let bytes = usize::try_from(tokens.saturating_mul(BYTES_PER_TOKEN) / share);
        bytes.unwrap_or(most).clamp(LEAST_BYTES, most)
    })
}

/// `output` as the brain gets it: as it was within `cap`, else its text (JSON laid out on lines)
/// cut at the last line end within `cap`, then a line on what was left out. A command that does not
/// page by itself has its text kept, which `keep` answers cut likewise, if it can.
pub(crate) fn fit(
    output: Value,
    cap: usize,
    tool: Option<&ToolDefinition>,
    keep: impl FnOnce(&str) -> Option<String>,
) -> Value {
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
    let paging = tool.and_then(paging);
    if paging.is_none()
        && let Some(cut) = keep(&text)
    {
        return Value::String(cut);
    }
    let end = text.floor_char_boundary(cap);
    let end = match text[..end].rfind('\n') {
        Some(line) if line + 1 > end / 2 => line + 1,
        _ => end,
    };
    let shown = &text[..end];
    let left = text.len() - end;
    let gap = if shown.ends_with('\n') { "" } else { "\n" };
    Value::String(format!("{shown}{gap}{}", rest(left, paging)))
}

/// How `tool` reads on from a place, when it does.
fn paging(tool: &ToolDefinition) -> Option<String> {
    let properties = tool.schema.get("properties")?.as_object()?;
    let arg = PAGING.into_iter().find(|name| {
        properties.get(*name).and_then(|p| p.get("type")) == Some(&Value::from("integer"))
    })?;
    Some(format!(
        "{} reads on with `{arg}`: call it again with `{arg}` past what is shown here.",
        tool.name
    ))
}

/// The line after a cut answer.
fn rest(left: usize, paging: Option<String>) -> String {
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
        let work = |window| within(window, WORK_SHARE, WORK_BYTES);
        assert_eq!(work(None), WORK_BYTES);
        assert_eq!(work(Some(4_096)), LEAST_BYTES);
        assert_eq!(work(Some(32_768)), 12_288);
        assert_eq!(work(Some(200_000)), WORK_BYTES);
    }

    #[test]
    fn a_command_that_pages_is_named_with_its_argument() {
        let pages = tool(json!({ "type": "object", "properties": {
            "path": { "type": "string" }, "from": { "type": "integer" } } }));
        let text: String = (0..100)
            .map(|n| format!("{n:04} {}\n", "y".repeat(45)))
            .collect();
        let kept = |_: &str| panic!("it pages by itself");
        let cut = fit(Value::String(text), 2_000, Some(&pages), kept);
        let said = cut.as_str().unwrap();
        assert!(
            said.contains("endue_web_read reads on with `from`"),
            "{said}"
        );
        assert!(said.contains("3111 more bytes"), "{said}");

        let dated = tool(json!({ "type": "object", "properties": {
            "from": { "type": "string" } } }));
        let long = || Value::String("z".repeat(3_000));
        let cut = fit(long(), 2_000, Some(&dated), |_| None);
        assert!(cut.as_str().unwrap().contains("asking for less"));
        let keep = |text: &str| Some(format!("{} kept", text.len()));
        let cut = fit(long(), 2_000, Some(&dated), keep);
        assert_eq!(cut, "3000 kept");
        // What fits is not kept.
        let kept = |_: &str| panic!("it fits");
        assert_eq!(fit(long(), 3_000, None, kept), long());
    }

    #[test]
    fn a_long_json_answer_is_laid_out_and_cut_on_a_line() {
        let rows: Vec<Value> = (0..200)
            .map(|n| json!({ "subject": format!("mail {n}") }))
            .collect();
        let cut = fit(json!({ "messages": rows }), 2_000, None, |_| None);
        let said = cut.as_str().unwrap();
        let (shown, _) = said.rsplit_once('\n').unwrap();
        assert!(shown.starts_with("{\n  \"messages\": ["), "{shown}");
        assert!(shown.len() <= 2_000);
        assert!(!said.contains("mail 199"));
    }

    #[test]
    fn a_cut_never_splits_a_character() {
        let cut = fit(Value::String("가".repeat(1_000)), 2_000, None, |_| None);
        let said = cut.as_str().unwrap();
        assert!(said.starts_with(&"가".repeat(666)));
        assert!(said.contains("1002 more bytes"), "{said}");
    }
}
