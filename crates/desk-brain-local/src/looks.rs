//! The looks at a screen a conversation keeps (ADR 0898). A look is long, for it lists what is on the
//! screen, and is of use until the screen moves on. Once a conversation holds more than `MOST` of
//! them, all but the newest `KEPT` go as the one line each says of itself. They go together and for
//! good, so in between the model is sent what it has read and what is new, nothing else: a changed
//! line in the middle has a server read all that follows again, and starts Claude Code anew (ADR 0486).

use serde_json::Value;

/// How the line of a look begins that newer looks took the place of.
const PAST: &str = "(An earlier look; the screen has moved on since. Look again to act on it.)";
/// How many looks stay whole: one, and the close-ups that may follow it before an act.
const KEPT: usize = 4;
/// How many there may be before the older ones go.
const MOST: usize = 8;
/// How an answer that shows a screen begins: with what it showed, in a line.
const ABOUT: &str = "\"about\":";

/// What a tool's answer says it showed, when it shows a screen.
fn about(message: &Value) -> Option<String> {
    let content = message["content"]
        .as_str()
        .filter(|_| message["role"] == "tool")?;
    let said = content
        .strip_prefix('{')?
        .trim_start()
        .strip_prefix(ABOUT)?;
    // Only its first words are read: the answer may be cut, or have "(picture)" after it.
    let mut said = serde_json::Deserializer::from_str(said).into_iter::<String>();
    said.next()?.ok()
}

/// `messages` with its past looks as a line each, once there are more looks than `MOST`.
pub fn past(messages: &mut [Value]) {
    let looks: Vec<(usize, String)> = (messages.iter().enumerate())
        .filter_map(|(at, message)| Some((at, about(message)?)))
        .collect();
    if looks.len() <= MOST {
        return;
    }
    let gone = looks.len() - KEPT;
    for (at, about) in looks.into_iter().take(gone) {
        messages[at]["content"] = format!("{PAST} {about}").into();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn result(name: &str, content: &str) -> Value {
        json!({ "role": "tool", "tool_name": name, "content": content })
    }

    /// Look `n`, as a server prints it: on one line or laid out.
    fn look(n: usize) -> Value {
        let about = format!("picture {n}: Safari \"받은 \\ 편지함\"");
        let answer = json!({ "about": about, "elements": ["z".repeat(2_000)] });
        let content = match n.is_multiple_of(2) {
            true => serde_json::to_string_pretty(&answer).unwrap(),
            false => format!("{answer}\n(picture)"),
        };
        result("endue_computer_look", &content)
    }

    fn whole(messages: &[Value]) -> usize {
        messages.iter().filter(|m| about(m).is_some()).count()
    }

    #[test]
    fn older_looks_go_as_their_line_together() {
        let mail = result("mail", &"{\"subject\":\"about\"}".repeat(200));
        let mut messages = vec![json!({ "role": "user", "content": "정리해 줘" })];
        for n in 1..=8 {
            messages.extend([look(n), mail.clone()]);
            let before = messages.clone();
            past(&mut messages);
            assert_eq!(messages, before, "{n} looks stay as they were read");
        }
        messages.push(look(9));
        let before = messages.clone();
        past(&mut messages);
        let said = |n: usize| messages[2 * n - 1]["content"].as_str().unwrap();
        assert_eq!(
            said(1),
            format!("{PAST} picture 1: Safari \"받은 \\ 편지함\"")
        );
        for n in 2..=5 {
            assert!(said(n).starts_with(PAST) && said(n).len() < 200, "{n}");
        }
        for n in 6..=9 {
            assert_eq!(
                messages[2 * n - 1],
                before[2 * n - 1],
                "look {n} stays whole"
            );
        }
        assert_eq!(messages[2], mail, "what shows no screen is as it was");
        assert_eq!(messages[0], before[0]);

        // The next four change nothing, and the fifth lets the older ones go again.
        for n in 10..=13 {
            messages.push(look(n));
            let before = messages.clone();
            past(&mut messages);
            assert_eq!(messages, before, "{n}");
        }
        messages.push(look(14));
        past(&mut messages);
        assert_eq!(whole(&messages), KEPT);
    }

    #[test]
    fn several_looks_of_one_answer_go_at_once() {
        let mut messages: Vec<Value> = (1..=20).map(look).collect();
        past(&mut messages);
        assert_eq!(whole(&messages), KEPT);
        assert_eq!(messages[16..], [look(17), look(18), look(19), look(20)]);
        past(&mut []);
    }

    #[test]
    fn what_says_something_else_is_no_look() {
        // One that failed, one whose words are none, one that says something else first, the
        // person's own words, and one whose words were cut.
        assert_eq!(
            about(&result("look", "The tool failed: {\"about\":\"x\"}")),
            None
        );
        assert_eq!(about(&result("look", "{\"about\":7}")), None);
        assert_eq!(about(&result("look", "{\"n\":1,\"about\":\"x\"}")), None);
        assert_eq!(about(&result("look", "{\"about\":\"half")), None);
        assert_eq!(
            about(&json!({ "role": "user", "content": "{\"about\":\"x\"}" })),
            None
        );
    }
}
