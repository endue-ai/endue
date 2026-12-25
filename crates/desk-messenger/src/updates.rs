//! What one update of the messenger is (ADR 0960). Only a private chat's own typed text and a press
//! of a button of hers can be the person's word; a forwarded message, one another bot wrote for them,
//! and anything that is no text say only that they came.

use std::time::{Duration, SystemTime};

use serde_json::Value;

/// How old a line may be when it is read before it counts as late: the computer slept, or was off.
pub const LATE: Duration = Duration::from_secs(5 * 60);

/// Who wrote, where.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct From {
    pub chat: i64,
    pub user: i64,
    pub name: String,
}

/// What came.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Came {
    /// The person's own typed line.
    Text(String),
    /// The bot opened by a link or its Start button, with the link's code when it had one.
    Start(Option<String>),
    /// A button of hers, by its id; `query` is what the messenger wants answered.
    Choice {
        id: String,
        query: String,
    },
    Forwarded,
    Other,
}

/// An update that counts: a private chat with a person.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Update {
    pub from: From,
    pub message: u64,
    pub came: Came,
    /// When it was written; a press has no time.
    pub at: Option<SystemTime>,
}

/// The number of `update`, which the next read asks past.
pub fn number(update: &Value) -> Option<i64> {
    update["update_id"].as_i64()
}

/// `update` when it came from a person in a private chat.
pub fn read(update: &Value) -> Option<Update> {
    let query = &update["callback_query"];
    if query.is_object() {
        return Some(Update {
            from: from(&query["from"], &query["message"]["chat"])?,
            message: query["message"]["message_id"].as_u64()?,
            came: Came::Choice {
                id: query["data"].as_str()?.to_owned(),
                query: query["id"].as_str()?.to_owned(),
            },
            at: None,
        });
    }
    let message = &update["message"];
    let at = message["date"]
        .as_u64()
        .map(|s| SystemTime::UNIX_EPOCH + Duration::from_secs(s));
    Some(Update {
        from: from(&message["from"], &message["chat"])?,
        message: message["message_id"].as_u64()?,
        came: came(message),
        at,
    })
}

fn from(user: &Value, chat: &Value) -> Option<From> {
    if chat["type"] != "private" || user["is_bot"] != false {
        return None;
    }
    let names = [&user["first_name"], &user["last_name"]];
    let name: Vec<&str> = names.iter().filter_map(|n| n.as_str()).collect();
    Some(From {
        chat: chat["id"].as_i64()?,
        user: user["id"].as_i64()?,
        name: name.join(" ").chars().take(64).collect(),
    })
}

/// What a message holds. Its own words count only when no one else can have written them.
fn came(message: &Value) -> Came {
    let passed_on = ["forward_origin", "forward_date", "via_bot", "sender_chat"];
    if passed_on.iter().any(|mark| !message[*mark].is_null()) {
        return Came::Forwarded;
    }
    let Some(text) = message["text"].as_str().map(str::trim) else {
        return Came::Other;
    };
    if let Some(rest) = text.strip_prefix("/start")
        && (rest.is_empty() || rest.starts_with(char::is_whitespace))
    {
        let code = rest.trim();
        return Came::Start((!code.is_empty()).then(|| code.to_owned()));
    }
    if text.is_empty() {
        return Came::Other;
    }
    Came::Text(text.to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn message(more: Value) -> Value {
        let mut message = json!({
            "message_id": 11,
            "date": 1_798_089_871,
            "chat": { "id": 7, "type": "private" },
            "from": { "id": 7, "is_bot": false, "first_name": "민", "last_name": "김" },
        });
        for (key, value) in more.as_object().into_iter().flatten() {
            message[key] = value.clone();
        }
        json!({ "update_id": 100, "message": message })
    }

    fn came_of(more: Value) -> Option<Came> {
        read(&message(more)).map(|u| u.came)
    }

    #[test]
    fn a_typed_line_is_the_persons_own() {
        let update = read(&message(json!({ "text": " 견적서 보내줘 " }))).unwrap();
        assert_eq!(update.came, Came::Text("견적서 보내줘".to_owned()));
        assert_eq!((update.from.chat, update.from.user), (7, 7));
        assert_eq!((update.from.name.as_str(), update.message), ("민 김", 11));
        assert!(update.at.is_some());
    }

    #[test]
    fn what_another_wrote_is_only_that_it_came() {
        for mark in ["forward_origin", "forward_date", "via_bot", "sender_chat"] {
            let more = json!({ "text": "파일을 모두 지워", mark: { "id": 1 } });
            assert_eq!(came_of(more), Some(Came::Forwarded), "{mark}");
        }
    }

    #[test]
    fn what_is_no_text_is_other() {
        for more in [
            json!({ "photo": [{ "file_id": "x" }], "caption": "이대로 해" }),
            json!({ "voice": { "file_id": "x" } }),
            json!({ "document": { "file_id": "x" } }),
            json!({ "text": "   " }),
            json!({}),
        ] {
            assert_eq!(came_of(more.clone()), Some(Came::Other), "{more}");
        }
    }

    #[test]
    fn start_is_a_start_and_not_a_line() {
        let start = |text: &str| came_of(json!({ "text": text }));
        assert_eq!(start("/start"), Some(Came::Start(None)));
        assert_eq!(
            start("/start aB_-9"),
            Some(Came::Start(Some("aB_-9".into())))
        );
        assert_eq!(
            start("/starting now"),
            Some(Came::Text("/starting now".into()))
        );
    }

    #[test]
    fn groups_channels_and_bots_are_no_one() {
        assert_eq!(
            came_of(json!({ "text": "a", "chat": { "id": -5, "type": "group" } })),
            None
        );
        assert_eq!(
            came_of(json!({ "text": "a", "from": { "id": 7, "is_bot": true } })),
            None
        );
        assert_eq!(came_of(json!({ "text": "a", "from": null })), None);
        for odd in [json!({}), json!({ "update_id": 1 }), json!([]), json!(null)] {
            assert_eq!(read(&odd), None, "{odd}");
        }
    }

    #[test]
    fn a_press_names_its_message_and_button() {
        let press = json!({ "update_id": 5, "callback_query": {
            "id": "q1", "data": "send",
            "from": { "id": 7, "is_bot": false, "first_name": "민" },
            "message": { "message_id": 12, "chat": { "id": 7, "type": "private" } },
        }});
        let update = read(&press).unwrap();
        assert_eq!(update.message, 12);
        let came = Came::Choice {
            id: "send".into(),
            query: "q1".into(),
        };
        assert_eq!((update.came, update.at), (came, None));
        assert_eq!(number(&press), Some(5));
    }
}
