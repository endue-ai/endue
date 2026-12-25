//! The conversations with Eris the desk keeps (ADR 0506): each `brain.say` turn is appended to the
//! current conversation with its steps and answer; conversations are listed, searched, resumed (in
//! their brain session while the brain has it, else from their summary), started, deleted,
//! exported, forgotten with memory, pruned by the retention setting and indexed as agent-session
//! items. The brain is examples/brain-echo for sessions and leases, with scripted turns.

mod common;
mod conversations_desk;
mod support;

use std::fs;

use conversations_desk::*;
use serde_json::{Value, json};
use support::*;

#[test]
fn a_turn_is_appended_with_its_steps_and_brain() {
    let desk = desk("conversations-turn");
    let token = "ghp_abcdefghijklmnopqrstuvwxyz0123456789";
    desk.say(&format!("check my mail with the token {token}"));
    let id = desk.current();
    let lines = desk.lines(&id);
    let kinds: Vec<&str> = lines.iter().map(|l| l["kind"].as_str().unwrap()).collect();
    assert_eq!(kinds, ["person", "step", "eris"], "{lines:#?}");
    let said = lines[0]["text"].as_str().unwrap();
    assert!(
        !said.contains(token) && said.starts_with("check my mail with"),
        "{said}"
    );
    assert_eq!(lines[1]["command"], LATEST);
    assert_eq!(lines[1]["title"], "Latest mail");
    assert_eq!(lines[1]["ok"], true);
    assert_eq!(lines[2]["text"], "Noted.");
    assert_eq!(lines[2]["brain"], "endue", "the brain that answered");
    assert!(
        lines
            .iter()
            .all(|l| l["at"].is_string() && l["turnId"].is_string())
    );
    let file = fs::read_to_string(desk.home.join(format!("data/conversations/{id}.jsonl")));
    assert!(
        !file.unwrap().contains(token),
        "the file holds only the masked line"
    );
    let note = json!({ "name": "notes.txt", "mediaType": "text/plain", "data": "aGVsbG8=" });
    desk.say_with("read this", json!({ "attachments": [note] }));
    let lines = desk.lines(&id);
    assert_eq!(lines[3]["text"], "read this");
    assert_eq!(
        lines[3]["attachments"],
        json!(["notes.txt"]),
        "attachments by name"
    );
}

#[test]
fn listed_newest_first_and_titled_from_the_first_line() {
    let desk = desk("conversations-list");
    desk.say("plan the trip to Busan");
    desk.say("and book the train");
    desk.ask("brain.conversations.new", json!({}));
    desk.say("what is on my calendar");
    let listed = desk.list(None);
    let titles: Vec<&str> = listed
        .iter()
        .map(|c| c["title"].as_str().unwrap())
        .collect();
    assert_eq!(titles, ["what is on my calendar", "plan the trip to Busan"]);
    assert_eq!(listed[1]["lines"], 4);
    assert_eq!(listed[0]["current"], true);
}

#[test]
fn search_finds_a_line_in_any_conversation() {
    let desk = desk("conversations-search");
    desk.say("plan the trip to Busan");
    desk.say("and book the KTX train");
    desk.ask("brain.conversations.new", json!({}));
    desk.say("what is on my calendar");
    let found = desk.list(Some("ktx"));
    assert_eq!(found.len(), 1, "{found:#?}");
    assert_eq!(found[0]["title"], "plan the trip to Busan");
    assert!(
        found[0]["match"].as_str().unwrap().contains("KTX"),
        "{found:#?}"
    );
}

#[test]
fn resume_continues_the_brains_session_while_it_has_it() {
    let desk = desk("conversations-resume");
    desk.say("first");
    let first = desk.current();
    desk.ask("brain.conversations.new", json!({}));
    desk.say("second");
    let sessions = desk.sessions();
    assert_ne!(
        sessions[0], sessions[1],
        "a new conversation goes on in a new session"
    );
    let resumed = desk.ask(
        "brain.conversations.resume",
        json!({ "conversationId": first }),
    );
    assert_eq!(resumed["continued"], true);
    desk.say("third");
    assert_eq!(
        desk.sessions()[2],
        sessions[0],
        "the next turn goes to the same session"
    );
    assert_eq!(desk.current(), first);
    assert_eq!(desk.lines(&first)[2]["text"], "third");
    assert_eq!(
        desk.brain.turns.lock().unwrap()[2].1,
        "third",
        "no summary is sent"
    );
}

#[test]
fn resume_without_the_session_starts_from_the_summary() {
    let desk = desk("conversations-summary");
    desk.say("my name is Ada");
    let first = desk.current();
    desk.ask("brain.conversations.new", json!({}));
    desk.say("other");
    let gone = desk.sessions()[0].clone();
    desk.brain.forgotten.lock().unwrap().insert(gone.clone());
    let resumed = desk.ask(
        "brain.conversations.resume",
        json!({ "conversationId": first }),
    );
    assert_eq!(resumed["continued"], false);
    desk.say("what is my name");
    let (session, sent) = desk.brain.turns.lock().unwrap()[2].clone();
    assert_ne!(session, gone, "a new session");
    assert!(
        sent.contains("my name is Ada"),
        "the summary goes first: {sent}"
    );
    assert!(sent.ends_with("what is my name"), "{sent}");
    let lines = desk.lines(&first);
    assert_eq!(
        lines[2]["text"], "what is my name",
        "kept as the person said it"
    );
}

#[test]
fn new_starts_a_conversation_and_a_session() {
    let desk = desk("conversations-new");
    desk.say("first");
    let first = desk.current();
    let started = desk.ask("brain.conversations.new", json!({}));
    let second = started["conversation"]["conversationId"]
        .as_str()
        .unwrap()
        .to_owned();
    assert_ne!(second, first);
    desk.say("second");
    assert_eq!(desk.current(), second);
    assert_eq!(
        desk.lines(&first).len(),
        2,
        "the first conversation is left as it was"
    );
    let sessions = desk.sessions();
    assert_ne!(sessions[0], sessions[1]);
}

#[test]
fn delete_removes_the_file_and_its_index_entry_together() {
    let desk = desk("conversations-delete");
    desk.say("plan the trip to Busan");
    let id = desk.current();
    let file = desk.home.join(format!("data/conversations/{id}.jsonl"));
    assert!(file.exists());
    assert_eq!(desk.items("Busan").len(), 1);
    desk.ask(
        "brain.conversations.delete",
        json!({ "conversationId": id }),
    );
    assert!(!file.exists());
    assert!(desk.list(None).is_empty());
    assert!(
        desk.items("Busan").is_empty(),
        "its index item goes with it"
    );
}

#[test]
fn forget_everything_removes_conversations_too() {
    let desk = desk("conversations-forget");
    desk.say("plan the trip to Busan");
    let all = json!({ "all": true, "scope": { "permission": "memory:write" } });
    call(&desk.core, "desk", "memory.forget", all).unwrap();
    assert!(desk.list(None).is_empty());
    assert!(desk.items("Busan").is_empty());
}

#[test]
fn kept_only_as_long_as_the_setting_says() {
    let home = home("conversations-keep");
    let id = {
        let desk = desk_in(&home, "version: 0\n");
        desk.say("plan the trip to Busan");
        desk.current()
    };
    // The conversation was last touched 40 days ago.
    let index = home.join("data/conversations/index.json");
    let mut kept: Value = serde_json::from_slice(&fs::read(&index).unwrap()).unwrap();
    let old = kept["entries"][0]["updatedSecs"].as_u64().unwrap() - 40 * 86_400;
    kept["entries"][0]["updatedSecs"] = json!(old);
    fs::write(&index, serde_json::to_vec(&kept).unwrap()).unwrap();

    let forever = desk_in(&home, "version: 0\n");
    assert_eq!(forever.list(None).len(), 1, "0 keeps them until deleted");
    drop(forever);
    let month = desk_in(
        &home,
        "version: 0\nsettings:\n  endue.eris.conversations.keep-days: 30\n",
    );
    assert!(month.list(None).is_empty(), "older than 30 days goes");
    assert!(!home.join(format!("data/conversations/{id}.jsonl")).exists());
}

#[test]
fn conversations_are_agent_session_items_in_the_index() {
    let desk = desk("conversations-index");
    desk.say("plan the trip to Busan");
    desk.say("and book the KTX train");
    let id = desk.current();
    let items = desk.items("KTX");
    assert_eq!(items.len(), 1, "one item per conversation: {items:#?}");
    let item = &items[0];
    assert_eq!(item["id"], format!("eris:{id}"));
    assert_eq!(item["kind"], "record");
    assert_eq!(item["schema"], desk_sessions::SCHEMA, "{item:#?}");
    assert_eq!(item["fields"]["agent"], "eris");
    assert_eq!(item["fields"]["turns"], 2);
    assert_eq!(item["title"], "plan the trip to Busan");
}

#[test]
fn export_gives_markdown_and_json() {
    let desk = desk("conversations-export");
    desk.say("plan the trip to Busan");
    let id = desk.current();
    let md = desk.ask(
        "brain.conversations.export",
        json!({ "conversationId": id, "format": "markdown" }),
    );
    assert_eq!(md["fileName"], format!("{id}.md"));
    let text = md["text"].as_str().unwrap();
    assert!(text.starts_with("# plan the trip to Busan"), "{text}");
    assert!(
        text.contains("**You**") && text.contains("echo: plan the trip to Busan"),
        "{text}"
    );
    let js = desk.ask(
        "brain.conversations.export",
        json!({ "conversationId": id, "format": "json" }),
    );
    assert_eq!(js["fileName"], format!("{id}.json"));
    let parsed: Value = serde_json::from_str(js["text"].as_str().unwrap()).unwrap();
    assert_eq!(parsed["lines"].as_array().unwrap().len(), 2);
    assert_eq!(parsed["conversation"]["conversationId"], id);
}

#[test]
fn a_cut_turn_is_told_once_and_never_run_again() {
    let home = home("conversations-cut");
    let id = {
        let desk = desk_in(&home, "version: 0\n");
        desk.say("plan the trip to Busan");
        desk.current()
    };
    // The desk stopped after the person's line and one step of the next turn.
    let file = home.join(format!("data/conversations/{id}.jsonl"));
    let mut kept = fs::read_to_string(&file).unwrap();
    for line in [
        json!({ "at": "2026-12-11T10:00:00Z", "kind": "person", "text": "check my mail", "turnId": "t9" }),
        json!({ "at": "2026-12-11T10:00:02Z", "kind": "step", "command": LATEST,
            "title": "Latest mail", "ok": true, "turnId": "t9" }),
    ] {
        kept.push_str(&format!("{line}\n"));
    }
    fs::write(&file, kept).unwrap();

    let desk = desk_in(&home, "version: 0\n");
    let lines = desk.lines(&id);
    let last = lines.last().unwrap();
    assert_eq!(last["kind"], "error", "{lines:#?}");
    assert_eq!(last["cut"], true);
    assert_eq!(last["turnId"], "t9");
    let text = last["text"].as_str().unwrap();
    assert!(text.contains("Latest mail"), "what it had done: {text}");
    assert!(
        desk.sessions().is_empty(),
        "the cut turn is never run again"
    );
    drop(desk);
    let again = desk_in(&home, "version: 0\n");
    assert_eq!(again.lines(&id).len(), lines.len(), "ended once");
}
