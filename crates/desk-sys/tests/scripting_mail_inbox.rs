//! Acceptance tests of #1720 (ADR 0818): Mail's inbox for the built-in connector
//! `desk.apple-mail`, run in Node against a fake Mail (`tests/scripting/harness.mjs`), skipped
//! where Node is not installed. The newest messages of the last days come first, each with its
//! flag and Message-ID, the newest of them with recipients and text; nothing is marked read.

#[path = "scripting/node.rs"]
mod node;

use std::time::{SystemTime, UNIX_EPOCH};

use desk_sys::scripting::{App, MAIL_INBOX};
use node::in_node;
use serde_json::{Value, json};

/// RFC 3339 for `hours` ago, in UTC.
fn ago(hours: u64) -> String {
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_secs();
    let at = now - hours * 3600;
    let (days, secs) = (at / 86_400, at % 86_400);
    // Days since 1970-01-01 to a civil date (H. Hinnant's algorithm).
    let z = days as i64 + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + i64::from(month <= 2);
    let (h, m, s) = (secs / 3600, secs / 60 % 60, secs % 60);
    format!("{year:04}-{month:02}-{day:02}T{h:02}:{m:02}:{s:02}Z")
}

fn message(id: u64, subject: &str, hours: u64, read: bool) -> Value {
    json!({
        "id": id, "subject": subject, "sender": "Mina <mina@ledger.example>",
        "dateReceived": { "$date": ago(hours) }, "readStatus": read, "flaggedStatus": id == 1,
        "messageId": format!("m{id}@ledger.example"), "content": format!("Body of {subject}"),
        "toRecipients": [{ "name": "Dana", "address": "dana@example.com" }],
        "ccRecipients": [{ "name": "", "address": "team@example.com" }],
        "mailbox": { "name": "INBOX", "account": { "name": "Work" } }
    })
}

fn mail(running: bool) -> Value {
    let inbox = json!([
        message(2, "Lunch?", 3, true),
        message(1, "Contract", 1, false),
        message(3, "Board deck", 5, true),
        message(4, "Old news", 24 * 60, true),
    ]);
    json!({ "com.apple.mail": {
        "running": running, "inbox": { "name": "Inbox", "messages": inbox },
        "mailboxes": [], "accounts": []
    } })
}

#[test]
fn the_inbox_answers_its_newest_messages_and_the_text_of_the_newest() {
    // A read: scripting_apps.rs checks that only mail.draft and notes.add write.
    assert_eq!(MAIL_INBOX.app, App::Mail);
    let params = json!({ "limit": 2, "bodies": 1 });
    let Some(answer) = in_node(&MAIL_INBOX, mail(true), params) else {
        return;
    };
    let answer = answer.unwrap();
    let messages = answer["messages"].as_array().unwrap();
    let ids: Vec<&Value> = messages.iter().map(|m| &m["id"]).collect();
    assert_eq!(ids, [&json!(1), &json!(2)]);
    // The 60-day-old message is past the 30 days; one recent message is past the limit.
    assert_eq!(answer["more"], 1);
    let newest = &messages[0];
    assert_eq!(newest["subject"], "Contract");
    assert_eq!(newest["from"], "Mina <mina@ledger.example>");
    assert_eq!(newest["unread"], true);
    assert_eq!(newest["flagged"], true);
    assert_eq!(newest["messageId"], "m1@ledger.example");
    assert_eq!(newest["text"], "Body of Contract");
    assert_eq!(newest["cut"], false);
    assert_eq!(newest["to"], json!(["Dana <dana@example.com>"]));
    assert_eq!(newest["cc"], json!(["team@example.com"]));
    assert_eq!(newest["account"], "Work");
    // Past the bodies, the list row alone.
    assert_eq!(messages[1]["unread"], false);
    assert!(messages[1].get("text").is_none(), "{}", messages[1]);
}

#[test]
fn a_longer_window_reaches_older_mail_and_a_closed_mail_is_not_opened() {
    let Some(answer) = in_node(&MAIL_INBOX, mail(true), json!({ "days": 90 })) else {
        return;
    };
    assert_eq!(answer.unwrap()["messages"].as_array().unwrap().len(), 4);
    let closed = in_node(&MAIL_INBOX, mail(false), json!({})).unwrap();
    assert_eq!(closed.unwrap_err().code, desk_sys::ErrorCode::NotFound);
}
