//! Acceptance tests of #1498 (ADR 0765): the desk's scripts for Mail, Notes and Safari's pages, run
//! in Node against fake apps (`tests/scripting/harness.mjs`), skipped where Node is not installed.
//! A read answers what it found, newest first and within its limits, each item naming its source,
//! and changes nothing in the app: no message is marked read. A write makes only what it says: a
//! note, or a message opened in Mail that is never sent; the scripts that send one or save its
//! files are in `scripting_mail.rs`.

#[path = "scripting/node.rs"]
mod node;

use std::collections::BTreeSet;

use desk_sys::ErrorCode;
use desk_sys::scripting::{
    App, MAIL_DRAFT, MAIL_FIND, MAIL_READ, NOTES_ADD, NOTES_FIND, NOTES_READ, SAFARI_READ, SCRIPTS,
};
use node::{in_node, in_node_calls};
use serde_json::{Value, json};

fn message(id: u64, subject: &str, sender: &str, date: &str, read: bool) -> Value {
    json!({
        "id": id, "subject": subject, "sender": sender, "dateReceived": { "$date": date },
        "readStatus": read, "content": format!("Body of {subject}"),
        "toRecipients": [{ "name": "Dana", "address": "dana@example.com" },
                         { "name": "", "address": "team@example.com" }],
        "ccRecipients": [], "mailAttachments": [{ "name": "invoice.pdf" }]
    })
}

fn mail() -> Value {
    let inbox = json!([
        message(
            101,
            "Invoice 12",
            "Mina <mina@ledger.example>",
            "2026-12-15T09:00:00Z",
            false
        ),
        message(
            102,
            "Lunch?",
            "Jun <jun@example.com>",
            "2026-12-14T12:00:00Z",
            true
        ),
        message(
            103,
            "Board deck",
            "Mina <mina@ledger.example>",
            "2026-12-15T11:30:00Z",
            true
        ),
    ]);
    let receipts = json!({ "name": "Receipts", "account": { "name": "iCloud" },
        "messages": [message(201, "Receipt", "Shop <shop@example.com>", "2026-12-01T08:00:00Z", true)] });
    json!({ "com.apple.mail": {
        "running": true,
        "$classes": { "OutgoingMessage": { "toRecipients": [], "ccRecipients": [] }, "Recipient": {} },
        "outgoingMessages": [],
        "inbox": { "name": "Inbox", "messages": inbox },
        "mailboxes": [],
        "accounts": [{ "name": "iCloud", "mailboxes": [receipts] }]
    } })
}

fn ids(answer: &Value, list: &str) -> Vec<Value> {
    answer[list]
        .as_array()
        .unwrap()
        .iter()
        .map(|m| m["id"].clone())
        .collect()
}

#[test]
fn every_script_has_its_own_name_and_reads_unless_it_says() {
    let names: BTreeSet<&str> = SCRIPTS.iter().map(|s| s.id).collect();
    assert_eq!(names.len(), SCRIPTS.len());
    let writes: Vec<&str> = SCRIPTS.iter().filter(|s| s.writes).map(|s| s.id).collect();
    assert_eq!(
        writes,
        ["mail.draft", "mail.send", "mail.save", "notes.add"]
    );
    for script in SCRIPTS {
        assert!(
            script.source().contains("function main(params)"),
            "{}",
            script.id
        );
    }
    assert_eq!(MAIL_FIND.app, App::Mail);
    assert_eq!(NOTES_ADD.app, App::Notes);
    assert_eq!(SAFARI_READ.app, App::Safari);
}

#[test]
fn mail_finds_the_newest_messages_and_marks_none_read() {
    let Some(all) = in_node(&MAIL_FIND, mail(), json!({})) else {
        return;
    };
    let all = all.unwrap();
    assert_eq!(ids(&all, "messages"), [json!(103), json!(101), json!(102)]);
    assert_eq!(
        all["messages"][1],
        json!({ "id": 101, "subject": "Invoice 12", "from": "Mina <mina@ledger.example>",
            "date": "2026-12-15T09:00:00.000Z", "unread": true, "mailbox": null, "account": null,
            "source": "mail:101" })
    );
    assert_eq!(all["more"], 0);

    let find = |params: Value| in_node(&MAIL_FIND, mail(), params).unwrap().unwrap();
    assert_eq!(
        ids(&find(json!({ "unread": true })), "messages"),
        [json!(101)]
    );
    let mina = find(json!({ "text": "MINA" }));
    assert_eq!(
        ids(&mina, "messages"),
        [json!(103), json!(101)],
        "sender, any case"
    );
    assert_eq!(
        ids(&find(json!({ "text": "lunch" })), "messages"),
        [json!(102)]
    );
    let since = find(json!({ "since": "2026-12-15T00:00:00+09:00", "sender": "mina" }));
    assert_eq!(ids(&since, "messages"), [json!(103), json!(101)]);
    let one = find(json!({ "limit": 1 }));
    assert_eq!(ids(&one, "messages"), [json!(103)]);
    assert_eq!(one["more"], 2);

    let receipts = find(json!({ "mailbox": "Receipts" }));
    assert_eq!(receipts["messages"][0]["mailbox"], "Receipts");
    assert_eq!(receipts["messages"][0]["account"], "iCloud");
    let missing = in_node(&MAIL_FIND, mail(), json!({ "mailbox": "Nowhere" })).unwrap();
    assert_eq!(missing.unwrap_err().code, ErrorCode::NotFound);
    let bad = in_node(&MAIL_FIND, mail(), json!({ "since": "yesterday-ish" })).unwrap();
    assert_eq!(bad.unwrap_err().code, ErrorCode::InvalidParams);
}

#[test]
fn mail_reads_one_message_and_leaves_it_unread() {
    let Some(read) = in_node(&MAIL_READ, mail(), json!({ "id": 101 })) else {
        return;
    };
    let read = read.unwrap();
    assert_eq!(read["subject"], "Invoice 12");
    assert_eq!(
        read["to"],
        json!(["Dana <dana@example.com>", "team@example.com"])
    );
    assert_eq!(read["cc"], json!([]));
    assert_eq!(read["text"], "Body of Invoice 12");
    assert_eq!(read["cut"], false);
    assert_eq!(read["attachments"], json!(["invoice.pdf"]));
    assert_eq!(read["unread"], true, "still unread");
    assert_eq!(read["source"], "mail:101");

    let mut long = mail();
    long["com.apple.mail"]["inbox"]["messages"][0]["content"] = json!("가".repeat(25_000));
    let cut = in_node(&MAIL_READ, long, json!({ "id": 101 }))
        .unwrap()
        .unwrap();
    assert_eq!(cut["text"].as_str().unwrap().chars().count(), 20_000);
    assert_eq!(cut["cut"], true);

    let there = json!({ "id": 201, "mailbox": "Receipts" });
    let receipt = in_node(&MAIL_READ, mail(), there).unwrap().unwrap();
    assert_eq!(receipt["subject"], "Receipt");
    let gone = in_node(&MAIL_READ, mail(), json!({ "id": 999 })).unwrap();
    assert_eq!(gone.unwrap_err().code, ErrorCode::NotFound);
    let bad = in_node(&MAIL_READ, mail(), json!({ "id": "first" })).unwrap();
    assert_eq!(bad.unwrap_err().code, ErrorCode::InvalidParams);
}

#[test]
fn a_draft_opens_in_mail_and_is_never_sent() {
    let params = json!({ "to": ["mina@ledger.example"], "cc": ["jun@example.com"],
        "subject": "Re: Invoice 12", "body": "Paid today.\nThanks" });
    let Some((answer, calls)) = in_node_calls(&MAIL_DRAFT, mail(), params) else {
        return;
    };
    assert_eq!(
        answer.unwrap(),
        json!({ "opened": true, "sent": false, "to": ["mina@ledger.example"],
            "cc": ["jun@example.com"], "subject": "Re: Invoice 12" })
    );
    let made: Vec<(&str, &Value)> = calls
        .iter()
        .map(|c| (c["path"].as_str().unwrap(), &c["properties"]))
        .collect();
    assert_eq!(made.len(), 3, "{calls:?}");
    assert_eq!(made[0].0, "com.apple.mail.outgoingMessages.push");
    assert_eq!(made[0].1["subject"], "Re: Invoice 12");
    assert_eq!(made[0].1["content"], "Paid today.\nThanks");
    assert_eq!(made[0].1["visible"], true, "opened for the person");
    assert_eq!(made[1].0, "new OutgoingMessage.toRecipients.push");
    assert_eq!(made[1].1["address"], "mina@ledger.example");
    assert_eq!(made[2].0, "new OutgoingMessage.ccRecipients.push");
    assert!(
        !calls
            .iter()
            .any(|c| c["path"].as_str().unwrap().ends_with(".send")),
        "never sent: {calls:?}"
    );

    let bad = json!({ "to": ["mina at ledger"], "subject": "x" });
    let (refused, calls) = in_node_calls(&MAIL_DRAFT, mail(), bad).unwrap();
    assert_eq!(refused.unwrap_err().code, ErrorCode::InvalidParams);
    assert!(calls.is_empty(), "nothing made: {calls:?}");
    let (nobody, _) = in_node_calls(&MAIL_DRAFT, mail(), json!({ "to": [] })).unwrap();
    assert_eq!(nobody.unwrap_err().code, ErrorCode::InvalidParams);
}

fn note(id: &str, name: &str, text: Value, changed: &str) -> Value {
    json!({ "id": id, "name": name, "plaintext": text, "body": "<div><h1>Plan</h1></div><div>Ship &amp; tell</div>",
        "modificationDate": { "$date": changed }, "creationDate": { "$date": "2026-11-01T00:00:00Z" },
        "container": { "name": "Work" } })
}

fn notes() -> Value {
    let all = json!([
        note(
            "n1",
            "Meeting notes",
            json!("Meeting notes\nBudget is 12k"),
            "2026-12-10T10:00:00Z"
        ),
        note(
            "n2",
            "Groceries",
            json!("Groceries\nmilk"),
            "2026-12-14T10:00:00Z"
        ),
        note(
            "n3",
            "Plan",
            json!({ "$error": -1728 }),
            "2026-12-12T10:00:00Z"
        ),
    ]);
    json!({ "com.apple.Notes": {
        "running": true,
        "$classes": { "Note": {} },
        "notes": all.clone(),
        "folders": [{ "name": "Work", "notes": [all[0].clone(), all[2].clone()] }],
        "defaultAccount": { "defaultFolder": { "name": "Notes", "notes": [] } }
    } })
}

#[test]
fn notes_are_found_by_title_or_text_and_read_as_text() {
    let Some(all) = in_node(&NOTES_FIND, notes(), json!({})) else {
        return;
    };
    let all = all.unwrap();
    assert_eq!(ids(&all, "notes"), [json!("n2"), json!("n3"), json!("n1")]);
    assert_eq!(all["notes"][2]["snippet"], "Meeting notes Budget is 12k");
    assert_eq!(all["notes"][2]["folder"], "Work");
    assert_eq!(all["notes"][2]["source"], "notes:n1");
    let find = |params: Value| in_node(&NOTES_FIND, notes(), params).unwrap().unwrap();
    assert_eq!(
        ids(&find(json!({ "text": "budget" })), "notes"),
        [json!("n1")]
    );
    let work = find(json!({ "folder": "Work", "limit": 1 }));
    assert_eq!(ids(&work, "notes"), [json!("n3")]);
    assert_eq!(work["more"], 1);

    let read = in_node(&NOTES_READ, notes(), json!({ "id": "n1" }))
        .unwrap()
        .unwrap();
    assert_eq!(read["text"], "Meeting notes\nBudget is 12k");
    assert_eq!(read["folder"], "Work");
    assert_eq!(read["created"], "2026-11-01T00:00:00.000Z");
    // Without Notes' plain text, the HTML body's text.
    let html = in_node(&NOTES_READ, notes(), json!({ "id": "n3" }))
        .unwrap()
        .unwrap();
    assert_eq!(html["text"], "Plan\nShip & tell");
    let gone = in_node(&NOTES_READ, notes(), json!({ "id": "n9" })).unwrap();
    assert_eq!(gone.unwrap_err().code, ErrorCode::NotFound);
}

#[test]
fn a_note_is_added_with_its_title_as_the_first_line() {
    let params = json!({ "title": "Meeting <summary>", "body": "Budget: 12k\n\nNext: Friday" });
    let Some((answer, calls)) = in_node_calls(&NOTES_ADD, notes(), params) else {
        return;
    };
    let answer = answer.unwrap();
    assert_eq!(answer["added"], true);
    assert_eq!(answer["folder"], "Notes", "the default folder");
    assert_eq!(answer["source"], "notes:new-1");
    assert_eq!(calls.len(), 1, "{calls:?}");
    assert_eq!(
        calls[0]["path"],
        "com.apple.Notes.defaultAccount.defaultFolder.notes.push"
    );
    assert_eq!(
        calls[0]["properties"]["body"],
        "<div><h1>Meeting &lt;summary&gt;</h1></div><div>Budget: 12k</div><div><br></div><div>Next: Friday</div>"
    );

    let there = json!({ "title": "Plan", "folder": "Work" });
    let (added, calls) = in_node_calls(&NOTES_ADD, notes(), there).unwrap();
    assert_eq!(added.unwrap()["folder"], "Work");
    assert_eq!(
        calls[0]["path"],
        "com.apple.Notes.folders.byName.notes.push"
    );
    let nowhere = json!({ "title": "Plan", "folder": "Nowhere" });
    let (refused, calls) = in_node_calls(&NOTES_ADD, notes(), nowhere).unwrap();
    assert_eq!(refused.unwrap_err().code, ErrorCode::NotFound);
    assert!(calls.is_empty());
    let (untitled, _) = in_node_calls(&NOTES_ADD, notes(), json!({ "title": " " })).unwrap();
    assert_eq!(untitled.unwrap_err().code, ErrorCode::InvalidParams);
}

fn safari() -> Value {
    let tab = |index: u64, name: &str, url: &str, text: &str| json!({ "index": index, "name": name, "url": url, "text": text });
    json!({ "com.apple.Safari": { "running": true, "windows": [
        { "tabs": [tab(1, "News", "https://news.example", "Headline"),
                   tab(2, "Docs", "https://docs.example", "How to ship")],
          "currentTab": tab(2, "Docs", "https://docs.example", "How to ship") },
        { "tabs": [tab(1, "Shop", "https://shop.example", "Cart")],
          "currentTab": tab(1, "Shop", "https://shop.example", "Cart") }
    ] } })
}

#[test]
fn safari_reads_the_front_tab_or_the_one_named() {
    let Some(front) = in_node(&SAFARI_READ, safari(), json!({})) else {
        return;
    };
    assert_eq!(
        front.unwrap(),
        json!({ "window": 1, "tab": 2, "title": "Docs", "url": "https://docs.example",
            "text": "How to ship", "cut": false, "source": "safari:https://docs.example" })
    );
    let named = in_node(&SAFARI_READ, safari(), json!({ "window": 1, "tab": 1 }));
    assert_eq!(named.unwrap().unwrap()["text"], "Headline");
    let second = in_node(&SAFARI_READ, safari(), json!({ "window": 2 }));
    assert_eq!(second.unwrap().unwrap()["title"], "Shop");
    let none = in_node(&SAFARI_READ, safari(), json!({ "window": 3 })).unwrap();
    assert_eq!(none.unwrap_err().code, ErrorCode::NotFound);
    let no_tab = in_node(&SAFARI_READ, safari(), json!({ "window": 2, "tab": 4 })).unwrap();
    assert_eq!(no_tab.unwrap_err().code, ErrorCode::NotFound);
}

#[test]
fn a_closed_app_is_never_opened_to_read_or_write() {
    for (script, bundle, name) in [
        (&MAIL_FIND, "com.apple.mail", "Mail"),
        (&MAIL_DRAFT, "com.apple.mail", "Mail"),
        (&NOTES_FIND, "com.apple.Notes", "Notes"),
        (&NOTES_ADD, "com.apple.Notes", "Notes"),
        (&SAFARI_READ, "com.apple.Safari", "Safari"),
    ] {
        let mut closed = json!({});
        closed[bundle] = json!({ "running": false });
        let params = json!({ "to": ["a@example.com"], "title": "x" });
        let Some((answer, calls)) = in_node_calls(script, closed, params) else {
            return;
        };
        let error = answer.unwrap_err();
        assert_eq!(error.code, ErrorCode::NotFound, "{}", script.id);
        assert_eq!(error.message, format!("{name} is not open"));
        assert!(calls.is_empty());
    }
}
