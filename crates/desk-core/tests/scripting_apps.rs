//! Acceptance tests of #1498 (ADR 0765): Mail, Notes and Safari's pages as commands, on desk-sys's
//! `FakeScripting`, never this computer's apps. Eris reads with no scope prompt and no card; each
//! answer says where it came from. A write (a note, a draft in Mail) waits for the person's card,
//! whoever calls it, and runs only once they approve. A turn that read Mail keeps no answer in its
//! episode (`scripting_episode.rs`).

mod layer;

use std::sync::Arc;
use std::time::Duration;

use desk_bridge::ErrorCode;
use desk_core::RefuseAll;
use desk_sys::scripting::fake::FakeScripting;
use desk_sys::scripting::{
    MAIL_DRAFT, MAIL_FIND, MAIL_READ, NOTES_ADD, NOTES_FIND, NOTES_READ, SAFARI_READ,
};
use layer::Desk;
use serde_json::{Value, json};

const ERIS: &str = "agent:eris";

fn desk(tag: &str, fake: FakeScripting) -> (Desk, Arc<FakeScripting>) {
    let fake = Arc::new(fake);
    let shared = fake.clone();
    let desk = Desk::built(tag, move |core, _| {
        core.with_scripting(shared).with_prompter(RefuseAll)
    });
    desk.grant("desk", json!({ "permission": "perm:manage" }));
    (desk, fake)
}

fn params(id: &str, args: Value) -> Value {
    let scope = json!({ "permission": "cmd:invoke", "ids": [id] });
    json!({ "id": id, "args": args, "scope": scope })
}

/// The next answer, after no card: a read waits for none.
fn answered(desk: &Desk) -> Value {
    loop {
        let delivery = desk.seen.recv_timeout(Duration::from_secs(10));
        let event = serde_json::to_value(delivery.expect("no cmd.answered within 10 s").event);
        let event = event.unwrap();
        assert_ne!(event["event"], "perm.approval", "a read waits for no card");
        if event["event"] == "cmd.answered" {
            return event["data"].clone();
        }
    }
}

fn read(desk: &Desk, id: &str, args: Value) -> Value {
    desk.ok(ERIS, "cmd.invoke", params(id, args));
    answered(desk)
}

/// Eris's call of `id`, its card answered `answer`: the card, and the answer when it ran.
fn carded(desk: &Desk, id: &str, args: Value, answer: &str) -> (Value, Option<Value>) {
    carded_for(desk, ERIS, id, args, answer)
}

fn carded_for(
    desk: &Desk,
    caller: &str,
    id: &str,
    args: Value,
    answer: &str,
) -> (Value, Option<Value>) {
    let card = std::thread::scope(|s| {
        let core = desk.core.clone();
        let call = params(id, args);
        let caller = caller.to_owned();
        let acting = s.spawn(move || layer::call(&core, &caller, "cmd.invoke", call));
        let (_, card) = desk.wait_for("perm.approval");
        let params = json!({ "approvalId": card["approvalId"], "answer": answer,
            "scope": { "permission": "perm:manage" } });
        desk.ok("desk", "perm.approve", params);
        let started = acting.join().unwrap();
        assert_eq!(started.is_ok(), answer != "deny", "{started:?}");
        card
    });
    if answer == "deny" {
        return (card, None);
    }
    let (_, data) = desk.wait_for("cmd.answered");
    (card, Some(data))
}

#[test]
fn the_apps_are_eris_tools_reads_read_only_and_writes_irreversible() {
    let (desk, _) = desk("scripting-apps-tools", FakeScripting::new());
    let listed = desk.ok(ERIS, "cmd.tools", json!({}));
    let listed = listed["tools"].as_array().unwrap().clone();
    let tool = |id: &str| {
        let found = listed.iter().find(|t| t["command"] == id).cloned();
        found.unwrap_or_else(|| panic!("{id} is not among Eris's tools"))
    };
    for id in [
        "desk.safari.read",
        "desk.apple-mail.find",
        "desk.apple-mail.read",
        "desk.apple-notes.find",
        "desk.apple-notes.read",
    ] {
        assert_eq!(tool(id)["readOnly"], true, "{id}");
    }
    for id in [
        "desk.apple-mail.draft",
        "desk.apple-mail.send",
        "desk.apple-mail.save-files",
        "desk.apple-notes.add",
    ] {
        let tool = tool(id);
        assert_ne!(tool["readOnly"], true, "{id}");
        assert_eq!(tool["irreversible"], true, "{tool}");
    }
}

#[test]
fn eris_reads_mail_notes_and_pages_and_each_answer_says_where_from() {
    let message = json!({ "id": 101, "subject": "Invoice 12", "text": "Pay by Friday" });
    let fake = FakeScripting::new()
        .answering(
            &MAIL_FIND,
            json!({ "messages": [{ "id": 101 }], "more": 0 }),
        )
        .answering(&MAIL_READ, message)
        .answering(&NOTES_FIND, json!({ "notes": [], "more": 0 }))
        .answering(&NOTES_READ, json!({ "id": "n1", "text": "Budget" }))
        .answering(
            &SAFARI_READ,
            json!({ "title": "Docs", "text": "How to ship" }),
        );
    let (desk, fake) = desk("scripting-apps-reads", fake);

    let found = read(
        &desk,
        "desk.apple-mail.find",
        json!({ "unread": true, "limit": 5 }),
    );
    assert_eq!(found["ok"], true, "{found}");
    assert_eq!(found["result"]["from"], "mail");
    let message = read(&desk, "desk.apple-mail.read", json!({ "id": 101 }));
    assert_eq!(message["result"]["text"], "Pay by Friday");
    assert_eq!(message["result"]["from"], "mail");
    let note = read(&desk, "desk.apple-notes.read", json!({ "id": "n1" }));
    assert_eq!(note["result"]["from"], "notes");
    let notes = read(&desk, "desk.apple-notes.find", json!({ "text": "budget" }));
    assert_eq!(notes["result"]["from"], "notes");
    let page = read(&desk, "desk.safari.read", json!({}));
    assert_eq!(page["result"]["from"], "safari");

    let runs = fake.runs();
    let scripts: Vec<&str> = runs.iter().map(|r| r.script).collect();
    assert_eq!(
        scripts,
        [
            "mail.find",
            "mail.read",
            "notes.read",
            "notes.find",
            "safari.read"
        ]
    );
    assert_eq!(runs[0].params, json!({ "unread": true, "limit": 5 }));
    // A call the args refuse runs nothing.
    let bad = params("desk.apple-mail.read", json!({ "id": "first" }));
    desk.fails(ERIS, "cmd.invoke", bad, ErrorCode::InvalidParams);
    assert_eq!(fake.runs().len(), 5);
}

#[test]
fn a_note_or_a_draft_waits_for_the_persons_card() {
    let fake = FakeScripting::new()
        .answering(
            &NOTES_ADD,
            json!({ "added": true, "id": "n9", "name": "Meeting" }),
        )
        .answering(&MAIL_DRAFT, json!({ "opened": true, "sent": false }));
    let (desk, fake) = desk("scripting-apps-writes", fake);

    let note = json!({ "title": "Meeting", "body": "Budget: 12k" });
    let (card, _) = carded(&desk, "desk.apple-notes.add", note.clone(), "deny");
    assert!(
        card.to_string().contains("Budget: 12k"),
        "the card shows it: {card}"
    );
    assert!(fake.runs().is_empty(), "refused: nothing written");

    let (_, answer) = carded(&desk, "desk.apple-notes.add", note.clone(), "once");
    let answer = answer.unwrap();
    assert_eq!(answer["ok"], true, "{answer}");
    assert_eq!(answer["result"]["from"], "notes");
    assert_eq!(fake.runs()[0].script, "notes.add");
    assert_eq!(fake.runs()[0].params, note);

    let draft = json!({ "to": ["mina@ledger.example"], "subject": "Re: Invoice", "body": "Paid." });
    let (card, answer) = carded(&desk, "desk.apple-mail.draft", draft.clone(), "once");
    assert!(card.to_string().contains("mina@ledger.example"), "{card}");
    assert_eq!(answer.unwrap()["result"]["sent"], false);
    assert_eq!(fake.runs()[1].params, draft);

    // Another agent's write waits for a card too (its read needs its scope, as Safari's tabs do).
    let other = json!({ "title": "x" });
    let (card, _) = carded_for(&desk, "agent:helper", "desk.apple-notes.add", other, "deny");
    assert_eq!(card["caller"], "agent:helper", "{card}");
    assert_eq!(fake.runs().len(), 2);
}
