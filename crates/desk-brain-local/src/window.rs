//! A conversation within its model's window (ADR 0487). What is sent may fill `SEND_SHARE` of the
//! window; past that the oldest tool results go as digests (the command, its arguments, whether
//! it worked, its first lines, and that calling it again reads it), never the person's line nor
//! the newest result. Once a turn is over and the kept conversation passes `FOLD_SHARE`, the
//! model writes a summary of the turns before the last, which then stands in for them. Memory's
//! episodes (ADR 0096) stay the record; this is only what the model reads.

use serde_json::{Value, json};

use crate::LocalBrain;
use crate::model::Piece;

/// The window Claude Code and Codex state: their models hold more, and this keeps them safe.
pub const PROGRAM_WINDOW: u64 = 200_000;
/// Bytes per token, on the safe side for English and Korean alike.
const BYTES_PER_TOKEN: u64 = 3;
/// What is sent may fill three quarters of the window; the rest is the answer's.
const SEND_SHARE: (u64, u64) = (3, 4);
/// A kept conversation past half of the window is folded after its turn.
const FOLD_SHARE: (u64, u64) = (1, 2);
/// How a digest begins, so it is never digested again.
const DIGEST: &str = "(Shortened to keep this turn within the model's window.)";
/// How the summary of earlier turns begins.
const SUMMARY: &str = "(Earlier in this conversation, in a summary you wrote:)";
/// The most bytes of a digest's first lines, and of its arguments.
const FIRST_BYTES: usize = 300;
const ARGUMENT_BYTES: usize = 200;

/// The bytes a share of `window` holds.
fn bytes(window: u64, (part, whole): (u64, u64)) -> usize {
    let bytes = window.saturating_mul(BYTES_PER_TOKEN) / whole * part;
    usize::try_from(bytes).unwrap_or(usize::MAX)
}

/// What a message weighs: its JSON, which is what goes out.
fn weight(message: &Value) -> usize {
    message.to_string().len()
}

/// `messages` within the send share of `window`: the oldest tool results but the newest replaced
/// by digests, one at a time, until they fit or none is left. Without a window, as they are.
pub fn fit(messages: &[Value], window: Option<u64>) -> Vec<Value> {
    let mut messages = messages.to_vec();
    let Some(window) = window else {
        return messages;
    };
    let budget = bytes(window, SEND_SHARE);
    let mut size: usize = messages.iter().map(weight).sum();
    let newest = messages.iter().rposition(|m| m["role"] == "tool");
    for at in 0..messages.len() {
        if size <= budget {
            break;
        }
        let digested = messages[at]["content"]
            .as_str()
            .is_some_and(|c| c.starts_with(DIGEST));
        if messages[at]["role"] != "tool" || Some(at) == newest || digested {
            continue;
        }
        let before = weight(&messages[at]);
        let short = digest(&messages, at);
        size = size - before + weight(&short);
        messages[at] = short;
    }
    messages
}

/// The tool result at `at` as a digest. Its call is the one of the answer before it, in order.
fn digest(messages: &[Value], at: usize) -> Value {
    let result = &messages[at];
    let name = result["tool_name"].as_str().unwrap_or("the tool");
    let asked = messages[..at]
        .iter()
        .rposition(|m| m["role"] == "assistant");
    let arguments = asked.and_then(|asked| {
        let nth = at - asked - 1;
        let call = messages[asked]["tool_calls"].get(nth)?;
        Some(call["function"]["arguments"].to_string())
    });
    let arguments = arguments.map_or_else(String::new, |a| {
        format!(" with {}", clip(&a, ARGUMENT_BYTES))
    });
    let content = result["content"].as_str().unwrap_or_default();
    let (worked, said) = match content.strip_prefix("The tool failed: ") {
        Some(error) => ("failed", error),
        None => ("worked", content),
    };
    let first: Vec<&str> = said
        .lines()
        .filter(|l| !l.trim().is_empty())
        .take(3)
        .collect();
    let first = clip(&first.join("\n"), FIRST_BYTES);
    let text = format!(
        "{DIGEST} {name}{arguments} {worked}. It began:\n{first}\nCall it again to read it in full."
    );
    json!({ "role": "tool", "tool_name": name, "content": text })
}

/// `text` within `max` bytes, on a character, saying when it was cut.
fn clip(text: &str, max: usize) -> String {
    if text.len() <= max {
        return text.to_owned();
    }
    let mut end = max;
    while !text.is_char_boundary(end) {
        end -= 1;
    }
    format!("{} …", &text[..end])
}

/// Where a kept conversation past the fold share of `window` is folded: before its last turn,
/// which begins with the person's line. `None` while it fits, or when nothing comes before it.
fn fold_point(messages: &[Value], window: u64) -> Option<usize> {
    let size: usize = messages.iter().map(weight).sum();
    if size <= bytes(window, FOLD_SHARE) {
        return None;
    }
    let last = messages.iter().rposition(|m| m["role"] == "user")?;
    let folded_only = last == 2 && summary(&messages[0]);
    (last > 0 && !folded_only).then_some(last)
}

fn summary(message: &Value) -> bool {
    message["content"]
        .as_str()
        .is_some_and(|c| c.starts_with(SUMMARY))
}

/// What the model is asked to write the summary from: the turns being folded, fitted, and the ask.
fn summary_request(older: &[Value], window: u64) -> Vec<Value> {
    let mut messages = fit(older, Some(window));
    messages.push(json!({ "role": "user", "content":
        "Before we go on: write a short summary of this conversation so far, for yourself. Keep \
         what was asked, what was done and found, names, paths and numbers that matter, and what \
         is still open. Plain sentences, at most 200 words, in the language we spoke." }));
    messages
}

/// The two messages that stand in for the folded turns.
fn folded(summary: &str) -> [Value; 2] {
    [
        json!({ "role": "user", "content": format!("{SUMMARY}\n{}", summary.trim()) }),
        json!({ "role": "assistant", "content": "Noted." }),
    ]
}

impl LocalBrain {
    /// Fold a session's kept conversation once it passes the fold share: the model writes the
    /// summary, without tools, and it replaces the turns before the last, unless they changed
    /// meanwhile. A model that cannot write it leaves the conversation as it was.
    pub(crate) fn fold(&self, session_id: &str) {
        let Some(window) = self.backend.window() else {
            return;
        };
        let older = self.read(|state, _| {
            let messages = &state.session(session_id)?.messages;
            Ok(fold_point(messages, window).map(|at| messages[..at].to_vec()))
        });
        let Ok(Some(older)) = older else {
            return;
        };
        let request = summary_request(&older, window);
        let Ok(answer) = self
            .backend
            .chat(&[], false, &request, &mut |_: Piece<'_>| {})
        else {
            return;
        };
        if answer.text.trim().is_empty() || !answer.calls.is_empty() {
            return;
        }
        let _ = self.change(|state, _| {
            let stored = state.session_mut(session_id)?;
            if stored.messages.starts_with(&older) {
                stored.messages.splice(..older.len(), folded(&answer.text));
            }
            Ok(())
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn result(name: &str, content: &str) -> Value {
        json!({ "role": "tool", "tool_name": name, "content": content })
    }

    fn asked(names: &[&str]) -> Value {
        let calls: Vec<Value> = names
            .iter()
            .enumerate()
            .map(|(n, name)| json!({ "function": { "name": name, "arguments": { "n": n } } }))
            .collect();
        json!({ "role": "assistant", "content": "", "tool_calls": calls })
    }

    #[test]
    fn a_digest_names_the_call_its_arguments_and_its_first_lines() {
        let long = format!("first\nsecond\nthird\nfourth\n{}", "z".repeat(5_000));
        let messages = vec![
            json!({ "role": "user", "content": "read both" }),
            asked(&["a", "b"]),
            result("a", "The tool failed: no such file\nat line 3"),
            result("b", &long),
        ];
        let short = digest(&messages, 3);
        let text = short["content"].as_str().unwrap();
        assert!(text.starts_with(DIGEST));
        assert!(
            text.contains("b with {\"n\":1} worked. It began:\nfirst\nsecond\nthird\n"),
            "{text}"
        );
        assert!(text.ends_with("Call it again to read it in full."));
        let failed = digest(&messages, 2);
        assert!(
            failed["content"]
                .as_str()
                .unwrap()
                .contains("a with {\"n\":0} failed. It began:\nno such file")
        );
    }

    #[test]
    fn without_a_window_nothing_is_shortened() {
        let messages = vec![result("a", &"z".repeat(100_000))];
        assert_eq!(fit(&messages, None), messages);
    }

    #[test]
    fn a_conversation_that_fits_is_not_folded() {
        let messages = vec![json!({ "role": "user", "content": "hi" })];
        assert_eq!(fold_point(&messages, 8_192), None);
        let mut long = vec![json!({ "role": "user", "content": "z".repeat(20_000) })];
        assert_eq!(
            fold_point(&long, 8_192),
            None,
            "nothing before the last turn"
        );
        long.push(json!({ "role": "assistant", "content": "ok" }));
        long.push(json!({ "role": "user", "content": "and now?" }));
        assert_eq!(fold_point(&long, 8_192), Some(2));
    }
}
