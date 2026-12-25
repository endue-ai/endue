//! What one call to the model holds (ADR 0487, ADR 0893): the window the model states, or the smaller
//! one it proved to have when it refused a request, or `UNSTATED` when neither is known. What is sent
//! may fill `SEND_SHARE` of it; a conversation that would pass that is shortened before (`room`),
//! and what is then still too long goes with its oldest tool results as digests (`fit`): the command,
//! its arguments, whether it worked, its first lines and how to read it in full. The person's line and
//! the newest result always go whole. Memory's episodes (ADR 0096) stay the record; this is only
//! what the model reads.

use std::sync::Mutex;

use serde_json::{Value, json};

use crate::model::Model;
use crate::work;

/// The window Claude Code and Codex state: their models hold more, and this keeps them safe.
pub const PROGRAM_WINDOW: u64 = 200_000;
/// What a model that states no window is taken to hold until it refuses a request.
const UNSTATED: u64 = 128_000;
/// The smallest window a refusal is taken to mean.
const LEAST: u64 = 1_024;
/// Bytes per token, on the safe side for English and Korean alike.
const BYTES_PER_TOKEN: u64 = 3;
/// What is sent may fill four fifths of the window; the rest is the answer's.
pub const SEND_SHARE: (u64, u64) = (4, 5);
/// How a digest begins, so it is never digested again.
const DIGEST: &str = "(Shortened to keep this turn within the model's window.)";
/// The most bytes of a digest's first lines, and of its arguments.
const FIRST_BYTES: usize = 300;
const ARGUMENT_BYTES: usize = 200;
/// The tool that reads on in what was kept whole.
const READS_ON: &str = "desk_work_output";

/// The bytes a share of `window` holds.
pub fn bytes(window: u64, (part, whole): (u64, u64)) -> usize {
    let bytes = window.saturating_mul(BYTES_PER_TOKEN) / whole * part;
    usize::try_from(bytes).unwrap_or(usize::MAX)
}

/// About how many tokens `bytes` are.
pub fn tokens(bytes: usize) -> u64 {
    u64::try_from(bytes)
        .unwrap_or(u64::MAX)
        .div_ceil(BYTES_PER_TOKEN)
}

/// What a message weighs: its JSON, which is what goes out.
pub fn weight(message: &Value) -> usize {
    message.to_string().len()
}

pub fn total(messages: &[Value]) -> usize {
    messages.iter().map(weight).sum()
}

/// The windows that proved smaller than their model states, for the model that answers now.
#[derive(Default)]
pub struct Learned(Mutex<Option<(String, u64)>>);

impl Learned {
    /// What a call to `model` holds as far as it is known: none when it states nothing and has
    /// refused nothing yet.
    pub fn known(&self, model: &dyn Model) -> Option<u64> {
        // Asking a model for its name or its window may take a moment, which nobody else waits for.
        let learned = self.0.lock().unwrap_or_else(|p| p.into_inner()).clone();
        let learned = learned.filter(|(name, _)| *name == model.name());
        let learned = learned.map(|(_, window)| window);
        match (learned, model.window()) {
            (Some(learned), Some(stated)) => Some(learned.min(stated)),
            (learned, stated) => learned.or(stated),
        }
    }

    pub fn window(&self, model: &dyn Model) -> u64 {
        self.known(model).unwrap_or(UNSTATED)
    }

    /// `model` refused a request of about `sent` tokens as too long, naming `stated` as what it
    /// holds, if it named anything. What it refused may count more tokens than its bytes say, so
    /// the next request is shorter in any case.
    pub fn refused(&self, model: &dyn Model, sent: u64, stated: Option<u64>) {
        let holds = [Some(self.window(model)), stated, Some(sent / 4 * 3)];
        let holds = holds.into_iter().flatten().min().unwrap_or(LEAST);
        let learned = Some((model.name(), holds.max(LEAST)));
        *self.0.lock().unwrap_or_else(|p| p.into_inner()) = learned;
    }
}

/// `messages` within the send share of `window` beside `beside` bytes that go with them: the oldest
/// tool results but the newest replaced by digests, one at a time, until they fit or none is left.
pub fn fit(mut messages: Vec<Value>, beside: usize, window: u64) -> Vec<Value> {
    let budget = bytes(window, SEND_SHARE);
    let mut size = total(&messages) + beside;
    let newest = messages.iter().rposition(|m| m["role"] == "tool");
    for at in 0..messages.len() {
        if size <= budget {
            break;
        }
        if Some(at) == newest {
            continue;
        }
        let before = weight(&messages[at]);
        if let Some(short) = digest(&messages, at) {
            size = size - before + weight(&short);
            messages[at] = short;
        }
    }
    messages
}

/// The tool result at `at` as a digest, when that is shorter and it is none yet. Its call is the one
/// of the answer before it, in order.
pub fn digest(messages: &[Value], at: usize) -> Option<Value> {
    let result = messages.get(at).filter(|m| m["role"] == "tool")?;
    let content = result["content"].as_str().unwrap_or_default();
    if content.starts_with(DIGEST) {
        return None;
    }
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
    // What was kept whole says how to read it, and what acted is not done again to read it.
    let kept = said.lines().rev().find(|line| line.contains(READS_ON));
    let again = match kept {
        Some(line) => format!("\n{}", clip(line.trim(), FIRST_BYTES)),
        None if work::acts(name) => String::new(),
        None => "\nCall it again to read it in full.".to_owned(),
    };
    let text = format!("{DIGEST} {name}{arguments} {worked}. It began:\n{first}{again}");
    (text.len() < content.len())
        .then(|| json!({ "role": "tool", "tool_name": name, "content": text }))
}

/// `text` within `max` bytes, on a character, saying when it was cut.
pub fn clip(text: &str, max: usize) -> String {
    if text.len() <= max {
        return text.to_owned();
    }
    let mut end = max;
    while !text.is_char_boundary(end) {
        end -= 1;
    }
    format!("{} …", &text[..end])
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::{Answer, Piece};
    use desk_brain::BrainFailure;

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
        let error = format!(
            "The tool failed: no such file\n{}",
            "at line 3\n".repeat(90)
        );
        let messages = vec![
            json!({ "role": "user", "content": "read both" }),
            asked(&["a", "b"]),
            result("a", &error),
            result("b", &long),
        ];
        let short = digest(&messages, 3).unwrap();
        let text = short["content"].as_str().unwrap();
        assert!(text.starts_with(DIGEST));
        assert!(
            text.contains("b with {\"n\":1} worked. It began:\nfirst\nsecond\nthird\n"),
            "{text}"
        );
        assert!(text.ends_with("Call it again to read it in full."));
        let failed = digest(&messages, 2).unwrap();
        assert!(
            failed["content"]
                .as_str()
                .unwrap()
                .contains("a with {\"n\":0} failed. It began:\nno such file")
        );
        // Neither what is no result, nor one that is short already, nor a digest gets any shorter.
        assert_eq!(digest(&messages, 0), None);
        let brief = [asked(&["a"]), result("a", "done"), short];
        assert_eq!(digest(&brief, 1), None);
        assert_eq!(digest(&brief, 2), None);
    }

    #[test]
    fn a_digest_of_what_acted_never_says_to_do_it_again() {
        let long = "ok\n".repeat(1_000);
        let run = format!("{long}[lines 40 to 900 left out: desk_work_output with id w-3 from 40]");
        let messages = [
            asked(&["desk_work_run", "desk_work_patch", "desk_work_read"]),
            result("desk_work_run", &run),
            result("desk_work_patch", &long),
            result("desk_work_read", &long),
        ];
        let said = |at| {
            let short = digest(&messages, at).unwrap();
            short["content"].as_str().unwrap().to_owned()
        };
        assert!(said(1).ends_with("desk_work_output with id w-3 from 40]"));
        assert!(!said(1).contains("again") && !said(2).contains("again"));
        assert!(said(3).ends_with("Call it again to read it in full."));
    }

    #[test]
    fn what_goes_beside_the_conversation_takes_its_part_of_the_window() {
        let page = "z".repeat(2_000);
        let messages = vec![asked(&["a", "b"]), result("a", &page), result("b", &page)];
        // 8,192 tokens hold 19,660 bytes of what is sent.
        assert_eq!(fit(messages.clone(), 0, 8_192), messages);
        let short = fit(messages.clone(), 16_000, 8_192);
        assert!(short[1]["content"].as_str().unwrap().starts_with(DIGEST));
        assert_eq!(short[2], messages[2], "the newest result goes whole");
    }

    /// A model of that name which states that window.
    struct Stating(&'static str, Option<u64>);

    impl Model for Stating {
        fn chat(
            &self,
            _: &[Value],
            _: bool,
            _: &[Value],
            _: &mut dyn FnMut(Piece<'_>),
        ) -> Result<Answer, BrainFailure> {
            Err(BrainFailure::Protocol("asked".to_owned()))
        }
        fn reachable(&self) -> Result<(), BrainFailure> {
            Ok(())
        }
        fn address(&self) -> String {
            self.0.to_owned()
        }
        fn window(&self) -> Option<u64> {
            self.1
        }
    }

    #[test]
    fn a_window_is_what_the_model_proved_to_hold() {
        let learned = Learned::default();
        let (silent, stating) = (Stating("silent", None), Stating("stating", Some(64_000)));
        assert_eq!(learned.known(&silent), None);
        assert_eq!(learned.window(&silent), 128_000);
        assert_eq!(learned.window(&stating), 64_000);

        // It names what it holds; it names nothing; it names more than it takes.
        learned.refused(&silent, 100_000, Some(32_768));
        assert_eq!(learned.known(&silent), Some(32_768));
        learned.refused(&silent, 30_000, None);
        assert_eq!(learned.window(&silent), 22_500);
        learned.refused(&silent, 20_000, Some(1_000_000));
        assert_eq!(learned.window(&silent), 15_000);
        // Another model is not held to it, and nothing gets smaller than the least.
        assert_eq!(learned.window(&stating), 64_000);
        learned.refused(&stating, 12, Some(0));
        assert_eq!(learned.window(&stating), LEAST);
    }
}
