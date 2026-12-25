//! What has a provider keep the part of a request it will be sent again (ADR 0972): Anthropic's
//! `cache_control`, as OpenRouter takes it in chat completions. A turn sends the tools, the line about
//! them, the conversation and the person's line with every step, and only adds to their end, so a step
//! that finds them kept reads just what is new. The request's own mark follows its last block. Two
//! more stand where the next request is the same up to there whatever this one ends in: at the line
//! about the tools, which the next turn may share, and at the person's line, for a picture goes with
//! one request alone (`pictures`) and leaves what comes after it another text.

use serde_json::{Value, json};

use crate::openai_wire as wire;

fn mark() -> Value {
    json!({ "type": "ephemeral" })
}

/// Ask for `body` to be kept: a request of the conversation `sent` (Ollama's form), whose `messages`
/// are its OpenAI form with or without pictures (`images`).
pub fn ask(body: &mut Value, sent: &[Value], images: bool) {
    body["cache_control"] = mark();
    let line = (sent.iter().rposition(|m| m["role"] == "user"))
        .and_then(|at| wire::messages(&sent[..=at], images).len().checked_sub(1));
    let tools = sent.first().filter(|m| m["role"] == "system").map(|_| 0);
    let Some(messages) = body["messages"].as_array_mut() else {
        return;
    };
    for at in [tools, line].into_iter().flatten() {
        if let Some(message) = messages.get_mut(at) {
            mark_words(message);
        }
    }
}

/// Mark the words of `message`, as a text part of their own; a message without any stays as it is,
/// for an empty block cannot be marked.
fn mark_words(message: &mut Value) {
    if let Some(words) = message["content"].as_str().filter(|w| !w.trim().is_empty()) {
        message["content"] = json!([{ "type": "text", "text": words, "cache_control": mark() }]);
        return;
    }
    let parts = message["content"].as_array_mut().into_iter().flatten();
    let words = parts.filter(|part| {
        part["type"] == "text" && part["text"].as_str().is_some_and(|w| !w.trim().is_empty())
    });
    if let Some(last) = words.last() {
        last["cache_control"] = mark();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn user(text: &str) -> Value {
        json!({ "role": "user", "content": text })
    }

    fn system(text: &str) -> Value {
        json!({ "role": "system", "content": text })
    }

    fn called(tool: &str) -> Value {
        json!({ "role": "assistant", "content": "", "tool_calls": [
            { "function": { "name": tool, "arguments": {} } }] })
    }

    fn result(tool: &str, text: &str) -> Value {
        json!({ "role": "tool", "tool_name": tool, "content": text })
    }

    fn looked(text: &str) -> Value {
        json!({ "role": "tool", "tool_name": "look", "content": text, "images": ["iVBORw0KGgo="] })
    }

    fn body(sent: &[Value]) -> Value {
        let mut body = json!({ "model": "m", "messages": wire::messages(sent, true) });
        ask(&mut body, sent, true);
        body
    }

    /// The messages of `body` that carry a mark, by place.
    fn marked(body: &Value) -> Vec<usize> {
        let messages = body["messages"].as_array().unwrap();
        (messages.iter().enumerate())
            .filter(|(_, m)| m.to_string().contains("cache_control"))
            .map(|(at, _)| at)
            .collect()
    }

    #[test]
    fn the_request_the_tools_line_and_the_persons_line_are_marked() {
        let sent = [
            system("Your tools."),
            user("어제 이야기"),
            json!({ "role": "assistant", "content": "네." }),
            system("Background."),
            user("사파리에서 \"뉴스\"를 열어 줘"),
            called("look"),
            result("look", "a window"),
        ];
        let body = body(&sent);
        assert_eq!(body["cache_control"], mark());
        assert_eq!(marked(&body), [0, 4]);
        assert_eq!(
            body["messages"][4]["content"],
            json!([{ "type": "text", "text": "사파리에서 \"뉴스\"를 열어 줘",
                     "cache_control": { "type": "ephemeral" } }])
        );
    }

    #[test]
    fn a_turn_only_adds_after_the_persons_line_also_when_its_picture_is_gone() {
        let begun = vec![system("Your tools."), user("버튼을 눌러 줘")];
        let mut first = begun.clone();
        first.extend([called("look"), looked("1")]);
        // The next request keeps the words of the look and drops its picture.
        let mut second = begun.clone();
        second.extend([called("look"), result("look", "1"), called("click")]);
        second.push(looked("2"));
        let (first, second) = (body(&first), body(&second));
        for at in 0..=3 {
            assert_eq!(first["messages"][at], second["messages"][at], "{at}");
        }
        assert_ne!(first["messages"][4], second["messages"][4], "the picture");
        assert_eq!(marked(&first), [0, 1]);
        assert_eq!(marked(&second), [0, 1]);
    }

    #[test]
    fn a_line_with_a_picture_is_marked_at_its_words_and_stays_the_same_without_it() {
        let mut line = user("이게 뭐야?\n(picture)");
        let kept = body(&[line.clone(), called("look"), result("look", "x")]);
        line["images"] = json!(["iVBORw0KGgo="]);
        let sent = body(&[line]);
        let parts = sent["messages"][0]["content"].as_array().unwrap();
        assert_eq!(parts.len(), 2);
        assert_eq!(parts[0], kept["messages"][0]["content"][0]);
        assert!(parts[1].get("cache_control").is_none(), "{}", parts[1]);
    }

    #[test]
    fn nothing_empty_is_marked_and_nothing_else_breaks() {
        // A picture alone, spaces alone, no person's line, no messages at all.
        let mut picture = user("");
        picture["images"] = json!(["iVBORw0KGgo="]);
        for sent in [
            vec![picture],
            vec![user("  \n")],
            vec![called("look")],
            vec![],
        ] {
            assert_eq!(marked(&body(&sent)), [0usize; 0], "{sent:?}");
        }
        // A result whose call is gone goes as the person's words on the wire; the line is still found.
        let sent = [result("look", "old"), result("look", "older"), user("계속")];
        assert_eq!(marked(&body(&sent)), [2]);
    }

    #[test]
    fn no_more_than_four_marks_are_ever_asked_for() {
        let mut sent = vec![system("Your tools.")];
        for n in 0..40 {
            sent.extend([user(&format!("{n}")), called("look"), looked("x")]);
        }
        assert!(body(&sent).to_string().matches("cache_control").count() <= 3);
    }
}
