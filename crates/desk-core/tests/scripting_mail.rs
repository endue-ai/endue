//! Acceptance tests of ADR 0950: a message sent from the person's Mail with its files, and the files
//! a message carries saved to Downloads, on desk-sys's `FakeScripting`. A send names its risk, so
//! the person hears it before it goes; what it takes along is a file the caller may read, whole and
//! not too heavy; and a write opens a closed Mail first, which a read never does.

mod layer;

use std::path::PathBuf;
use std::sync::Arc;

use desk_core::RefuseAll;
use desk_sys::scripting::fake::FakeScripting;
use desk_sys::scripting::{App, Consent, MAIL_DRAFT, MAIL_FIND, MAIL_SAVE, MAIL_SEND};
use layer::Desk;
use serde_json::{Value, json};

const ERIS: &str = "agent:eris";
const SEND: &str = "desk.apple-mail.send";

fn desk(tag: &str, fake: FakeScripting) -> (Desk, Arc<FakeScripting>) {
    let fake = Arc::new(fake);
    let shared = fake.clone();
    let desk = Desk::built(tag, move |core, _| {
        core.with_scripting(shared).with_prompter(RefuseAll)
    });
    desk.grant("desk", json!({ "permission": "perm:manage" }));
    desk.grant("desk", json!({ "permission": "cmd:invoke", "ids": ["*"] }));
    (desk, fake)
}

fn params(id: &str, args: Value) -> Value {
    let scope = json!({ "permission": "cmd:invoke", "ids": [id] });
    json!({ "id": id, "args": args, "scope": scope })
}

/// The desk's own run of `id`, as when the person said yes on the desk.
fn run(desk: &Desk, id: &str, args: Value) -> Value {
    desk.ok("desk", "cmd.invoke", params(id, args));
    desk.wait_for("cmd.answered").1
}

/// A file of `size` bytes named `name` in a folder of this test's.
fn file(tag: &str, name: &str, size: usize) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("desk-mail-{tag}-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let path = dir.join(name);
    std::fs::write(&path, vec![b'x'; size]).unwrap();
    path
}

#[test]
fn a_send_is_a_send_and_saving_files_is_local() {
    let (desk, _) = desk("mail-tools", FakeScripting::new());
    let scope = json!({ "permission": "cmd:invoke", "ids": ["*"] });
    let listed = desk.ok("desk", "cmd.list", json!({ "scope": scope }));
    let commands = listed["commands"].as_array().unwrap();
    let risk = |id: &str| {
        let found = commands.iter().find(|c| c["id"] == id);
        found.unwrap_or_else(|| panic!("{id} is not registered"))["risk"].clone()
    };
    assert_eq!(risk(SEND), "send");
    assert_eq!(risk("desk.apple-mail.save-files"), "local");
    assert_eq!(risk("desk.apple-mail.draft"), Value::Null);
}

#[test]
fn the_desk_sends_a_message_with_its_files() {
    let answer = json!({ "sent": true, "to": ["sarah@northwind.example"] });
    let fake = FakeScripting::new().answering(&MAIL_SEND, answer);
    let (desk, fake) = desk("mail-send", fake);
    let quote = file("send", "견적서 40석.csv", 12);
    let args = json!({ "to": ["sarah@northwind.example"], "subject": "견적서", "body": "보냅니다.",
        "attachments": [quote], "allow": true });
    let sent = run(&desk, SEND, args);
    assert_eq!(sent["ok"], true, "{sent}");
    assert_eq!(sent["result"]["from"], "mail");
    let ran = &fake.runs()[0];
    assert_eq!(ran.script, "mail.send");
    assert_eq!(ran.params["attachments"], json!([quote]));
    assert!(ran.params.get("allow").is_none(), "only the desk reads it");
}

#[test]
fn a_file_that_is_missing_a_folder_or_too_heavy_sends_nothing() {
    let (desk, fake) = desk("mail-heavy", FakeScripting::new());
    let heavy = file("heavy", "video.mov", 18 * 1024 * 1024 + 1);
    let folder = heavy.parent().unwrap().to_path_buf();
    let gone = folder.join("gone.pdf");
    for (bad, why) in [(heavy, "19 MB"), (folder, "not a file"), (gone, "gone.pdf")] {
        let args =
            json!({ "to": ["a@b.example"], "subject": "x", "body": "y", "attachments": [bad] });
        let refused = run(&desk, SEND, args);
        assert_eq!(refused["ok"], false, "{refused}");
        let message = refused["error"]["message"].as_str().unwrap();
        assert!(message.contains(why), "{message}");
    }
    assert!(fake.runs().is_empty());
}

#[test]
fn a_send_opens_a_closed_mail_and_a_read_does_not() {
    let fake = FakeScripting::new()
        .with_consent(App::Mail, Consent::NotRunning)
        .answering_launch(App::Mail, Consent::Granted)
        .answering(&MAIL_FIND, json!({ "messages": [], "more": 0 }))
        .answering(&MAIL_DRAFT, json!({ "opened": true, "sent": false }))
        .answering(&MAIL_SEND, json!({ "sent": true }));
    let (desk, fake) = desk("mail-closed", fake);
    let read = run(&desk, "desk.apple-mail.find", json!({}));
    assert_eq!(read["ok"], false, "{read}");
    assert!(fake.launched().is_empty(), "a read opens nothing");
    let args = json!({ "to": ["a@b.example"], "subject": "x", "body": "y" });
    let sent = run(&desk, SEND, args);
    assert_eq!(sent["ok"], true, "{sent}");
    assert_eq!(fake.launched(), [App::Mail]);
}

#[test]
fn a_messages_files_go_to_a_folder_of_their_own() {
    let fake = FakeScripting::new().answering(&MAIL_SAVE, json!({ "saved": 1, "files": ["x"] }));
    let (desk, fake) = desk("mail-save", fake);
    let saved = run(&desk, "desk.apple-mail.save-files", json!({ "id": 101 }));
    assert_eq!(saved["ok"], true, "{saved}");
    let folder = fake.runs()[0].params["folder"].as_str().unwrap().to_owned();
    assert!(folder.ends_with("Downloads/endue/101"), "{folder}");
    assert!(std::path::Path::new(&folder).is_dir());
}

#[test]
fn eris_waits_for_the_person_before_a_message_goes() {
    let fake = FakeScripting::new().answering(&MAIL_SEND, json!({ "sent": true }));
    let (desk, fake) = desk("mail-eris", fake);
    let args = json!({ "to": ["mina@ledger.example"], "subject": "Quote", "body": "Attached." });
    let card = std::thread::scope(|s| {
        let core = desk.core.clone();
        let call = params(SEND, args);
        let acting = s.spawn(move || layer::call(&core, ERIS, "cmd.invoke", call));
        let (_, card) = desk.wait_for("perm.approval");
        let deny = json!({ "approvalId": card["approvalId"], "answer": "deny",
            "scope": { "permission": "perm:manage" } });
        desk.ok("desk", "perm.approve", deny);
        assert!(acting.join().unwrap().is_err());
        card
    });
    assert!(card.to_string().contains("mina@ledger.example"), "{card}");
    assert!(fake.runs().is_empty(), "refused: nothing sent");
}
