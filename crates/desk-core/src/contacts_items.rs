//! The built-in connector `desk.contacts`'s items (ED-11, ADR 0482): each OS contact is a `person`
//! item (specs/item/v0) with its name, addresses, numbers and organisation. Its note, birthday and
//! photo come only when the person turned each on in the instance's settings: the note as `body`,
//! the birthday as `raw.birthday`, the photo as a `data:` URL in `raw.photo`.

use std::collections::BTreeMap;

use base64::Engine;
use desk_sys::contacts::{Contact, Fields};
use serde_json::{Map, Value, json};

use crate::calendar_items::source;

pub(crate) const CONTACTS: &str = "desk.contacts";

/// The three settings, each one extra field, all off.
pub(crate) const SETTINGS: [(&str, &str, &str); 3] = [
    (
        "notes",
        "Notes",
        "Bring each contact's note; Eris and the apps you let read contacts see it",
    ),
    ("birthdays", "Birthdays", "Bring each contact's birthday"),
    (
        "photos",
        "Photos",
        "Bring each contact's photo, as a small thumbnail",
    ),
];

/// The fields the instance's settings turn on.
pub(crate) fn fields(settings: &Map<String, Value>) -> Fields {
    let on = |key: &str| settings.get(key).and_then(Value::as_bool).unwrap_or(false);
    Fields {
        notes: on("notes"),
        birthdays: on("birthdays"),
        photos: on("photos"),
    }
}

/// The items the contacts make, without `updatedAt`, by id.
pub(crate) fn items(contacts: &[Contact]) -> BTreeMap<String, Value> {
    contacts
        .iter()
        .filter(|c| !c.id.is_empty())
        .map(|c| (c.id.clone(), person(c)))
        .collect()
}

fn person(contact: &Contact) -> Value {
    let mut item = json!({
        "id": contact.id, "source": source(CONTACTS), "kind": "person", "title": contact.name,
    });
    let present = |list: &[String]| -> Vec<String> {
        list.iter().filter(|s| !s.is_empty()).cloned().collect()
    };
    let (emails, phones) = (present(&contact.emails), present(&contact.phones));
    if !emails.is_empty() {
        item["emails"] = json!(emails);
    }
    if !phones.is_empty() {
        item["phones"] = json!(phones);
    }
    if let Some(org) = contact.org.as_ref().filter(|o| !o.is_empty()) {
        item["org"] = json!(org);
    }
    if let Some(note) = contact.note.as_ref().filter(|n| !n.is_empty()) {
        item["body"] = json!(note);
    }
    let mut raw = Map::new();
    if let Some(birthday) = &contact.birthday {
        raw.insert("birthday".into(), json!(birthday));
    }
    if let Some(photo) = contact.photo.as_ref().filter(|p| !p.is_empty()) {
        raw.insert("photo".into(), json!(data_url(photo)));
    }
    if !raw.is_empty() {
        item["raw"] = Value::Object(raw);
    }
    item
}

/// A thumbnail as a `data:` URL, PNG or JPEG by its first bytes.
fn data_url(bytes: &[u8]) -> String {
    let mime = if bytes.starts_with(b"\x89PNG") {
        "image/png"
    } else {
        "image/jpeg"
    };
    let encoded = base64::engine::general_purpose::STANDARD.encode(bytes);
    format!("data:{mime};base64,{encoded}")
}

/// Only the digits of a number, so that `+82 10-1234-5678` matches `01012345678`'s tail.
pub(crate) fn digits(text: &str) -> String {
    text.chars().filter(char::is_ascii_digit).collect()
}

/// How well a person item matches `text`, lower first; `None` when it does not.
pub(crate) fn rank(item: &Value, text: &str) -> Option<u8> {
    let needle = text.trim().to_lowercase();
    let name = item["title"].as_str().unwrap_or_default().to_lowercase();
    let strings = |key: &str| -> Vec<String> {
        let list = item[key].as_array().cloned().unwrap_or_default();
        list.iter()
            .filter_map(Value::as_str)
            .map(str::to_lowercase)
            .collect()
    };
    if name == needle {
        return Some(0);
    }
    if name.starts_with(&needle) {
        return Some(1);
    }
    if name.split_whitespace().any(|w| w.starts_with(&needle)) {
        return Some(2);
    }
    if name.contains(&needle) {
        return Some(3);
    }
    let org = item["org"].as_str().unwrap_or_default().to_lowercase();
    if !org.is_empty() && org.contains(&needle) {
        return Some(4);
    }
    if strings("emails").iter().any(|e| e.contains(&needle)) {
        return Some(5);
    }
    let wanted = digits(&needle);
    let number = |p: &String| {
        let have = digits(p);
        // A local number (010...) and its international form (+82 10...) share their tail.
        let tail = |s: &str| s.trim_start_matches('0').to_owned();
        wanted.len() >= 4 && (have.contains(&wanted) || have.ends_with(&tail(&wanted)))
    };
    strings("phones").iter().any(number).then_some(6)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn numbers_match_in_any_format() {
        let item = json!({ "title": "Ada Kim", "phones": ["+82 10-1234-5678"] });
        assert_eq!(rank(&item, "010 1234 5678"), Some(6));
        assert_eq!(rank(&item, "1234-5678"), Some(6));
        assert_eq!(rank(&item, "999"), None);
    }

    #[test]
    fn names_rank_before_addresses() {
        let item = json!({ "title": "Ada Kim", "emails": ["ada@example.com"], "org": "Ledger" });
        assert_eq!(rank(&item, "ada kim"), Some(0));
        assert_eq!(rank(&item, "Ad"), Some(1));
        assert_eq!(rank(&item, "kim"), Some(2));
        assert_eq!(rank(&item, "ledg"), Some(4));
        assert_eq!(rank(&item, "example.com"), Some(5));
    }
}
