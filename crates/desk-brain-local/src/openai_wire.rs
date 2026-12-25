//! OpenAI's chat completions on the wire (#1410): the brain's conversation, kept in Ollama's form,
//! as OpenAI's messages; the answer, streamed (Server-Sent Events) or whole, read into text, tool
//! calls and a stop reason; and what the server said when it would not answer, without the key.

use std::collections::VecDeque;

use desk_brain::{BrainFailure, StopReason};
use desk_brain_endue::http::Response;
use serde_json::{Map, Value, json};

use crate::model::{Answer, Call, Piece, Used};

/// The conversation `messages` (Ollama's form) in OpenAI's: each assistant tool call gets an id from
/// its place (`call_<message>_<call>`) and each tool result the id of the call it answers, in order;
/// arguments go as JSON text, pictures as `image_url` parts when the model reads them (`images`).
pub fn messages(messages: &[Value], images: bool) -> Vec<Value> {
    let mut out = Vec::with_capacity(messages.len());
    // The ids of calls still waiting for their result, and pictures tool results brought.
    let mut waiting: VecDeque<String> = VecDeque::new();
    let mut later: Vec<Value> = Vec::new();
    for (at, message) in messages.iter().enumerate() {
        let role = message["role"].as_str().unwrap_or("user");
        if role != "tool" {
            settle(&mut out, &mut waiting, &mut later);
        }
        match role {
            "assistant" => out.push(assistant(at, message, &mut waiting)),
            "tool" => {
                let content = text_of(message);
                out.push(match waiting.pop_front() {
                    Some(id) => json!({ "role": "tool", "tool_call_id": id, "content": content }),
                    // A result whose call was folded away goes as words.
                    None => json!({ "role": "user", "content": format!(
                        "{} answered: {content}",
                        message["tool_name"].as_str().unwrap_or("A tool")
                    ) }),
                });
                if images && !pictures(message).is_empty() {
                    later.push(with_pictures(
                        "The picture the tool answered with.",
                        message,
                    ));
                }
                if waiting.is_empty() {
                    out.append(&mut later);
                }
            }
            "user" if images => out.push(with_pictures(&text_of(message), message)),
            other => out.push(json!({ "role": other, "content": text_of(message) })),
        }
    }
    settle(&mut out, &mut waiting, &mut later);
    out
}

/// Every call still waiting gets an empty result, so nothing else comes between a call and its
/// result, then the pictures held back follow.
fn settle(out: &mut Vec<Value>, waiting: &mut VecDeque<String>, later: &mut Vec<Value>) {
    while let Some(id) = waiting.pop_front() {
        out.push(json!({ "role": "tool", "tool_call_id": id, "content": "(no result)" }));
    }
    out.append(later);
}

fn assistant(at: usize, message: &Value, waiting: &mut VecDeque<String>) -> Value {
    let mut out = json!({ "role": "assistant", "content": text_of(message) });
    let calls = message["tool_calls"].as_array().filter(|c| !c.is_empty());
    if let Some(calls) = calls {
        let calls: Vec<Value> = calls
            .iter()
            .enumerate()
            .map(|(n, call)| {
                let id = format!("call_{at}_{n}");
                waiting.push_back(id.clone());
                let function = &call["function"];
                let arguments = match &function["arguments"] {
                    Value::String(text) => text.clone(),
                    Value::Null => "{}".to_owned(),
                    other => other.to_string(),
                };
                json!({ "id": id, "type": "function",
                        "function": { "name": function["name"], "arguments": arguments } })
            })
            .collect();
        out["tool_calls"] = Value::from(calls);
    }
    out
}

/// A user message with its words and, as parts, the pictures it carries; the words alone without.
fn with_pictures(text: &str, message: &Value) -> Value {
    let pictures = pictures(message);
    if pictures.is_empty() {
        return json!({ "role": "user", "content": text });
    }
    let mut parts = vec![json!({ "type": "text", "text": text })];
    parts.extend(pictures.iter().map(|data| {
        let url = format!("data:{};base64,{data}", media_type(data));
        json!({ "type": "image_url", "image_url": { "url": url } })
    }));
    json!({ "role": "user", "content": parts })
}

fn pictures(message: &Value) -> Vec<&str> {
    let images = message["images"].as_array().into_iter().flatten();
    images.filter_map(Value::as_str).collect()
}

/// The picture's type from the first bytes of its base64: PNG, JPEG, GIF or WebP, else PNG.
fn media_type(data: &str) -> &'static str {
    [
        ("/9j/", "image/jpeg"),
        ("R0lG", "image/gif"),
        ("UklGR", "image/webp"),
    ]
    .into_iter()
    .find(|(start, _)| data.starts_with(start))
    .map_or("image/png", |(_, kind)| kind)
}

fn text_of(message: &Value) -> String {
    match &message["content"] {
        Value::String(text) => text.clone(),
        Value::Null => String::new(),
        other => other.to_string(),
    }
}

/// A tool call as it comes in pieces: its id, name and arguments so far.
#[derive(Default)]
struct Partial {
    name: String,
    arguments: String,
}

/// Read an accepted answer: streamed when the server sends events, else whole. `Opened` goes to `on`
/// before anything else; text goes as it comes.
pub fn read(response: Response, on: &mut dyn FnMut(Piece<'_>)) -> Result<Answer, BrainFailure> {
    let mut answer = Answer {
        text: String::new(),
        calls: Vec::new(),
        stop: StopReason::EndTurn,
        used: None,
    };
    let mut calls: Vec<Partial> = Vec::new();
    if !response.is_event_stream() {
        let body = response.json().map_err(|e| cut(&e))?;
        failed_inside(&body)?;
        answer.used = used(&body);
        on(Piece::Opened);
        let choice = &body["choices"][0];
        take(&choice["message"], &mut answer, &mut calls, on);
        let reason = choice["finish_reason"].as_str().unwrap_or("stop");
        return done(answer, calls, reason);
    }
    on(Piece::Opened);
    let mut finished: Option<String> = None;
    let mut events = response.events();
    while let Some(data) = events.next() {
        let data = data.map_err(|e| cut(&e))?;
        let data = data.trim();
        if data == "[DONE]" {
            events.over();
            return done(answer, calls, finished.as_deref().unwrap_or("stop"));
        }
        if data.is_empty() {
            continue;
        }
        let chunk: Value = serde_json::from_str(data)
            .map_err(|e| BrainFailure::Protocol(format!("{e} in the server's event {data}")))?;
        failed_inside(&chunk)?;
        answer.used = used(&chunk).or(answer.used);
        // A chunk without a choice carries only usage.
        let Some(choice) = chunk["choices"].get(0) else {
            continue;
        };
        let delta = choice.get("delta").or_else(|| choice.get("message"));
        if let Some(delta) = delta {
            take(delta, &mut answer, &mut calls, on);
        }
        if let Some(reason) = choice["finish_reason"].as_str() {
            finished = Some(reason.to_owned());
        }
    }
    // Some servers end the body without `[DONE]`; an answer is whole once it said why it stopped.
    match finished {
        Some(reason) => done(answer, calls, &reason),
        None => Err(BrainFailure::Unreachable(
            "the stream ended before the answer did".to_owned(),
        )),
    }
}

/// The tokens the server says the call took so far, where it says so: it is not asked to, for some
/// servers refuse an option they do not know.
fn used(body: &Value) -> Option<Used> {
    let usage = body.get("usage").filter(|usage| usage.is_object());
    let usage = usage.or_else(|| body.pointer("/x_groq/usage"))?;
    Some(Used {
        input: usage["prompt_tokens"].as_u64()?,
        output: usage["completion_tokens"].as_u64().unwrap_or_default(),
        cached: usage["prompt_tokens_details"]["cached_tokens"].as_u64(),
    })
}

/// The text and the pieces of tool calls of one delta (or of a whole message).
fn take(
    delta: &Value,
    answer: &mut Answer,
    calls: &mut Vec<Partial>,
    on: &mut dyn FnMut(Piece<'_>),
) {
    if let Some(text) = delta["content"].as_str().filter(|t| !t.is_empty()) {
        on(Piece::Text(text));
        answer.text.push_str(text);
    }
    for (n, call) in delta["tool_calls"]
        .as_array()
        .into_iter()
        .flatten()
        .enumerate()
    {
        let index = call["index"]
            .as_u64()
            .and_then(|i| usize::try_from(i).ok())
            .unwrap_or(n);
        if calls.len() <= index {
            calls.resize_with(index + 1, Partial::default);
        }
        let Some(partial) = calls.get_mut(index) else {
            continue;
        };
        let function = &call["function"];
        if let Some(name) = function["name"]
            .as_str()
            .filter(|_| partial.name.is_empty())
        {
            partial.name = name.to_owned();
        }
        match &function["arguments"] {
            Value::String(piece) => partial.arguments.push_str(piece),
            Value::Null => {}
            whole => partial.arguments = whole.to_string(),
        }
    }
}

fn done(mut answer: Answer, calls: Vec<Partial>, reason: &str) -> Result<Answer, BrainFailure> {
    for Partial { name, arguments } in calls {
        if name.is_empty() {
            return Err(BrainFailure::Protocol(
                "the model asked for a tool without a name".to_owned(),
            ));
        }
        let arguments = match arguments.trim() {
            "" => Map::new(),
            text => match serde_json::from_str(text) {
                Ok(Value::Object(map)) => map,
                _ => {
                    return Err(BrainFailure::Protocol(format!(
                        "the model called {name} with arguments that are not an object: {text}"
                    )));
                }
            },
        };
        answer.calls.push(Call { name, arguments });
    }
    answer.stop = if !answer.calls.is_empty() {
        StopReason::ToolCall
    } else if reason == "length" {
        StopReason::MaxTokens
    } else {
        StopReason::EndTurn
    };
    Ok(answer)
}

/// An error the server put inside an accepted answer: this server cannot answer the turn.
fn failed_inside(body: &Value) -> Result<(), BrainFailure> {
    match body.get("error") {
        Some(error) => Err(BrainFailure::Unreachable(format!(
            "the server failed: {}",
            error_message(error)
        ))),
        None => Ok(()),
    }
}

fn cut(error: &std::io::Error) -> BrainFailure {
    BrainFailure::Unreachable(format!("the answer broke off: {error}"))
}

/// Why the server would not answer (`status` with `body`): this server cannot answer the turn, so
/// it is `Unreachable` and the turn goes on to the next brain. A refused key is named without what
/// the server said, which may quote it; anything else has `key` taken out.
pub fn refusal(status: u16, body: &str, key: Option<&str>) -> BrainFailure {
    let said = match status {
        401 | 403 => format!("the server refused the key ({status})"),
        _ => {
            let message = serde_json::from_str::<Value>(body)
                .ok()
                .and_then(|v| v.get("error").map(error_message))
                .unwrap_or_else(|| body.trim().chars().take(300).collect());
            let message = without_key(&message, key);
            if message.is_empty() {
                format!("the server answered {status}")
            } else {
                format!("the server answered {status}: {message}")
            }
        }
    };
    BrainFailure::Unreachable(said)
}

/// Whether `word` holds `key`, or eight of its characters in a row.
fn shares(word: &str, key: &str) -> bool {
    let bytes = key.as_bytes();
    if bytes.len() < 8 {
        return word.contains(key);
    }
    bytes
        .windows(8)
        .any(|w| std::str::from_utf8(w).is_ok_and(|w| word.contains(w)))
}

fn error_message(error: &Value) -> String {
    match error {
        Value::String(text) => text.clone(),
        other => other["message"]
            .as_str()
            .map_or_else(|| other.to_string(), str::to_owned),
    }
}

/// `text` without `key`: a word that holds eight characters of it in a row, or starts like a key
/// (`sk-…`), becomes "(key)".
pub fn without_key(text: &str, key: Option<&str>) -> String {
    let key = key.filter(|k| !k.is_empty());
    text.split(' ')
        .map(|word| {
            let leaked = key.is_some_and(|k| shares(word, k));
            if leaked || word.trim_start_matches(['"', '\'', '(']).starts_with("sk-") {
                "(key)"
            } else {
                word
            }
        })
        .collect::<Vec<_>>()
        .join(" ")
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    #[test]
    fn a_picture_is_named_by_its_first_bytes() {
        assert_eq!(super::media_type("iVBORw0KGgo="), "image/png");
        assert_eq!(super::media_type("/9j/4AAQ"), "image/jpeg");
        assert_eq!(super::media_type("UklGRiQ"), "image/webp");
    }

    #[test]
    fn a_call_left_without_a_result_gets_an_empty_one_before_the_next_line() {
        let sent = super::messages(
            &[
                json!({ "role": "assistant", "content": "", "tool_calls": [
                    { "function": { "name": "a", "arguments": {} } } ] }),
                json!({ "role": "user", "content": "next" }),
            ],
            false,
        );
        assert_eq!(sent[1]["role"], "tool");
        assert_eq!(sent[1]["tool_call_id"], sent[0]["tool_calls"][0]["id"]);
        assert_eq!(sent[2], json!({ "role": "user", "content": "next" }));
    }

    #[test]
    fn a_key_never_stays_in_what_the_server_said() {
        // Put together, so a secret scanner reads no key in the source.
        let key = ["sk-or-v1", "abcdef123456"].join("-");
        let key = key.as_str();
        let said = super::without_key("bad key sk-or-v1-abcd**** for abcdef123456 here", Some(key));
        assert_eq!(said, "bad key (key) for (key) here");
        let said = super::without_key(&format!("echo {key}"), Some(key));
        assert!(!said.contains("abcdef"), "{said}");
    }
}
