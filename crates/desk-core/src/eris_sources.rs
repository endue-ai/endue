//! Where what Eris read came from (#1500). As a read's answer comes back for a call of the desk's
//! turn, the core gives each item it holds a `cite`: a short `label` a person reads ("Mail · Kim ·
//! 2026-12-14", "budget.xlsx") and a `ref` the desk can find it by again ("mail:101",
//! "file:~/Documents/budget.xlsx"). The turn keeps every ref its reads gave, and the files the
//! person attached to it, so her brief cites only what the task read (`eris_brief.rs`). A ref may
//! name a place after `#` ("file:~/Documents/budget.xlsx#Budget!D4", a page, a sheet's cell).
//! The key is `cite` because an item's `source` already names its connector and instance; the
//! desk's own scripts' `source` ref (ADR 0765) becomes the cite's ref.

use std::collections::{BTreeMap, HashMap};
use std::path::Path;
use std::sync::{Mutex, PoisonError};

use desk_bridge::CmdAnswerParams;
use serde_json::{Map, Value, json};

use crate::handler::Core;

/// The most turns whose refs are kept, and refs one turn keeps.
const KEPT: usize = 64;
const REFS: usize = 2_000;
/// The longest part of a label, in characters.
const PART: usize = 40;
/// The longest place after `#`.
const PLACE: usize = 60;

/// How one read command's answer is cited.
struct Read {
    command: &'static str,
    /// The ref's kind, before `:`.
    kind: &'static str,
    /// The label's first part: the app the read is from; empty for a file, named by itself.
    app: &'static str,
    /// Where its items are: the array under this key, or the answer itself.
    items: Option<&'static str>,
    /// The item's field its ref is made of.
    id: &'static str,
    /// The label's parts after the app: of each group, the first field the item has.
    parts: &'static [&'static [&'static str]],
}

const WHO: &[&str] = &["from", "sender"];
const DAY: &[&str] = &["date", "receivedAt"];
const MAIL: &[&[&str]] = &[WHO, DAY];
const NOTE: &[&[&str]] = &[&["name"]];

const READS: &[Read] = &[
    mail("desk.apple-mail.find", "mail", Some("messages")),
    mail("desk.apple-mail.read", "mail", None),
    mail("endue.mail.latest", "endue.mail", Some("messages")),
    mail("endue.mail.find", "endue.mail", Some("messages")),
    mail("endue.mail.read", "endue.mail", None),
    notes("desk.apple-notes.find", Some("notes")),
    notes("desk.apple-notes.read", None),
    Read {
        command: "desk.safari.read",
        kind: "safari",
        app: "Safari",
        items: None,
        id: "url",
        parts: &[&["title"]],
    },
    Read {
        command: crate::computer::PAGE_READ,
        kind: "page",
        app: "Web",
        items: None,
        id: "url",
        parts: &[&["title"]],
    },
    Read {
        command: "desk.reminders.find",
        kind: "reminders",
        app: "Reminders",
        items: Some("reminders"),
        id: "id",
        parts: &[&["listTitle"], &["title"]],
    },
    Read {
        command: "desk.contacts.find",
        kind: "contacts",
        app: "Contacts",
        items: Some("people"),
        id: "id",
        parts: &[&["name"]],
    },
    Read {
        command: "endue.calendar.events",
        kind: "endue.calendar",
        app: "Calendar",
        items: Some("items"),
        id: "id",
        parts: &[&["title"], &["start"]],
    },
    file("endue.explorer.read"),
    file("desk.documents.text"),
];

const fn mail(command: &'static str, kind: &'static str, items: Option<&'static str>) -> Read {
    Read {
        command,
        kind,
        app: "Mail",
        items,
        id: "id",
        parts: MAIL,
    }
}

const fn notes(command: &'static str, items: Option<&'static str>) -> Read {
    Read {
        command,
        kind: "notes",
        app: "Notes",
        items,
        id: "id",
        parts: NOTE,
    }
}

const fn file(command: &'static str) -> Read {
    Read {
        command,
        kind: "file",
        app: "",
        items: None,
        id: "path",
        parts: &[],
    }
}

/// Every turn's refs and their labels.
#[derive(Default)]
pub(crate) struct Cites(Mutex<HashMap<String, BTreeMap<String, String>>>);

impl Cites {
    fn saw(&self, turn: &str, cited: Vec<(String, String)>) {
        if cited.is_empty() {
            return;
        }
        let mut kept = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        if kept.len() >= KEPT && !kept.contains_key(turn) {
            kept.clear();
        }
        let refs = kept.entry(turn.to_owned()).or_default();
        for (reference, label) in cited {
            if refs.len() < REFS || refs.contains_key(&reference) {
                refs.insert(reference, label);
            }
        }
    }

    fn label(&self, turn: &str, reference: &str) -> Option<String> {
        let kept = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        kept.get(turn)?.get(reference).cloned()
    }

    /// Turn `turn` ended: its refs go.
    pub(crate) fn ended(&self, turn: &str) {
        let mut kept = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        kept.remove(turn);
    }
}

impl Core {
    /// A provider's answer to `command` (cmd.answer): what it showed is kept for the step of the
    /// turn `turn` it is part of (ADR 0760), and a read's items get their cites, which the turn
    /// keeps.
    pub(crate) fn keep_answer(
        &self,
        turn: Option<&str>,
        command: &str,
        params: &mut CmdAnswerParams,
    ) {
        self.answers_shown.keep(turn, params);
        let Some(result) = params.result.as_mut() else {
            return;
        };
        let cited = cite(self.home(), command, result);
        if let Some(turn) = turn {
            self.cites.saw(turn, cited);
        }
    }

    /// The files the person attached to turn `turn` are its to cite, as `file:<path>`.
    pub(crate) fn cite_attached(&self, turn: &str, paths: &[String]) {
        let cited = paths.iter().map(|path| file_cite(self.home(), path));
        self.cites.saw(turn, cited.collect());
    }

    /// The label `reference` cites with, when a read of turn `turn` gave it: with its place after
    /// `#`, when it names one, after the label of what it is in.
    pub(crate) fn cited(&self, turn: &str, reference: &str) -> Option<String> {
        let (base, place) = match reference.split_once('#') {
            Some((base, place)) => (base, Some(place.trim())),
            None => (reference, None),
        };
        let label = self.cites.label(turn, &canonical(self.home(), base))?;
        match place {
            None => Some(label),
            Some(place) if !place.is_empty() && place.chars().count() <= PLACE => {
                Some(format!("{label} · {place}"))
            }
            Some(_) => None,
        }
    }
}

/// Give each item of `command`'s answer its cite: the refs and labels given.
pub(crate) fn cite(home: &Path, command: &str, result: &mut Value) -> Vec<(String, String)> {
    let Some(read) = READS.iter().find(|r| r.command == command) else {
        return Vec::new();
    };
    let items: Vec<&mut Map<String, Value>> = match read.items {
        Some(key) => match result.get_mut(key).and_then(Value::as_array_mut) {
            Some(items) => items.iter_mut().filter_map(Value::as_object_mut).collect(),
            None => Vec::new(),
        },
        None => result.as_object_mut().into_iter().collect(),
    };
    let mut cited = Vec::new();
    for item in items {
        if matches!(item.get("source"), Some(Value::String(_) | Value::Null)) {
            item.remove("source");
        }
        let Some((reference, label)) = item_cite(home, read, item) else {
            continue;
        };
        item.insert(
            "cite".to_owned(),
            json!({ "label": label, "ref": reference }),
        );
        cited.push((reference, label));
    }
    cited
}

fn item_cite(home: &Path, read: &Read, item: &Map<String, Value>) -> Option<(String, String)> {
    let id = match item.get(read.id)? {
        Value::String(id) if !id.trim().is_empty() => id.trim().to_owned(),
        Value::Number(id) => id.to_string(),
        _ => return None,
    };
    if read.kind == "file" {
        return Some(file_cite(home, &id));
    }
    let mut label = vec![read.app.to_owned()];
    for group in read.parts {
        let found = group.iter().find_map(|field| {
            let text = item.get(*field)?.as_str()?.trim();
            (!text.is_empty()).then(|| shown(field, text))
        });
        label.extend(found);
    }
    Some((format!("{}:{id}", read.kind), label.join(" · ")))
}

/// A part of a label: a sender without their address, a mail's time as its day, the minute an
/// event starts, anything else cut to `PART` characters.
fn shown(field: &str, text: &str) -> String {
    let stamp = |at: usize| text.len() >= at && text.is_char_boundary(at);
    if stamp(10) && text.as_bytes()[4] == b'-' {
        if field == "start" && stamp(16) && text.as_bytes()[10] == b'T' {
            return format!("{} {}", &text[..10], &text[11..16]);
        }
        if DAY.contains(&field) {
            return text[..10].to_owned();
        }
    }
    let name = match text.split_once('<') {
        Some((name, _)) if WHO.contains(&field) && !name.trim().is_empty() => name.trim(),
        _ => text,
    };
    let name = name.trim_matches('"');
    let mut cut: String = name.chars().take(PART).collect();
    if name.chars().count() > PART {
        cut.push('…');
    }
    cut
}

/// A file's ref and label: `file:` and its path, `~` for the home folder; its name.
fn file_cite(home: &Path, path: &str) -> (String, String) {
    let reference = canonical(home, &format!("file:{path}"));
    let name = reference
        .rsplit('/')
        .next()
        .unwrap_or(&reference)
        .to_owned();
    (reference, name)
}

/// A ref as the turn keeps it: a file's path with `..` and `.` gone and `~` for the home folder.
fn canonical(home: &Path, reference: &str) -> String {
    let Some(path) = reference.strip_prefix("file:") else {
        return reference.to_owned();
    };
    let path = crate::paths::normalize(path).unwrap_or_else(|| path.to_owned());
    let home = home.to_string_lossy();
    match path.strip_prefix(home.as_ref()) {
        Some(rest) if rest.starts_with('/') => format!("file:~{rest}"),
        _ => format!("file:{path}"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mail_notes_and_files_are_cited_with_a_label_and_a_ref() {
        let home = Path::new("/home/someone");
        let mut found = json!({ "messages": [
            { "id": 101, "from": "Kim Lee <kim@example.com>", "date": "2026-12-14T09:12:00.000Z",
              "subject": "Q4", "source": "mail:101" },
            { "subject": "no id" }] });
        let cited = cite(home, "desk.apple-mail.find", &mut found);
        assert_eq!(
            cited,
            [(
                "mail:101".to_owned(),
                "Mail · Kim Lee · 2026-12-14".to_owned()
            )]
        );
        assert_eq!(found["messages"][0]["cite"]["ref"], "mail:101");
        assert!(found["messages"][0].get("source").is_none());
        assert!(found["messages"][1].get("cite").is_none());

        let mut events = json!({ "items": [
            { "id": "ev-1", "title": "Investor meeting", "start": "2026-12-16T10:00:00+09:00",
              "source": { "connector": "desk.calendar", "instance": "default" } }] });
        let cited = cite(home, "endue.calendar.events", &mut events);
        let label = "Calendar · Investor meeting · 2026-12-16 10:00";
        assert_eq!(
            cited,
            [("endue.calendar:ev-1".to_owned(), label.to_owned())]
        );
        assert_eq!(events["items"][0]["source"]["connector"], "desk.calendar");

        let mut page =
            json!({ "title": "견적서", "url": "https://docs.example/quote", "text": "" });
        let cited = cite(home, "endue.computer.page", &mut page);
        let reference = "page:https://docs.example/quote".to_owned();
        assert_eq!(cited, [(reference, "Web · 견적서".to_owned())]);
        // An app's own page has no address to find it by again.
        let mut app = json!({ "title": "회의록", "text": "" });
        assert!(cite(home, "endue.computer.page", &mut app).is_empty());

        let mut read = json!({ "path": "/home/someone/Documents/../Documents/budget.xlsx" });
        let cited = cite(home, "desk.documents.text", &mut read);
        let file = (
            "file:~/Documents/budget.xlsx".to_owned(),
            "budget.xlsx".to_owned(),
        );
        assert_eq!(cited, [file]);
        assert!(cite(home, "desk.windows.list", &mut json!({ "id": 1 })).is_empty());
    }
}
