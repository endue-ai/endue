//! Acceptance tests of #1720 (ADR 0818): the built-in connector `desk.apple-mail` on desk-sys's
//! `FakeScripting`, never this computer's Mail. Connecting opens Mail when it is closed and asks
//! macOS once; a sync reads the inbox through the desk's own script and writes `message` items
//! with a way back to Mail; a refusal leaves the instance in error; while Mail is closed the items
//! stay, and a message keeps the text an earlier sync read.

mod layer;

use std::sync::Arc;

use desk_bridge::ErrorCode;
use desk_core::RefuseAll;
use desk_sys::scripting::fake::FakeScripting;
use desk_sys::scripting::{App, Consent, MAIL_INBOX};
use layer::Desk;
use layer::fixtures::by_id;
use serde_json::{Value, json};

const MAIL: &str = "desk.apple-mail";

/// What Mail's inbox answers: a whole message and a list row.
fn inbox() -> Value {
    json!({ "messages": [
        { "id": 7, "subject": "Contract", "from": "Mina Seo <mina@ledger.example>",
          "date": "2026-12-18T01:00:00.000Z", "unread": true, "flagged": true,
          "messageId": "c7@ledger.example", "text": "Hello Dana,\nthe contract is attached.",
          "cut": false, "to": ["Dana <dana@example.com>"], "cc": [], "account": "Work" },
        { "id": 8, "subject": "Lunch?", "from": "jun@example.com",
          "date": "2026-12-17T03:00:00.000Z", "unread": false, "flagged": false,
          "messageId": "l8@example.com" }
    ], "more": 0 })
}

/// A desk whose Mac's apps are `fake`, and whose person refuses every scope prompt.
fn desk(tag: &str, fake: FakeScripting) -> (Desk, Arc<FakeScripting>) {
    let fake = Arc::new(fake);
    let shared = fake.clone();
    let desk = Desk::built(tag, move |core, _| {
        core.with_scripting(shared).with_prompter(RefuseAll)
    });
    (desk, fake)
}

fn messages(desk: &Desk) -> Vec<Value> {
    desk.items(json!({ "kinds": ["message"] }))
}

#[test]
fn connecting_opens_mail_asks_macos_once_and_brings_the_inbox_in() {
    let fake = FakeScripting::new()
        .with_consent(App::Mail, Consent::NotRunning)
        .answering_launch(App::Mail, Consent::NotAsked)
        .answering_ask(App::Mail, Consent::Granted)
        .answering(&MAIL_INBOX, inbox());
    let (desk, fake) = desk("apple-mail-connect", fake);
    // Listed before it is connected, as Mail on this Mac, bringing messages.
    let listed = desk.connectors();
    let mail = by_id(&listed, MAIL);
    assert_eq!(mail["title"], "Mail on this Mac");
    assert_eq!(mail["resources"][0]["kind"], "message");
    assert!(
        fake.launched().is_empty() && fake.asked() == 0,
        "nothing before connect"
    );

    desk.connect(json!({ "connector": MAIL })).unwrap();
    assert_eq!(fake.launched(), [App::Mail]);
    assert_eq!(fake.asked(), 1);
    desk.tick();
    let runs = fake.runs();
    assert_eq!(runs.len(), 1, "{runs:?}");
    assert_eq!(runs[0].script, "mail.inbox");
    assert_eq!(
        runs[0].params,
        json!({ "days": 30, "limit": 60, "bodies": 25 })
    );

    let items = messages(&desk);
    assert_eq!(items.len(), 2, "{items:?}");
    let contract = by_id(&items, "7");
    assert_eq!(
        contract["source"],
        json!({ "connector": MAIL, "instance": "default" })
    );
    assert_eq!(contract["title"], "Contract");
    assert_eq!(
        contract["from"],
        json!({ "name": "Mina Seo", "email": "mina@ledger.example" })
    );
    assert_eq!(contract["unread"], true);
    assert_eq!(contract["body"], "Hello Dana,\nthe contract is attached.");
    assert_eq!(contract["snippet"], "Hello Dana,");
    assert_eq!(contract["deepLink"], "message://%3Cc7@ledger.example%3E");
    assert_eq!(contract["raw"]["mailbox"], "inbox");
    assert_eq!(contract["raw"]["flagged"], true);
    let lunch = by_id(&items, "8");
    assert_eq!(lunch["from"], json!({ "email": "jun@example.com" }));
    assert!(lunch["body"].is_null(), "{lunch}");
    let instances = desk.instances(MAIL);
    assert_eq!(
        instances[0]["status"]["state"], "connected",
        "{instances:?}"
    );
}

#[test]
fn a_refusal_leaves_the_instance_in_error_and_reads_nothing() {
    let fake = FakeScripting::new()
        .with_consent(App::Mail, Consent::NotAsked)
        .answering_ask(App::Mail, Consent::Denied)
        .answering(&MAIL_INBOX, inbox());
    let (desk, fake) = desk("apple-mail-refused", fake);
    let refused = desk.connect(json!({ "connector": MAIL })).unwrap_err();
    assert_eq!(refused.code, ErrorCode::PermissionDenied);
    assert!(
        refused.message.contains("Automation"),
        "{}",
        refused.message
    );
    assert!(fake.launched().is_empty(), "Mail was open");
    let instances = desk.instances(MAIL);
    assert_eq!(instances[0]["status"]["state"], "error", "{instances:?}");
    desk.tick();
    assert!(messages(&desk).is_empty());
    assert!(fake.runs().is_empty());
}

#[test]
fn while_mail_is_closed_the_items_stay_and_a_read_message_keeps_its_text() {
    let fake = FakeScripting::new().answering(&MAIL_INBOX, inbox());
    let (desk, fake) = desk("apple-mail-closed", fake);
    desk.connect(json!({ "connector": MAIL })).unwrap();
    desk.tick();
    assert_eq!(messages(&desk).len(), 2);

    // Mail quits: the next sync opens nothing, keeps the items and says why.
    fake.set_consent(App::Mail, Consent::NotRunning);
    desk.clock.advance(301_000);
    desk.tick();
    assert_eq!(fake.runs().len(), 1, "a closed Mail is not read");
    assert!(fake.launched().is_empty(), "a sync never opens Mail");
    assert_eq!(messages(&desk).len(), 2);
    let instances = desk.instances(MAIL);
    let status = &instances[0]["status"];
    assert_eq!(status["state"], "error", "{status}");
    let said = status["error"]["message"].as_str().unwrap();
    assert!(said.contains("Mail is closed"), "{status}");

    // Open again, with a newer message: the contract is now a list row, read before.
    fake.set_consent(App::Mail, Consent::Granted);
    let mut newer = inbox();
    let row = json!({ "id": 7, "subject": "Contract", "from": "Mina Seo <mina@ledger.example>",
        "date": "2026-12-18T01:00:00.000Z", "unread": false, "flagged": true,
        "messageId": "c7@ledger.example" });
    newer["messages"][0] = row;
    fake.set_answer(&MAIL_INBOX, newer);
    desk.clock.advance(301_000);
    desk.tick();
    let items = messages(&desk);
    let contract = by_id(&items, "7");
    assert_eq!(contract["unread"], false, "Mail's read state comes in");
    assert_eq!(contract["body"], "Hello Dana,\nthe contract is attached.");
    assert_eq!(contract["raw"]["account"], "Work");
}
