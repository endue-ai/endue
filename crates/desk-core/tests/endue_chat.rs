//! `endue.chat-accounts` (apps/chat-accounts) over the endue binding (ADR 0409, ADR 0820): a Slack
//! and a Telegram account connector answer the chat tool shape (`<type>__chat_read`, `__chat_send`,
//! `__chat_update`, `__chat_delete`), and their conversations' recent messages become `message`
//! items with the chat profile the desk's Chat reads (`raw.channel` and the rest); its five
//! commands call those tools, and all but marking read wait for the person when an agent asks.

mod endue_fixture;
mod layer;

use desk_platform::fake::FakePlatform;
use endue_fixture::{connector, desk_with, queue, turn_on};
use layer::{Desk, connector_manage};
use serde_json::{Value, json};
use std::fs;
use std::path::PathBuf;

const CHAT: &str = "endue.chat-accounts";
const TOOLS: [(&str, &str); 4] = [
    ("chat_read", "read"),
    ("chat_send", "send"),
    ("chat_update", "write"),
    ("chat_delete", "destructive"),
];

fn manifest() -> Value {
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../apps/chat-accounts/app.json");
    serde_json::from_str(&fs::read_to_string(path).unwrap()).unwrap()
}

fn ok(data: Value) -> Value {
    json!({ "ok": true, "content": "", "data": data })
}

/// A message as the read tool gives it.
fn said(id: &str, channel: &str, kind: &str, text: &str, minute: u32) -> Value {
    json!({ "id": id, "channel": { "id": channel, "name": format!("{channel}-name"), "kind": kind },
        "workspace": "Studio", "author": { "id": "U1", "name": "Mina Park", "handle": "mina" },
        "self": false, "text": text, "created_at": format!("2026-12-18T09:{minute:02}:00Z"),
        "unread": true, "mentioned": false, "reactions": [{ "emoji": "👍", "count": 2, "self": true }],
        "url": format!("https://chat.example/{id}") })
}

fn accounts(fake: &FakePlatform) -> (String, String) {
    let slack = connector(fake, "slack", "Studio Slack", &TOOLS);
    let mut reply = said("C1:2.0", "C1", "channel", "Done, see the doc", 5);
    reply["thread_id"] = json!("C1:1.0");
    reply["edited_at"] = json!("2026-12-18T09:06:00Z");
    reply["author"]["bot"] = json!(true);
    let answers = vec![
        ok(
            json!({ "items": [said("C1:1.0", "C1", "channel", "Release today?\nAt 5?", 1)],
            "next_cursor": "c2" }),
        ),
        ok(json!({ "items": [reply, said("D1:3.0", "D1", "dm", "lunch?", 7)] })),
    ];
    queue(fake, &slack, "slack__chat_read", answers);
    let telegram = connector(fake, "telegram", "Studio bot", &TOOLS);
    let answers = vec![ok(
        json!({ "items": [said("-100:42", "-100", "group", "Hi all", 9)] }),
    )];
    queue(fake, &telegram, "telegram__chat_read", answers);
    // A mail connector brings no chat, so it is no instance.
    connector(fake, "gmail", "Work Gmail", &[("mail_read", "read")]);
    (slack, telegram)
}

fn desk(tag: &str, fake: &FakePlatform) -> Desk {
    let desk = desk_with(tag, fake, "chat-accounts", &manifest());
    turn_on(&desk);
    desk.tick();
    desk
}

fn items(desk: &Desk, instance: &str) -> Vec<Value> {
    let query = json!({ "sources": [format!("{CHAT}/{instance}")], "limit": 100 });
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
fn each_chat_account_is_an_instance_and_its_recent_messages_carry_the_chat_profile() {
    let fake = FakePlatform::start();
    let (slack, telegram) = accounts(&fake);
    let desk = desk("endue-chat", &fake);
    assert_eq!(desk.instances(CHAT).len(), 2);

    let recent = json!({ "operation": "recent", "limit": 50 });
    let mut next = recent.clone();
    next["cursor"] = json!("c2");
    assert_eq!(seen(&fake, &slack, "slack__chat_read"), [recent, next]);

    let found = items(&desk, &slack);
    let ids: Vec<&str> = found.iter().map(|i| i["id"].as_str().unwrap()).collect();
    assert_eq!(ids, ["C1:1.0", "C1:2.0", "D1:3.0"]);
    let root = &found[0];
    assert_eq!(root["kind"], "message");
    assert_eq!(root["title"], "Release today?");
    assert_eq!(root["body"], "Release today?\nAt 5?");
    assert_eq!(root["from"], json!({ "name": "Mina Park" }));
    assert_eq!(root["unread"], true);
    assert!(root.get("thread").is_none(), "a root has no thread");
    let raw = &root["raw"];
    assert_eq!(raw["channel"], "C1");
    assert_eq!(raw["channelName"], "C1-name");
    assert_eq!(raw["channelKind"], "channel");
    assert_eq!(raw["platform"], "slack");
    assert_eq!(raw["account"], "Studio Slack");
    assert_eq!(raw["workspace"], "Studio");
    assert_eq!(raw["self"], false);
    assert_eq!(raw["mentioned"], false);
    assert_eq!(raw["reactions"][0]["emoji"], "👍");
    let reply = &found[1];
    assert_eq!(reply["thread"], "C1:1.0");
    assert_eq!(reply["updatedAt"], "2026-12-18T09:06:00Z");
    assert_eq!(reply["raw"]["editedAt"], "2026-12-18T09:06:00Z");
    assert_eq!(reply["raw"]["bot"], true);
    assert_eq!(found[2]["raw"]["channelKind"], "dm");

    let other = items(&desk, &telegram);
    assert_eq!(other.len(), 1);
    assert_eq!(other[0]["raw"]["platform"], "telegram");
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
fn every_sync_reads_the_recent_messages_whole_so_read_and_deleted_ones_follow() {
    let fake = FakePlatform::start();
    let (slack, _) = accounts(&fake);
    let desk = desk("endue-chat-whole", &fake);
    assert_eq!(items(&desk, &slack).len(), 3);

    // Since then the channel was read in Slack and the DM's message was deleted there.
    let mut read = said("C1:1.0", "C1", "channel", "Release today?\nAt 5?", 1);
    read["unread"] = json!(false);
    queue(
        &fake,
        &slack,
        "slack__chat_read",
        vec![ok(json!({ "items": [read] }))],
    );
    desk.grant("desk", connector_manage());
    let params = json!({ "connector": CHAT, "instance": slack, "scope": connector_manage() });
    desk.ok("desk", "connector.sync", params);

    let calls = seen(&fake, &slack, "slack__chat_read");
    assert_eq!(calls.len(), 3, "{calls:?}");
    assert!(calls.iter().all(|c| c.get("since").is_none()), "{calls:?}");
    let found = items(&desk, &slack);
    assert_eq!(found.len(), 1, "{found:?}");
    assert_eq!(found[0]["unread"], false);
}
#[test]
fn the_five_commands_call_the_chat_tools_and_all_but_read_wait_for_the_person() {
    let fake = FakePlatform::start();
    let (slack, _) = accounts(&fake);
    let desk = desk("endue-chat-act", &fake);
    let id = |action: &str| format!("{CHAT}.chat.{action}");
    let ids: Vec<String> = ["send", "react", "read", "edit", "delete"]
        .iter()
        .map(|a| id(a))
        .collect();
    let scope = json!({ "permission": "cmd:invoke", "ids": ids });
    desk.grant("desk", scope.clone());
    let listed = desk.ok("desk", "cmd.list", json!({ "scope": scope }));
    let commands = listed["commands"].as_array().unwrap();
    assert_eq!(commands.len(), 5, "{listed}");
    for command in commands {
        let waits = !command["id"].as_str().unwrap().ends_with(".read");
        assert_eq!(command["irreversible"] == true, waits, "{command}");
    }

    let sent = json!({ "id": "C1:4.0", "created_at": "2026-12-18T09:10:00Z" });
    let answers = vec![
        ok(sent.clone()),
        ok(json!({ "id": "C1:1.0" })),
        ok(json!({ "id": "C1:4.0" })),
    ];
    queue(&fake, &slack, "slack__chat_send", answers);
    queue(&fake, &slack, "slack__chat_update", vec![ok(json!({}))]);
    queue(&fake, &slack, "slack__chat_delete", vec![ok(json!({}))]);

    let post = json!({ "instance": slack, "channel": "C1", "text": "On it", "thread": "C1:1.0" });
    assert_eq!(invoke(&desk, &id("send"), post)["result"], sent);
    let react =
        json!({ "instance": slack, "channel": "C1", "id": "C1:1.0", "emoji": "🎉", "on": true });
    assert_eq!(invoke(&desk, &id("react"), react)["ok"], true);
    let read = json!({ "instance": slack, "channel": "C1", "id": "C1:2.0" });
    assert_eq!(invoke(&desk, &id("read"), read)["ok"], true);
    let edit = json!({ "instance": slack, "channel": "C1", "id": "C1:4.0", "text": "On it now" });
    assert_eq!(invoke(&desk, &id("edit"), edit)["ok"], true);
    let delete = json!({ "instance": slack, "channel": "C1", "id": "C1:4.0" });
    assert_eq!(invoke(&desk, &id("delete"), delete)["ok"], true);

    assert_eq!(
        seen(&fake, &slack, "slack__chat_send"),
        [
            json!({ "operation": "post", "channel": "C1", "text": "On it", "thread_id": "C1:1.0" }),
            json!({ "operation": "react", "channel": "C1", "id": "C1:1.0", "emoji": "🎉", "on": true }),
            json!({ "operation": "edit", "channel": "C1", "id": "C1:4.0", "text": "On it now" }),
        ]
    );
    assert_eq!(
        seen(&fake, &slack, "slack__chat_update"),
        [json!({ "operation": "read", "channel": "C1", "id": "C1:2.0" })]
    );
    assert_eq!(
        seen(&fake, &slack, "slack__chat_delete"),
        [json!({ "operation": "delete", "channel": "C1", "id": "C1:4.0" })]
    );
}
