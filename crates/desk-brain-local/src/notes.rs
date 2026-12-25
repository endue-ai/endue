//! The notes that stand in for the part of a conversation its model no longer holds (ADR 0487,
//! ADR 0893). The model writes them itself, from that part laid out as text with when each line was
//! said (ADR 1011); when it cannot, the desk writes down what was asked and which tools ran. Either way
//! they are one message of the person's, known by how it begins, so the next notes are written from
//! them too.

use serde_json::{Value, json};

use crate::claude_prompt::shown;
use crate::desk_words::{again, dated, own};
use crate::window::{clip, total};
use crate::work;

/// How notes begin: the model's own, and the desk's.
const OPENS: &str = "(Earlier in this conversation, ";
const WRITTEN: &str = "(Earlier in this conversation, in a summary you wrote:)";
const LISTED: &str = "(Earlier in this conversation, as the desk wrote it down:)";
/// The most bytes of one call's arguments and of its result the model reads for them: the first
/// that leave the whole within its room.
const LAID: [(usize, usize); 4] = [(4_000, 8_000), (2_000, 3_000), (800, 1_000), (300, 300)];
/// The most calls the desk's own notes name, and the bytes of each and of a line of the person's.
const CALLS: usize = 60;
const CALL_BYTES: usize = 240;
const LINE_BYTES: usize = 600;
/// The model may write a word for so many bytes of what its notes stand in for, within these.
const WORD_BYTES: usize = 120;
const TALK_WORDS: (usize, usize) = (200, 800);
const WORK_WORDS: (usize, usize) = (600, 1_000);

/// What the person and she talked about, in few words.
const TALK: &str = "Before the conversation goes on, write a summary of this conversation so far, for \
yourself: it stands in for what is above from now on. Keep what was asked, what was done and found, \
what the person said about themselves and how they want things, names, paths and numbers that matter, \
and what is still open. Say which day each thing was: the person's lines begin with when they were \
said, and those without came before the ones that do. What had failed, was open or was so then may not \
be so now: write it as of that day. Plain sentences, at most {words} words, in the language we speak. \
Write the summary alone.";
/// What went on in a folder: enough to go on with the work from it alone.
const WORK: &str = "Before the work goes on, write a summary of this conversation so far, for \
yourself: it stands in for what is above from now on, and you go on with the work from it alone. \
Write down, as far as it is above:
- what the person asked for, with every condition they set, in their words where the words matter, and \
the day where their lines begin with one;
- what was decided, and why;
- each file that matters: its path, what in it matters by name and line, and what you changed in it;
- the commands you ran and what came of them, with the errors that still stand word for word;
- what failed or was refused, so it is not tried again;
- what is left to do, in order, the very next step first, and how to check that it is done.
Keep paths, names, commands and numbers exact. Say that something is done only when it shows above. \
Up to {words} words, in the language the person writes in. Write the summary alone.";

/// Whether `message` holds notes of what came before.
pub fn are_notes(message: &Value) -> bool {
    let content = message["content"].as_str();
    message["role"] == "user" && content.is_some_and(|text| text.starts_with(OPENS))
}

/// The two messages that stand in for what `text` tells of.
fn standing(opens: &str, text: &str) -> [Value; 2] {
    [
        json!({ "role": "user", "content": format!("{opens}\n{}", text.trim()) }),
        json!({ "role": "assistant", "content": "Noted." }),
    ]
}

/// The model's own notes, `text`, within `most` bytes.
pub fn written(text: &str, most: usize) -> [Value; 2] {
    standing(WRITTEN, &clip(text.trim(), most))
}

/// What the model is asked to write the notes with, from `older`, within `room` bytes.
pub fn request(older: &[Value], room: usize) -> Vec<Value> {
    let ask = match older.iter().any(worked) {
        true => within(WORK, older, WORK_WORDS),
        false => within(TALK, older, TALK_WORDS),
    };
    let laid = laid(older, room.saturating_sub(ask.len()));
    let text = format!("The conversation so far, oldest first:\n\n{laid}\n\n---\n{ask}");
    vec![json!({ "role": "user", "content": text })]
}

/// `ask` with how many words the notes may have: more for more of `older`.
fn within(ask: &str, older: &[Value], (least, most): (usize, usize)) -> String {
    let words = (total(older) / WORD_BYTES / 100 * 100).clamp(least, most);
    ask.replace("{words}", &words.to_string())
}

/// Whether `message` is what a tool answered on a folder the person gave her.
pub fn worked(message: &Value) -> bool {
    message["role"] == "tool" && message["tool_name"].as_str().is_some_and(work::on_folder)
}

/// `older` as it reads later: each line as the person said it, with when, and once where the desk
/// asked it again.
fn read(older: &[Value]) -> Vec<Value> {
    let lines = older.iter().enumerate();
    let once = lines.filter(|(at, message)| message["role"] != "user" || !again(older, *at));
    once.map(|(_, message)| match message["role"] == "user" {
        true => dated(&own(message)),
        false => message.clone(),
    })
    .collect()
}

/// `older` as text of `room` bytes at most: with less of what the tools answered the less room there
/// is, then with its middle left out.
fn laid(older: &[Value], room: usize) -> String {
    let older = read(older);
    let mut text = String::new();
    for (arguments, results) in LAID {
        let lines: Vec<String> = older.iter().map(|m| shown(m, arguments, results)).collect();
        text = lines.join("\n\n");
        if text.len() <= room {
            return text;
        }
    }
    let start = clip(&text, room / 4);
    let mut from = text.len() - (room / 4 * 3).min(text.len());
    while !text.is_char_boundary(from) {
        from += 1;
    }
    format!(
        "{start}\n\n(What came next is left out.)\n\n{}",
        &text[from..]
    )
}

/// The desk's own notes on `older` within about `most` bytes, when the model wrote none: what was
/// said, and the calls. Where they do not fit, the older ones are left out, and that is said.
pub fn listed(older: &[Value], most: usize) -> [Value; 2] {
    let older = read(older);
    // What earlier notes told stays: nothing else has it.
    let mut told = Vec::new();
    let mut said = Vec::new();
    let mut calls = Vec::new();
    for (at, message) in older.iter().enumerate() {
        let content = message["content"].as_str().unwrap_or_default();
        match message["role"].as_str() {
            Some("user") if are_notes(message) => {
                told.push(content.split_once('\n').map_or("", |(_, told)| told));
            }
            Some("user") => said.push(format!("The person said: {}", clip(content, LINE_BYTES))),
            Some("assistant") => {
                if !content.trim().is_empty() && content != "Noted." {
                    said.push(format!("You said: {}", clip(content, LINE_BYTES)));
                }
                let results = &older[at + 1..];
                let made = message["tool_calls"].as_array().into_iter().flatten();
                calls.extend(made.zip(results).map(|(call, result)| ran(call, result)));
            }
            _ => {}
        }
    }
    let (calls, uncalled) = newest(&calls, CALLS, most / 2);
    let left = most.saturating_sub(calls.iter().map(String::len).sum());
    let told = clip(&told.join("\n"), left / 2);
    let (said, unsaid) = newest(&said, usize::MAX, left - told.len().min(left));
    let mut lines: Vec<String> = (!told.is_empty()).then_some(told).into_iter().collect();
    if unsaid > 0 {
        lines.push(format!("({unsaid} older lines are left out here.)"));
    }
    lines.extend_from_slice(said);
    if !calls.is_empty() {
        lines.push(match uncalled {
            0 => "You called, in this order:".to_owned(),
            left => format!("You called, in this order, after {left} calls left out here:"),
        });
        lines.extend_from_slice(calls);
        lines.push("Look again at what you need of it before you rely on it.".to_owned());
    }
    standing(LISTED, &lines.join("\n"))
}

/// The newest of `lines`, `count` at most and within `room` bytes, and how many come before them.
fn newest(lines: &[String], count: usize, room: usize) -> (&[String], usize) {
    let mut left = room;
    let fits = lines.iter().rev().take(count).take_while(|line| {
        let fits = line.len() < left;
        left = left.saturating_sub(line.len() + 1);
        fits
    });
    let older = lines.len() - fits.count();
    (&lines[older..], older)
}

/// One call and whether it worked.
fn ran(call: &Value, result: &Value) -> String {
    let function = &call["function"];
    let name = function["name"].as_str().unwrap_or("a tool");
    let arguments = clip(&function["arguments"].to_string(), CALL_BYTES);
    let content = result["content"].as_str().unwrap_or_default();
    match content.strip_prefix("The tool failed: ") {
        Some(why) => {
            let why = why.lines().next().unwrap_or_default();
            format!("- {name} {arguments}: failed: {}", clip(why, CALL_BYTES))
        }
        None => format!("- {name} {arguments}: worked"),
    }
}

/// Whether `older` holds more than notes already.
pub fn worth(older: &[Value]) -> bool {
    let notes = older.first().is_some_and(are_notes);
    older.len() > if notes { 2 } else { 0 } && total(older) > 0
}

#[cfg(test)]
#[path = "notes_tests.rs"]
mod tests;
