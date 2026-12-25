//! The desk's own words before a line of the person's (Desk ADR 0109): the windows as they were while
//! it was said, the app in front, the requests still going. They hold for that line alone. The
//! conversation keeps them while the line is at work, and once another line comes only what the
//! person said stays (Desk ADR 0975): a model otherwise reads, with every line, each picture of the desk
//! that is no longer so. When a line was said is kept beside it, and goes before it once it is an earlier
//! one (Desk ADR 1011): what it and its answer tell of was so then, and may not be so now.

use desk_brain::{ContentPart, PERSON_SAYS, TurnContext};
use serde_json::Value;

use crate::time;

/// How many bytes of a message's words, from its beginning, are the desk's.
pub const DESK: &str = "desk";
/// When a line was said, by the person's clock.
pub const AT: &str = "at";

/// `message`, made of `parts`, with the desk's words marked when its first part is theirs. The
/// person's own words are never taken for them, whatever they hold: they are a part of their own.
pub fn marked(mut message: Value, parts: &[ContentPart]) -> Value {
    if let [ContentPart::Text(first), _, ..] = parts
        && first.text.ends_with(PERSON_SAYS)
    {
        message[DESK] = first.text.len().into();
    }
    message
}

/// `message`, said now: at the time `context` gives, when it gives one.
pub fn said_now(mut message: Value, context: Option<&TurnContext>) -> Value {
    if let Some(working) = context.and_then(|context| context.working.as_ref()) {
        message[AT] = working.now.clone().into();
    }
    message
}

/// The desk's words of `message` and the person's.
fn parts(message: &Value) -> (&str, &str) {
    let words = message["content"].as_str().unwrap_or_default();
    let desk = message.get(DESK).and_then(Value::as_u64);
    let desk = desk.and_then(|bytes| usize::try_from(bytes).ok());
    let parts = desk.and_then(|bytes| words.split_at_checked(bytes));
    parts.unwrap_or(("", words))
}

/// `message` as the person said it.
pub fn own(message: &Value) -> Value {
    if message.get(DESK).is_none() {
        return message.clone();
    }
    let said = parts(message).1.to_owned();
    let mut message = message.clone();
    if let Some(fields) = message.as_object_mut() {
        fields.remove(DESK);
        fields.insert("content".to_owned(), said.into());
    }
    message
}

/// `message` with when it was said before it, among the desk's words, where that is known.
pub fn dated(message: &Value) -> Value {
    let Some(when) = message.get(AT).and_then(|at| time::when(at.as_str()?)) else {
        return message.clone();
    };
    let (desk, said) = parts(message);
    let desk = format!("({when}) {desk}");
    let mut message = message.clone();
    message[DESK] = desk.len().into();
    message["content"] = format!("{desk}{said}").into();
    message
}

/// Whether the line at `at` in `messages` is the one before it, which the desk asks again to have it
/// checked (Desk ADR 0671): it was said then, and is no turn of its own. The same words said later are.
pub fn again(messages: &[Value], at: usize) -> bool {
    let line = &messages[at];
    let before = messages[..at].iter().rfind(|m| m["role"] == "user");
    before.is_some_and(|before| {
        let then = before.get(AT);
        then.is_some() && then == line.get(AT) && parts(before).1 == parts(line).1
    })
}

/// Leave the desk's words out of the lines `messages` holds, as `next` comes after them. A line that
/// is asked again, as the desk does to have it checked (Desk ADR 0671), keeps the last one's.
pub fn past(messages: &mut [Value], next: &Value) {
    let last = messages.iter().rposition(|m| m["role"] == "user");
    let again = last.filter(|at| own(&messages[*at])["content"] == own(next)["content"]);
    for (at, message) in messages.iter_mut().enumerate() {
        if message.get(DESK).is_some() && again != Some(at) {
            *message = own(message);
        }
    }
}

#[cfg(test)]
#[path = "desk_words_tests.rs"]
mod tests;
