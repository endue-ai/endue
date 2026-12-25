//! Acceptance tests of ADR 0950: the desk's scripts that send a message from Mail and save the files
//! one carries, run in Node against a fake Mail (`tests/scripting/harness.mjs`), skipped where Node
//! is not installed. A send makes one message with its files and sends it once; one that names no
//! address, or a file that is not a whole path, makes nothing. Files are saved under their own names
//! and never outside the folder given.

#[path = "scripting/node.rs"]
mod node;

use desk_sys::ErrorCode;
use desk_sys::scripting::{MAIL_DRAFT, MAIL_SAVE, MAIL_SEND};
use node::{in_node, in_node_calls};
use serde_json::{Value, json};

/// Mail, whose send answers `sent`, with one message that carries `files`.
fn mail(sent: bool, files: &[&str]) -> Value {
    let attached: Vec<Value> = files.iter().map(|name| json!({ "name": name })).collect();
    json!({ "com.apple.mail": {
        "running": true,
        "save": true,
        "$classes": {
            "OutgoingMessage": { "toRecipients": [], "ccRecipients": [], "attachments": [],
                "send": { "$command": sent } },
            "Recipient": {},
            "Attachment": {}
        },
        "outgoingMessages": [],
        "inbox": { "name": "Inbox",
            "messages": [{ "id": 101, "subject": "Quote", "mailAttachments": attached }] },
        "mailboxes": [],
        "accounts": []
    } })
}

fn paths(calls: &[Value]) -> Vec<&str> {
    calls.iter().map(|c| c["path"].as_str().unwrap()).collect()
}

#[test]
fn a_message_is_sent_once_with_its_files_and_no_window() {
    let params = json!({ "to": ["sarah@northwind.example"], "cc": ["dev@northwind.example"],
        "subject": "견적서 40석", "body": "안녕하세요.\n견적서를 보내 드립니다.",
        "attachments": ["/tmp/drafts/견적서 40석.csv", "/tmp/drafts/meeting.ics"] });
    let Some((answer, calls)) = in_node_calls(&MAIL_SEND, mail(true, &[]), params) else {
        return;
    };
    assert_eq!(
        answer.unwrap(),
        json!({ "sent": true, "to": ["sarah@northwind.example"], "cc": ["dev@northwind.example"],
            "subject": "견적서 40석", "attachments": ["견적서 40석.csv", "meeting.ics"] })
    );
    assert_eq!(
        paths(&calls),
        [
            "com.apple.mail.outgoingMessages.push",
            "new OutgoingMessage.toRecipients.push",
            "new OutgoingMessage.ccRecipients.push",
            "new OutgoingMessage.attachments.push",
            "new OutgoingMessage.attachments.push",
            "new OutgoingMessage.send",
        ],
        "made whole before it is sent, once"
    );
    assert_eq!(calls[0]["properties"]["visible"], false, "no window opens");
    assert_eq!(
        calls[3]["properties"]["fileName"]["$path"],
        "/tmp/drafts/견적서 40석.csv"
    );
}

#[test]
fn a_message_mail_does_not_take_says_so() {
    let params = json!({ "to": ["sarah@northwind.example"] });
    let Some((answer, calls)) = in_node_calls(&MAIL_SEND, mail(false, &[]), params) else {
        return;
    };
    let refused = answer.unwrap_err();
    assert_eq!(calls.len(), 3, "asked once, not again: {calls:?}");
    assert_eq!(refused.code, ErrorCode::IoError);
    assert!(refused.message.contains("did not take"), "{refused:?}");
}

#[test]
fn a_send_with_a_bad_address_or_file_makes_nothing() {
    for bad in [
        json!({ "to": [] }),
        json!({ "to": ["sarah at northwind"] }),
        json!({ "to": ["sarah@northwind.example"], "cc": "dev@northwind.example" }),
        json!({ "to": ["sarah@northwind.example"], "attachments": ["quote.csv"] }),
        json!({ "to": ["sarah@northwind.example"], "attachments": "/tmp/quote.csv" }),
    ] {
        for script in [&MAIL_SEND, &MAIL_DRAFT] {
            let Some((answer, calls)) = in_node_calls(script, mail(true, &[]), bad.clone()) else {
                return;
            };
            assert_eq!(answer.unwrap_err().code, ErrorCode::InvalidParams, "{bad}");
            assert!(calls.is_empty(), "nothing made: {calls:?}");
        }
    }
}

#[test]
fn a_draft_carries_its_files_and_is_not_sent() {
    let params = json!({ "to": ["mina@ledger.example"], "attachments": ["/tmp/quote.pdf"] });
    let Some((answer, calls)) = in_node_calls(&MAIL_DRAFT, mail(true, &[]), params) else {
        return;
    };
    let answer = answer.unwrap();
    assert_eq!(answer["sent"], false);
    assert_eq!(answer["attachments"], json!(["quote.pdf"]));
    assert!(!paths(&calls).iter().any(|path| path.ends_with(".send")));
}

#[test]
fn the_files_of_a_message_are_saved_under_their_own_names() {
    let files = [
        "견적서_9월.pdf",
        "../../.zshrc",
        "a:b.txt",
        "견적서_9월.pdf",
    ];
    let folder = json!({ "id": 101, "folder": "/Downloads/endue/101" });
    let Some((answer, calls)) = in_node_calls(&MAIL_SAVE, mail(true, &files), folder) else {
        return;
    };
    let answer = answer.unwrap();
    assert_eq!(
        answer["files"],
        json!([
            "/Downloads/endue/101/견적서_9월.pdf",
            "/Downloads/endue/101/-..-.zshrc",
            "/Downloads/endue/101/a-b.txt"
        ]),
        "each once, none outside the folder"
    );
    assert_eq!(answer["source"], "mail:101");
    assert_eq!(paths(&calls), ["com.apple.mail.save"; 3]);
    assert_eq!(
        calls[0]["args"][1]["in"]["$path"],
        "/Downloads/endue/101/견적서_9월.pdf"
    );
}

#[test]
fn a_file_the_message_does_not_carry_is_named_as_missing() {
    let one = json!({ "id": 101, "name": "quote.pdf", "folder": "/Downloads/endue/101" });
    let Some(missing) = in_node(&MAIL_SAVE, mail(true, &["invoice.pdf"]), one) else {
        return;
    };
    let missing = missing.unwrap_err();
    assert_eq!(missing.code, ErrorCode::NotFound);
    assert!(missing.message.contains("invoice.pdf"), "{missing:?}");
    let none = json!({ "id": 101, "folder": "/Downloads/endue/101" });
    let none = in_node(&MAIL_SAVE, mail(true, &[]), none).unwrap();
    assert_eq!(none.unwrap_err().code, ErrorCode::NotFound);
    let gone = json!({ "id": 9, "folder": "/Downloads/endue/9" });
    let gone = in_node(&MAIL_SAVE, mail(true, &[]), gone).unwrap();
    assert_eq!(gone.unwrap_err().code, ErrorCode::NotFound);
}
