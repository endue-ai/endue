//! The conversations with Eris when their list is lost (ADR 0506, ADR 0061): an `index.json` that
//! cannot be read is kept as `index.json.broken` and reported once, and the list comes back from the
//! conversations' own lines, as it does when the index is gone. What came back is under the
//! retention as before, a list that reads is left as it is, and "forget everything" leaves nothing
//! of the conversations in the folder.

mod common;
mod conversations_desk;
mod support;

use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

use conversations_desk::*;
use serde_json::{Value, json};
use support::*;

/// A line of a conversation's file as the core writes one, said at `at`.
fn line(at: &str, text: &str) -> String {
    format!("{}\n", json!({ "at": at, "kind": "person", "text": text }))
}

fn folder(home: &Path) -> PathBuf {
    home.join("data/conversations")
}

fn lines_of(home: &Path, id: &str) -> PathBuf {
    folder(home).join(format!("{id}.jsonl"))
}

fn titles(listed: &[Value]) -> Vec<&str> {
    listed
        .iter()
        .map(|c| c["title"].as_str().unwrap())
        .collect()
}

/// The names of the files in the conversations' folder, by name.
fn files(home: &Path) -> Vec<String> {
    let mut names: Vec<String> = fs::read_dir(folder(home))
        .unwrap()
        .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
        .collect();
    names.sort();
    names
}

fn forget_everything(desk: &Desk) {
    let all = json!({ "all": true, "scope": { "permission": "memory:write" } });
    call(&desk.core, "desk", "memory.forget", all).unwrap();
}

#[test]
fn an_index_that_cannot_be_read_is_kept_and_the_list_comes_back_from_the_lines() {
    let home = home("conversations-index-lost");
    let (trip, calendar) = {
        let desk = desk_in(&home, "version: 0\n");
        desk.say("부산 여행 계획을 세워 줘");
        desk.say("check my mail on the way");
        let trip = desk.current();
        desk.ask("brain.conversations.new", json!({}));
        desk.say("what is on my calendar");
        (trip, desk.current())
    };
    let dir = folder(&home);
    // A quit in the middle of a line leaves half of it, here half of a Korean letter, and half of
    // the index.
    let mut cut = fs::read(lines_of(&home, &calendar)).unwrap();
    cut.extend_from_slice(
        b"{\"at\":\"2026-12-25T00:00:00Z\",\"kind\":\"person\",\"text\":\"\xeb\xb6",
    );
    fs::write(lines_of(&home, &calendar), cut).unwrap();
    let half = "{ \"current\": \"c-1\", \"entries\": [ { \"id\"";
    fs::write(dir.join("index.json"), half).unwrap();
    // Lines the list never named: old ones, and ones that do not say when they were said, in a file
    // last written yesterday. A file with no line in it and one that is no conversation's.
    let old = line("2020-11-02T09:00:00+09:00", "an old one");
    fs::write(lines_of(&home, "c-20201102-old"), &old).unwrap();
    let untimed = lines_of(&home, "c-untimed");
    fs::write(&untimed, line("yesterday", "no time on these lines")).unwrap();
    let yesterday = SystemTime::now() - Duration::from_secs(86_400);
    let written = fs::File::options().write(true).open(&untimed).unwrap();
    written.set_modified(yesterday).unwrap();
    fs::write(lines_of(&home, "c-empty"), "").unwrap();
    fs::write(dir.join("notes.txt"), "not a conversation").unwrap();

    let desk = desk_in(&home, "version: 0\n");

    let broken = desk.core.broken_files();
    assert_eq!(broken.len(), 1, "{broken:?}");
    assert_eq!(broken[0].name, "conversations/index.json");
    assert_eq!(
        fs::read_to_string(dir.join("index.json.broken")).unwrap(),
        half
    );
    let listed = desk.list(None);
    assert_eq!(
        titles(&listed),
        [
            "what is on my calendar",
            "부산 여행 계획을 세워 줘",
            "no time on these lines",
            "an old one"
        ],
        "newest first, by when each last had a line"
    );
    assert_eq!(listed[0]["conversationId"], calendar);
    assert_eq!(listed[0]["lines"], 2, "half a line is not a line");
    assert_eq!(
        listed[1]["lines"], 5,
        "two lines, then a line, a step, a line"
    );
    assert_eq!(listed[3]["startedAt"], "2020-11-02T09:00:00+09:00");
    assert!(
        listed.iter().all(|c| c["current"] != true),
        "none goes on by itself: {listed:#?}"
    );
    assert_eq!(desk.lines(&trip).len(), 5);
    assert_eq!(desk.lines(&calendar).len(), 2, "the whole lines still read");

    // One that came back goes on from what was said in it, in a new session of the brain.
    let resumed = desk.ask(
        "brain.conversations.resume",
        json!({ "conversationId": trip }),
    );
    assert_eq!(resumed["continued"], false);
    desk.say("and the way back");
    assert_eq!(desk.current(), trip);
    assert_eq!(desk.lines(&trip)[5]["text"], "and the way back");
    let (_, told) = desk.brain.turns.lock().unwrap()[0].clone();
    assert!(told.contains("부산 여행 계획을 세워 줘"), "{told}");

    // A new conversation is listed with them, and the list is kept again.
    desk.ask("brain.conversations.new", json!({}));
    desk.say("hello again");
    assert_eq!(desk.list(None).len(), 5);
    let index = fs::read(dir.join("index.json")).unwrap();
    let kept: Value = serde_json::from_slice(&index).unwrap();
    assert_eq!(kept["entries"].as_array().unwrap().len(), 5);
    drop(desk);

    // What came back is kept only as long as the setting says, by when its last line was said, or
    // by when its file was written when no line says.
    let month = "version: 0\nsettings:\n  endue.eris.conversations.keep-days: 30\n";
    let desk = desk_in(&home, month);
    assert!(desk.core.broken_files().is_empty(), "the index reads again");
    assert_eq!(desk.list(None).len(), 4, "the one from 2020 goes");
    assert!(!lines_of(&home, "c-20201102-old").exists());
    assert!(untimed.exists(), "one written yesterday stays");

    // "Forget everything" leaves nothing of them: not the lines of one the list had lost, and not
    // the index that was kept broken, which names them.
    fs::write(lines_of(&home, "c-20201101-lost"), &old).unwrap();
    forget_everything(&desk);
    assert!(desk.list(None).is_empty());
    assert_eq!(
        files(&home),
        ["index.json", "notes.txt"],
        "only the empty list and what is no conversation's stay"
    );
}

#[test]
fn an_empty_index_or_one_of_another_shape_is_lost_too() {
    // Nothing at all, which a quit in the middle of a write left while the index was written in
    // place; the conversations with no index around them; and an index of a desk that kept less of
    // each conversation.
    let shapes = [
        "",
        r#"[{ "id": "c-1", "title": "여행" }]"#,
        r#"{ "entries": [{ "id": "c-1", "title": "여행" }] }"#,
    ];
    for (n, shape) in shapes.into_iter().enumerate() {
        let home = home(&format!("conversations-index-shape-{n}"));
        fs::create_dir_all(folder(&home)).unwrap();
        fs::write(folder(&home).join("index.json"), shape).unwrap();
        let said = line("2026-12-24T23:59:59Z", "자정 직전에 한 말");
        fs::write(lines_of(&home, "c-1"), said).unwrap();

        let desk = desk_in(&home, "version: 0\n");

        let broken = desk.core.broken_files();
        assert_eq!(broken.len(), 1, "{shape:?}: {broken:?}");
        let kept = fs::read_to_string(folder(&home).join("index.json.broken")).unwrap();
        assert_eq!(kept, shape, "kept as it was");
        let listed = desk.list(None);
        assert_eq!(titles(&listed), ["자정 직전에 한 말"], "{shape:?}");
        assert_eq!(listed[0]["updatedAt"], "2026-12-24T23:59:59Z");
    }
}

#[test]
fn a_missing_index_is_not_broken_and_one_that_reads_is_left_as_it_is() {
    let home = home("conversations-index-gone");
    let first = {
        let desk = desk_in(&home, "version: 0\n");
        desk.say("plan the trip to Busan");
        desk.current()
    };
    let dir = folder(&home);
    let whole = fs::read(dir.join("index.json")).unwrap();
    fs::remove_file(dir.join("index.json")).unwrap();

    // Gone, as when the person removed it: the list comes back, and nothing is reported.
    let desk = desk_in(&home, "version: 0\n");
    assert!(desk.core.broken_files().is_empty(), "missing is not broken");
    assert_eq!(titles(&desk.list(None)), ["plan the trip to Busan"]);
    assert_eq!(desk.lines(&first).len(), 2);
    drop(desk);

    // An index that reads is the list as it is: lines it does not name stay out of it, and what a
    // quit in the middle of a write left beside the index is not read.
    fs::write(dir.join("index.json"), &whole).unwrap();
    fs::write(
        lines_of(&home, "c-deleted"),
        line("2026-12-01T00:00:00Z", "gone"),
    )
    .unwrap();
    fs::write(dir.join(".index.json.partial"), "{ \"entries\": [ { \"id\"").unwrap();
    let desk = desk_in(&home, "version: 0\n");
    assert!(desk.core.broken_files().is_empty());
    let listed = desk.list(None);
    assert_eq!(titles(&listed), ["plan the trip to Busan"]);
    assert_eq!(listed[0]["current"], true, "it goes on as before");

    // "Forget everything" removes those too, and what is beside a list that names none.
    forget_everything(&desk);
    assert_eq!(files(&home), ["index.json"]);
    fs::write(dir.join(".index.json.partial"), "{ \"entries\": [ { \"id\"").unwrap();
    fs::write(dir.join("index.json.broken"), "{ \"entries\": [ { \"id\"").unwrap();
    forget_everything(&desk);
    assert_eq!(files(&home), ["index.json"]);
    drop(desk);
    // A folder with nothing to list writes no index, and starts as new.
    fs::remove_file(dir.join("index.json")).unwrap();
    let desk = desk_in(&home, "version: 0\n");
    assert!(desk.list(None).is_empty());
    assert!(files(&home).is_empty(), "{:?}", files(&home));
}
