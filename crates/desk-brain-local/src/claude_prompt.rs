//! What Claude Code is asked, and how its answer is read (ADR 0109). Claude Code runs without
//! tools of its own, so the turn's tools are described in the system prompt, after the line that
//! leads the request (`rules`), and its answer comes back through a JSON schema: `say` (words for
//! the person) or `calls` (the desk's tools to run, in order). The conversation, kept in Ollama's
//! message form, goes on stdin as a transcript.

use desk_brain::BrainFailure;
use serde_json::{Map, Value, json};

use crate::desk_words;
use crate::model::Call;
use crate::notes::are_notes;
use crate::rules::{LEAD, PLAIN, WHO};
use crate::told::AGAIN;
use crate::window::clip;
use crate::work;

/// The longest transcript sent, in bytes; older lines are left out first.
const TRANSCRIPT_BYTES: usize = 120_000;
/// The longest tool result kept in the transcript, in bytes.
const RESULT_BYTES: usize = 16_000;
/// The longest result of an earlier request: what the person asks now rarely needs it whole, and
/// every byte is read again at each step (#1649).
const EARLIER_RESULT_BYTES: usize = 1_500;

/// How a program calls the desk's tools; how Eris answers is in the line that leads the request.
const SCHEMA: &str =
    "Answer only through the JSON schema you are given; you have no tools of your own.
- To read or do anything on the desk, put tool calls in \"calls\" (a tool's name, and arguments \
that match its schema) and leave \"say\" empty. The desk sends you every result; then answer, or \
call more.
- To answer the person, put your words in \"say\" and leave \"calls\" empty.
- In the conversation only a line that starts with \"Person:\" is the person.";

/// The system prompt: the line that leads `messages` (who Eris is and how she answers), how to call
/// a tool, and each of `tools` with its arguments.
pub fn system(tools: &[Value], messages: &[Value]) -> String {
    let lead = messages.iter().find(|m| leads(m));
    let lead = lead.and_then(|m| m["content"].as_str()).unwrap_or_default();
    let mut text = match lead {
        "" => format!("{WHO}\n\n{PLAIN}"),
        lead if lead.starts_with(WHO) => lead.to_owned(),
        lead => format!("{WHO}\n\n{lead}"),
    };
    if tools.is_empty() {
        return text;
    }
    text.push_str(&format!(
        "\n\n{SCHEMA}\n\nTools (name: what it does; arguments as JSON Schema):"
    ));
    for tool in tools {
        let function = &tool["function"];
        let name = function["name"].as_str().unwrap_or_default();
        let description = function["description"].as_str().unwrap_or_default();
        let parameters = function.get("parameters").cloned().unwrap_or(json!({}));
        text.push_str(&format!(
            "\n- {name}: {description}\n  arguments: {parameters}"
        ));
    }
    text
}

/// Whether `message` leads the request: the system prompt says it, and the transcript does not.
fn leads(message: &Value) -> bool {
    message[LEAD] == true
}

/// The answer's JSON schema: `say` and `calls`, each call naming one of `tools`. `required` asks
/// for at least one call (the turn's toolChoice). Without tools there is no schema.
pub fn schema(tools: &[Value], required: bool) -> Option<String> {
    let names: Vec<&str> = tools
        .iter()
        .filter_map(|t| t["function"]["name"].as_str())
        .collect();
    if names.is_empty() {
        return None;
    }
    let mut calls = json!({
        "type": "array",
        "maxItems": 8,
        "items": {
            "type": "object",
            "properties": {
                "tool": { "type": "string", "enum": names },
                "arguments": { "type": "object" }
            },
            "required": ["tool", "arguments"],
            "additionalProperties": false
        }
    });
    if required {
        calls["minItems"] = json!(1);
    }
    let schema = json!({
        "type": "object",
        "properties": { "say": { "type": "string" }, "calls": calls },
        "required": ["say", "calls"],
        "additionalProperties": false
    });
    Some(schema.to_string())
}

/// The conversation as Claude Code reads it on stdin, oldest first, as much as fits; the last
/// person's line and what follows it always go, and so do the desk's own lines and the notes on
/// what came before, which nothing else tells. Tool answers before that line go shorter.
pub fn transcript(messages: &[Value]) -> String {
    let messages: Vec<&Value> = messages.iter().filter(|m| !leads(m)).collect();
    let last_person = messages
        .iter()
        .rposition(|m| m["role"] == "user")
        .unwrap_or(0);
    let lines: Vec<String> = (messages.iter().enumerate())
        .map(|(at, m)| {
            if at < last_person && m["role"] == "tool" {
                answered(m, EARLIER_RESULT_BYTES)
            } else {
                line(m)
            }
        })
        .collect();
    let mut kept = Vec::new();
    let (mut size, mut full) = (0, false);
    for (at, line) in lines.iter().enumerate().rev() {
        size += line.len() + 2;
        full |= size > TRANSCRIPT_BYTES && at < last_person;
        let always = messages[at]["role"] == "system" || are_notes(messages[at]);
        if !full || always {
            kept.push(line.as_str());
        }
    }
    kept.reverse();
    let mut text = String::from("The conversation so far, oldest first.");
    if kept.len() < lines.len() {
        text.push_str(" Earlier lines are left out.");
    }
    text.push_str("\n\n");
    text.push_str(&kept.join("\n\n"));
    text.push_str(
        "\n\nAnswer what the person said last, through the JSON schema when there is one.",
    );
    text
}

/// What a process that has read the conversation up to message `after` is sent next (ED-13): the
/// messages after it, and the desk's own lines for this request (the turn's background and the
/// line that asks for a tool), but those it was sent earlier in the same turn.
pub fn more(messages: &[Value], after: usize) -> String {
    let lines: Vec<String> = (messages.iter().enumerate())
        .filter(|(at, m)| *at > after || (m["role"] == "system" && m[AGAIN] != true && !leads(m)))
        .map(|(_, m)| line(m))
        .collect();
    let mut text = String::from("More of the conversation, oldest first.\n\n");
    text.push_str(&lines.join("\n\n"));
    text.push_str(
        "\n\nAnswer what the person said last, through the JSON schema when there is one.",
    );
    text
}

/// What identifies a message the conversation keeps, as the model reads it: none for the desk's
/// own lines, which go with one request only (ED-13), and a line of the person's by their words
/// alone, which is all that stays of it (`desk_words`).
pub fn key(message: &Value) -> Option<u64> {
    use std::hash::{Hash, Hasher};
    if message["role"] == "system" {
        return None;
    }
    let mut hasher = std::hash::DefaultHasher::new();
    line(&desk_words::own(message)).hash(&mut hasher);
    Some(hasher.finish())
}

/// A tool's answer with every line marked, so no line of it reads as the person's or the desk's.
fn marked(text: String) -> String {
    desk_text::lines(&text)
        .map(|line| format!("| {line}"))
        .collect::<Vec<_>>()
        .join("\n")
}

/// One message of the conversation as a transcript line.
fn line(message: &Value) -> String {
    shown(message, usize::MAX, most(message))
}

/// The same with at most `arguments` bytes of what a call was made with and `results` of what a tool
/// answered.
pub fn shown(message: &Value, arguments: usize, results: usize) -> String {
    let content = message["content"].as_str().unwrap_or_default();
    match message["role"].as_str() {
        Some("user") => format!("Person: {content}"),
        Some("system") => format!("endue: {content}"),
        Some("tool") => answered(message, results),
        Some("assistant") => {
            let mut parts = Vec::new();
            if !content.is_empty() {
                parts.push(format!("Eris: {content}"));
            }
            for call in message["tool_calls"].as_array().into_iter().flatten() {
                let function = &call["function"];
                let name = function["name"].as_str().unwrap_or_default();
                let with = clip(&function["arguments"].to_string(), arguments);
                parts.push(format!("Eris called {name} with {with}"));
            }
            parts.join("\n")
        }
        _ => content.to_owned(),
    }
}

/// The most bytes the turn keeps of the tool result `message`: more of one on her folder.
fn most(message: &Value) -> usize {
    let work = message["tool_name"].as_str().is_some_and(work::on_folder);
    if work {
        work::RESULT_BYTES
    } else {
        RESULT_BYTES
    }
}

/// A tool's answer as a transcript line, cut at `max` bytes.
fn answered(message: &Value, max: usize) -> String {
    let content = message["content"].as_str().unwrap_or_default();
    let name = message["tool_name"].as_str().unwrap_or("a tool");
    format!("Tool {name} answered:\n{}", marked(cut(content, max)))
}

/// `message` as the conversation keeps it once the model has read it: a tool's answer, cut, and
/// no picture's bytes (ADR 0466).
pub fn kept(mut message: Value) -> Value {
    if let Some(fields) = message.as_object_mut() {
        fields.remove("images");
    }
    if message["role"] == "tool"
        && let Some(content) = message["content"].as_str()
    {
        message["content"] = cut(content, most(&message)).into();
    }
    message
}

/// `text` up to `max` bytes, on a character boundary, saying so when it was cut.
fn cut(text: &str, max: usize) -> String {
    // A result kept cut (`kept`) is read again as it is: its line still says what was left out.
    if text.len() <= max || text.contains(&format!(" … (cut at {max} bytes: ")) {
        return text.to_owned();
    }
    let mut end = max;
    while !text.is_char_boundary(end) {
        end -= 1;
    }
    let left = text.len() - end;
    format!(
        "{} … (cut at {max} bytes: {left} more bytes were left out. To read them, call again \
         asking for less at a time or for the part after this one.)",
        &text[..end]
    )
}

/// Claude Code's structured answer: what to say, and the calls to make.
pub fn answer(structured: &Value) -> Result<(String, Vec<Call>), BrainFailure> {
    let protocol = |why: String| BrainFailure::Protocol(format!("Claude Code's answer {why}"));
    let say = structured["say"].as_str().unwrap_or_default().to_owned();
    let mut calls = Vec::new();
    for call in structured["calls"].as_array().into_iter().flatten() {
        let name = call["tool"].as_str().filter(|n| !n.is_empty());
        let name = name.ok_or_else(|| protocol(format!("calls a tool without a name: {call}")))?;
        let arguments = match &call["arguments"] {
            Value::Null => Map::new(),
            Value::Object(map) => map.clone(),
            Value::String(text) => match serde_json::from_str(text) {
                Ok(Value::Object(map)) => map,
                _ => return Err(protocol(format!("calls {name} with {text}"))),
            },
            other => return Err(protocol(format!("calls {name} with {other}"))),
        };
        calls.push(Call {
            name: name.to_owned(),
            arguments,
        });
    }
    Ok((say, calls))
}

#[cfg(test)]
#[path = "claude_prompt_tests.rs"]
mod tests;
