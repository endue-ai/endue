//! `endue.mail-accounts` (apps/mail-accounts) over the endue binding (ADR 0409, ADR 0819): a Gmail
//! and an Outlook account connector answer the mail tool shape (`<type>__mail_read`,
//! `__mail_update`, `__mail_send`), and their inbox and sent mail become `message` items the
//! desk's Mail reads as any connector's; sending, moving and marking are its three commands, and
//! the desk's key changes mail only once the person let it publish.

mod endue_fixture;
mod layer;

use desk_platform::fake::FakePlatform;
use endue_fixture::{connector, desk_with, queue, turn_on};
use layer::fixtures::state;
use layer::{Desk, connector_manage};
use serde_json::{Value, json};
use std::fs;
use std::path::PathBuf;

const MAIL: &str = "endue.mail-accounts";
const TOOLS: [(&str, &str); 3] = [
    ("mail_read", "read"),
    ("mail_update", "write"),
    ("mail_send", "send"),
];

fn manifest() -> Value {
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../apps/mail-accounts/app.json");
    serde_json::from_str(&fs::read_to_string(path).unwrap()).unwrap()
}

fn ok(data: Value) -> Value {
    json!({ "ok": true, "content": "", "data": data })
}

/// A message as the read tool gives it, received `hour` o'clock on 2026-12-18.
fn mail(id: &str, subject: &str, hour: u32, folder: &str) -> Value {
    json!({ "id": id, "thread_id": format!("t-{id}"), "folder": folder, "subject": subject,
        "from": { "name": "Mina Park", "email": "mina@example.com" },
        "to": [{ "email": "me@example.com" }], "cc": [{ "name": "Jun", "email": "jun@example.com" }],
        "received_at": format!("2026-12-18T{hour:02}:00:00Z"), "unread": true, "flagged": false,
        "snippet": "The draft is attached.", "body": "Hi,\nThe draft is attached.",
        "message_id": format!("{id}@mail.example"), "has_attachments": true,
        "url": format!("https://mail.example/{id}") })
}

/// Gmail: two pages of inbox, one sent message; Outlook: one inbox message and no sent mail.
fn accounts(fake: &FakePlatform) -> (String, String) {
    let gmail = connector(fake, "gmail", "Work Gmail", &TOOLS);
    let mut untitled = mail("g3", "", 7, "inbox");
    untitled["unread"] = json!(false);
    untitled["body_truncated"] = json!(true);
    let answers = vec![
        ok(
            json!({ "items": [mail("g1", "Contract", 9, "inbox"), mail("g2", "Invoice", 8, "inbox")],
            "next_cursor": "c2" }),
        ),
        ok(json!({ "items": [untitled] })),
        ok(json!({ "items": [mail("g9", "Re: Contract", 10, "sent")] })),
    ];
    queue(fake, &gmail, "gmail__mail_read", answers);
    let outlook = connector(fake, "outlook", "Outlook", &TOOLS);
    let answers = vec![
        ok(json!({ "items": [mail("AAMk1", "Lunch", 11, "inbox")] })),
        ok(json!({ "items": [] })),
    ];
    queue(fake, &outlook, "outlook__mail_read", answers);
    // A chat connector brings no mail, so it is no instance.
    connector(fake, "slack", "Slack", &[("chat_read", "read")]);
    (gmail, outlook)
}

fn desk(tag: &str, fake: &FakePlatform) -> Desk {
    desk_with(tag, fake, "mail-accounts", &manifest())
}

fn items(desk: &Desk, instance: &str) -> Vec<Value> {
    let query = json!({ "sources": [format!("{MAIL}/{instance}")], "limit": 100 });
    let mut items = desk.items(query);
    items.sort_by_key(|i| i["id"].as_str().unwrap().to_owned());
    items
}

fn seen(fake: &FakePlatform, connector: &str, tool: &str) -> Vec<Value> {
    let path = format!("/api/public/v1/connectors/{connector}/tools/{tool}/call");
    let seen = fake.seen_at("POST", &path);
    seen.iter().map(|s| s.body["arguments"].clone()).collect()
}

#[test]
fn each_mail_account_is_an_instance_and_its_inbox_and_sent_mail_are_messages() {
    let fake = FakePlatform::start();
    let (gmail, outlook) = accounts(&fake);
    let desk = desk("endue-mail", &fake);
    turn_on(&desk);
    desk.tick();

    let listed = desk.instances(MAIL);
    let names: Vec<&str> = listed
        .iter()
        .map(|i| i["instance"].as_str().unwrap())
        .collect();
    assert_eq!(names.len(), 2, "{listed:?}");
    for instance in &listed {
        assert_eq!(state(instance), "connected", "{instance}");
    }

    let inbox = json!({ "operation": "messages", "folder": "inbox", "limit": 25 });
    let mut next = inbox.clone();
    next["cursor"] = json!("c2");
    let sent = json!({ "operation": "messages", "folder": "sent", "limit": 25 });
    assert_eq!(
        seen(&fake, &gmail, "gmail__mail_read"),
        [inbox, next, sent.clone()]
    );

    let found = items(&desk, &gmail);
    let ids: Vec<&str> = found.iter().map(|i| i["id"].as_str().unwrap()).collect();
    assert_eq!(ids, ["g1", "g2", "g3", "g9"]);
    let first = &found[0];
    assert_eq!(first["kind"], "message");
    assert_eq!(first["title"], "Contract");
    assert_eq!(
        first["from"],
        json!({ "name": "Mina Park", "email": "mina@example.com" })
    );
    assert_eq!(first["to"], json!([{ "email": "me@example.com" }]));
    assert_eq!(first["receivedAt"], "2026-12-18T09:00:00Z");
    assert_eq!(first["unread"], true);
    assert_eq!(first["thread"], "t-g1");
    assert_eq!(first["body"], "Hi,\nThe draft is attached.");
    assert_eq!(first["snippet"], "The draft is attached.");
    assert_eq!(first["deepLink"], "https://mail.example/g1");
    let raw = &first["raw"];
    assert_eq!(raw["mailbox"], "inbox");
    assert_eq!(raw["flagged"], false);
    assert_eq!(
        raw["cc"],
        json!([{ "name": "Jun", "email": "jun@example.com" }])
    );
    assert_eq!(raw["messageId"], "g1@mail.example");
    assert_eq!(raw["network"], "gmail");
    assert_eq!(raw["account"], "Work Gmail");
    // A message with no subject is kept, untitled; its cut text says so.
    assert_eq!(found[2]["title"], "");
    assert_eq!(found[2]["raw"]["cut"], true);
    assert_eq!(found[3]["raw"]["mailbox"], "sent");

    let other = items(&desk, &outlook);
    assert_eq!(other.len(), 1);
    assert_eq!(other[0]["raw"]["network"], "outlook");
}

/// Sync one instance now, as Settings › Connections does.
fn sync(desk: &Desk, instance: &str) {
    desk.grant("desk", connector_manage());
    let params = json!({ "connector": MAIL, "instance": instance, "scope": connector_manage() });
    desk.ok("desk", "connector.sync", params);
}

#[test]
fn every_sync_reads_the_inbox_whole_so_mail_moved_or_read_elsewhere_follows() {
    let fake = FakePlatform::start();
    let (gmail, _) = accounts(&fake);
    let desk = desk("endue-mail-whole", &fake);
    turn_on(&desk);
    desk.tick();
    assert_eq!(items(&desk, &gmail).len(), 4);

    // Since then g1 was read on the phone and g2 left the inbox (archived, or moved from here).
    let mut read = mail("g1", "Contract", 9, "inbox");
    read["unread"] = json!(false);
    let answers = vec![
        ok(json!({ "items": [read, mail("g3", "Agenda", 7, "inbox")] })),
        ok(json!({ "items": [mail("g9", "Re: Contract", 10, "sent")] })),
    ];
    queue(&fake, &gmail, "gmail__mail_read", answers);
    sync(&desk, &gmail);

    let calls = seen(&fake, &gmail, "gmail__mail_read");
    assert_eq!(calls.len(), 5, "{calls:?}");
    assert!(calls.iter().all(|c| c.get("since").is_none()), "{calls:?}");
    let found = items(&desk, &gmail);
    let ids: Vec<&str> = found.iter().map(|i| i["id"].as_str().unwrap()).collect();
    assert_eq!(ids, ["g1", "g3", "g9"]);
    assert_eq!(found[0]["unread"], false);
}

/// cmd.invoke as the person; the cmd.answered it ends with.
fn invoke(desk: &Desk, id: &str, args: Value) -> Value {
    let scope = json!({ "permission": "cmd:invoke", "ids": [id] });
    desk.grant("desk", scope.clone());
    let started = desk.ok(
        "desk",
        "cmd.invoke",
        json!({ "id": id, "args": args, "scope": scope }),
    );
    loop {
        let (_, data) = desk.wait_for("cmd.answered");
        if data["invocationId"] == started["invocationId"] {
            return data;
        }
    }
}

#[test]
fn send_move_and_flag_call_the_mail_tools_and_only_send_waits_for_the_person() {
    let fake = FakePlatform::start();
    let (gmail, _) = accounts(&fake);
    let desk = desk("endue-mail-act", &fake);
    turn_on(&desk);
    desk.tick();

    let ids = [
        "endue.mail-accounts.mail.send",
        "endue.mail-accounts.mail.move",
        "endue.mail-accounts.mail.flag",
    ];
    let scope = json!({ "permission": "cmd:invoke", "ids": ids });
    desk.grant("desk", scope.clone());
    let listed = desk.ok("desk", "cmd.list", json!({ "scope": scope }));
    let irreversible: Vec<(String, bool)> = listed["commands"]
        .as_array()
        .unwrap()
        .iter()
        .map(|c| {
            (
                c["id"].as_str().unwrap().to_owned(),
                c["irreversible"] == true,
            )
        })
        .collect();
    assert_eq!(irreversible.len(), 3, "{listed}");
    for (id, waits) in irreversible {
        assert_eq!(waits, id.ends_with(".send"), "{id}");
    }

    let updated = |state: Value| ok(state);
    let answers = vec![
        updated(json!({ "id": "g1", "unread": false })),
        updated(json!({ "id": "g1", "folder": "trash" })),
    ];
    queue(&fake, &gmail, "gmail__mail_update", answers);
    queue(
        &fake,
        &gmail,
        "gmail__mail_send",
        vec![ok(json!({ "sent": true, "id": "g10" }))],
    );

    let flag = json!({ "instance": gmail, "id": "g1", "unread": false });
    assert_eq!(invoke(&desk, ids[2], flag)["ok"], true);
    let moved = json!({ "instance": gmail, "id": "g1", "mailbox": "trash" });
    assert_eq!(invoke(&desk, ids[1], moved)["ok"], true);
    let reply_to = json!({ "source": { "connector": MAIL, "instance": gmail }, "id": "g1" });
    let send = json!({ "instance": gmail, "to": [{ "name": "Mina Park", "email": "mina@example.com" }],
        "subject": "Re: Contract", "body": "Signed.", "inReplyTo": "g1@mail.example",
        "references": ["g1@mail.example"], "replyTo": reply_to });
    let answered = invoke(&desk, ids[0], send);
    assert_eq!(
        answered["result"],
        json!({ "sent": true, "id": "g10" }),
        "{answered}"
    );

    assert_eq!(
        seen(&fake, &gmail, "gmail__mail_update"),
        [
            json!({ "operation": "flag", "id": "g1", "unread": false }),
            json!({ "operation": "move", "id": "g1", "folder": "trash" }),
        ]
    );
    assert_eq!(
        seen(&fake, &gmail, "gmail__mail_send"),
        [
            json!({ "to": [{ "name": "Mina Park", "email": "mina@example.com" }],
            "subject": "Re: Contract", "body": "Signed.", "in_reply_to": "g1@mail.example",
            "references": ["g1@mail.example"], "reply_to": reply_to })
        ]
    );
}

#[test]
fn a_key_that_may_only_read_changes_no_mail() {
    let fake = FakePlatform::start();
    let (gmail, _) = accounts(&fake);
    let desk = desk("endue-mail-read", &fake);
    let scope = json!({ "permission": "account:manage" });
    desk.ok(
        "desk",
        "account.connectors.enable",
        json!({ "scope": scope }),
    );
    desk.tick();
    assert_eq!(items(&desk, &gmail).len(), 4);

    let flag = json!({ "instance": gmail, "id": "g1", "unread": false });
    let answered = invoke(&desk, "endue.mail-accounts.mail.flag", flag);
    assert_eq!(answered["ok"], false, "{answered}");
    let why = answered["error"]["message"].as_str().unwrap_or_default();
    assert!(!why.is_empty(), "the refusal says why: {answered}");

    // Let it publish: the key is made again with send and write, and marking goes through.
    let allow = json!({ "allow": ["publish"], "scope": scope });
    let status = desk.ok("desk", "account.connectors.enable", allow);
    assert_eq!(status["may"], json!(["read", "publish"]), "{status}");
    queue(
        &fake,
        &gmail,
        "gmail__mail_update",
        vec![ok(json!({ "id": "g1", "unread": false }))],
    );
    let flag = json!({ "instance": gmail, "id": "g1", "unread": false });
    assert_eq!(
        invoke(&desk, "endue.mail-accounts.mail.flag", flag)["ok"],
        true
    );
}
