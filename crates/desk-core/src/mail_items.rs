//! The built-in connector `desk.apple-mail`'s items (ADR 0818): what the desk's script reads from
//! the Mac's Mail (desk-sys `MAIL_INBOX`) as `message` items (specs/item/v0), in the inbox, with a
//! `message:` link back to Mail. A message keeps the text an earlier sync read once it falls out of
//! the newest the script reads in full.

use std::collections::BTreeMap;

use serde_json::{Map, Value, json};

use crate::calendar_items::source;

pub(crate) const APPLE_MAIL: &str = "desk.apple-mail";
/// What a sync asks the script for: the last 30 days, at most 60 messages, 25 of them whole.
pub(crate) const DAYS: u64 = 30;
pub(crate) const LIMIT: u64 = 60;
pub(crate) const BODIES: u64 = 25;

/// What a message read whole brings that a list row does not.
const WHOLE: [&str; 3] = ["body", "to", "snippet"];

/// The items of the script's answer, without `updatedAt`, by id.
pub(crate) fn items(answer: &Value) -> Result<BTreeMap<String, Value>, String> {
    let messages = answer["messages"]
        .as_array()
        .ok_or("Mail answered no messages")?;
    Ok(messages
        .iter()
        .filter_map(item)
        .map(|item| (item["id"].as_str().unwrap_or_default().to_owned(), item))
        .collect())
}

/// Each fresh item that came without its text keeps what `existing` read before.
pub(crate) fn keep_read(existing: &BTreeMap<String, Value>, fresh: &mut BTreeMap<String, Value>) {
    for (id, item) in fresh.iter_mut() {
        let Some(before) = existing.get(id) else {
            continue;
        };
        if item.get("body").is_some() || before.get("body").is_none() {
            continue;
        }
        for key in WHOLE {
            if let Some(value) = before.get(key) {
                item[key] = value.clone();
            }
        }
        for key in ["cc", "account", "cut"] {
            if let Some(value) = before["raw"].get(key) {
                item["raw"][key] = value.clone();
            }
        }
    }
}

/// One message, or none when Mail gave no id or no date.
fn item(message: &Value) -> Option<Value> {
    let id = match &message["id"] {
        Value::Number(n) => n.to_string(),
        Value::String(s) if !s.is_empty() => s.clone(),
        _ => return None,
    };
    let received = message["date"].as_str()?;
    let mut raw = Map::new();
    raw.insert("mailbox".into(), json!("inbox"));
    raw.insert("flagged".into(), json!(message["flagged"] == true));
    let header = message["messageId"]
        .as_str()
        .map(bare)
        .filter(|h| !h.is_empty());
    if let Some(header) = header {
        raw.insert("messageId".into(), json!(header));
    }
    let mut item = json!({
        "id": id, "source": source(APPLE_MAIL), "kind": "message",
        "title": message["subject"].as_str().unwrap_or_default(),
        "from": person(message["from"].as_str().unwrap_or_default())
            .unwrap_or_else(|| json!({ "name": "?" })),
        "receivedAt": received,
        "unread": message["unread"] == true,
        "raw": raw,
    });
    if let Some(header) = header {
        item["deepLink"] = json!(format!("message://%3C{}%3E", encoded(header)));
    }
    if let Some(text) = message["text"].as_str() {
        item["body"] = json!(text);
        let first = text.lines().map(str::trim).find(|l| !l.is_empty());
        item["snippet"] = json!(
            first
                .unwrap_or_default()
                .chars()
                .take(140)
                .collect::<String>()
        );
        item["to"] = json!(people(&message["to"]));
        item["raw"]["cc"] = json!(people(&message["cc"]));
        item["raw"]["cut"] = json!(message["cut"] == true);
        if let Some(account) = message["account"].as_str() {
            item["raw"]["account"] = json!(account);
        }
    }
    Some(item)
}

/// `Name <address>`, `address` or a name alone, as a person; none when empty.
pub(crate) fn person(text: &str) -> Option<Value> {
    let text = text.trim();
    let (name, email) = match (text.rfind('<'), text.ends_with('>')) {
        (Some(open), true) => (text[..open].trim(), &text[open + 1..text.len() - 1]),
        _ if is_email(text) => ("", text),
        _ => (text, ""),
    };
    let name = name.trim_matches('"').trim();
    let mut person = Map::new();
    if !name.is_empty() {
        person.insert("name".into(), json!(name));
    }
    if is_email(email) {
        person.insert("email".into(), json!(email));
    }
    (!person.is_empty()).then_some(Value::Object(person))
}

fn people(list: &Value) -> Vec<Value> {
    let list = list.as_array().map(Vec::as_slice).unwrap_or_default();
    list.iter()
        .filter_map(|p| person(p.as_str().unwrap_or_default()))
        .collect()
}

/// An address as specs/item/v0 takes it: no space, one `@` with something on each side.
fn is_email(text: &str) -> bool {
    let mut parts = text.split('@');
    let (Some(local), Some(domain), None) = (parts.next(), parts.next(), parts.next()) else {
        return false;
    };
    !local.is_empty() && !domain.is_empty() && !text.contains(char::is_whitespace)
}

/// A Message-ID without its angle brackets.
fn bare(header: &str) -> &str {
    header.trim().trim_start_matches('<').trim_end_matches('>')
}

/// A Message-ID as a `message:` URL holds it: anything but letters, digits and `-._~@` escaped.
fn encoded(header: &str) -> String {
    let mut out = String::new();
    for byte in header.bytes() {
        if byte.is_ascii_alphanumeric() || b"-._~@".contains(&byte) {
            out.push(byte as char);
        } else {
            out.push_str(&format!("%{byte:02X}"));
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_sender_reads_as_a_person() {
        assert_eq!(
            person("Mina Park <mina@ledger.example>"),
            Some(json!({ "name": "Mina Park", "email": "mina@ledger.example" }))
        );
        assert_eq!(
            person("\"Jun\" <jun@example.com>"),
            Some(json!({ "name": "Jun", "email": "jun@example.com" }))
        );
        assert_eq!(
            person("jun@example.com"),
            Some(json!({ "email": "jun@example.com" }))
        );
        assert_eq!(person("Bank"), Some(json!({ "name": "Bank" })));
        assert_eq!(person("  "), None);
    }

    #[test]
    fn a_message_is_an_item_with_its_way_back_to_mail() {
        let answer = json!({ "messages": [
            { "id": 7, "subject": "Contract", "from": "Mina <mina@ledger.example>",
              "date": "2026-12-18T01:00:00.000Z", "unread": true, "flagged": true,
              "messageId": "<a b@ledger.example>", "text": "\n Hello there\nMore",
              "cut": false, "to": ["Dana <dana@example.com>"], "cc": ["team@example.com"],
              "account": "Work" },
            { "id": 8, "subject": "Lunch?", "from": "", "date": "2026-12-17T01:00:00.000Z",
              "unread": false, "flagged": false, "messageId": null },
            { "subject": "no id", "date": "2026-12-17T01:00:00.000Z" }
        ] });
        let items = items(&answer).unwrap();
        assert_eq!(items.len(), 2);
        let whole = &items["7"];
        assert_eq!(
            whole["source"],
            json!({ "connector": APPLE_MAIL, "instance": "default" })
        );
        assert_eq!(whole["deepLink"], "message://%3Ca%20b@ledger.example%3E");
        assert_eq!(whole["snippet"], "Hello there");
        assert_eq!(whole["raw"]["messageId"], "a b@ledger.example");
        assert_eq!(whole["raw"]["cc"], json!([{ "email": "team@example.com" }]));
        assert_eq!(whole["raw"]["account"], "Work");
        assert_eq!(
            whole["to"],
            json!([{ "name": "Dana", "email": "dana@example.com" }])
        );
        let row = &items["8"];
        assert_eq!(row["from"], json!({ "name": "?" }));
        assert!(row.get("body").is_none() && row.get("deepLink").is_none());
    }

    #[test]
    fn a_message_keeps_the_text_an_earlier_sync_read() {
        let read = json!({ "messages": [{ "id": 7, "subject": "Contract", "from": "Mina",
            "date": "2026-12-18T01:00:00.000Z", "unread": true, "text": "Hello", "to": [],
            "cc": [], "account": "Work" }] });
        let row = json!({ "messages": [{ "id": 7, "subject": "Contract", "from": "Mina",
            "date": "2026-12-18T01:00:00.000Z", "unread": false }] });
        let existing = items(&read).unwrap();
        let mut fresh = items(&row).unwrap();
        keep_read(&existing, &mut fresh);
        assert_eq!(fresh["7"]["body"], "Hello");
        assert_eq!(fresh["7"]["raw"]["account"], "Work");
        // What changed in Mail since still shows.
        assert_eq!(fresh["7"]["unread"], false);
    }
}
