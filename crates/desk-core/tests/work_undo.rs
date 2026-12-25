//! Taking back what she changed in the folder a conversation works in (ADR 0892), through turns with
//! a scripted brain: all a request changed at once, one turn's alone, and what the person wrote in
//! between.

mod support;
mod work_desk;

use serde_json::{Value, json};
use support::*;
use work_desk::edits::*;
use work_desk::*;

#[test]
fn one_undo_takes_back_all_a_request_changed_and_only_that() {
    let desk = editing("change-undo");
    desk.runs(EDIT, edit("README.md", "A small app.", "작은 앱."));
    let first = desk.file("README.md");
    // The next request changes the same file three times, and another one.
    desk.say(
        "소개를 다시 써줘",
        vec![
            calls(EDIT, edit("README.md", "작은 앱.", "one")),
            calls(EDIT, edit("README.md", "one", "two")),
            calls(EDIT, edit("README.md", "two", "three")),
            calls(EDIT, edit("src/main.rs", "\"you\"", "\"me\"")),
            says("다 했어요."),
        ],
    );
    assert_eq!(desk.results().len(), 4);
    let acts = call(&desk.core, "desk", "brain.acts", json!({})).unwrap();
    assert_eq!(
        acts["requests"][0]["acts"],
        json!([
            { "command": "desk.work.edit", "title": "README.md", "undo": "can" },
            { "command": "desk.work.edit", "title": "src/main.rs", "undo": "can" }
        ]),
        "a file changed three times is one act"
    );
    let undone = desk.undo(false);
    assert_eq!(undone["done"], json!(["src/main.rs", "README.md"]));
    assert_eq!(desk.file("README.md"), first, "back to the first request's");
    assert!(desk.file("src/main.rs").unwrap().contains("\"you\""));
    desk.undo(true);
    assert!(desk.file("README.md").unwrap().contains("three"));
    desk.undo(false);
    desk.undo(false);
    assert!(desk.file("README.md").unwrap().contains("A small app."));
}

#[test]
fn the_undo_of_one_turn_takes_back_that_turn_and_no_newer_one() {
    let desk = editing("change-turn");
    let turn_of = |line: &str, change: Value| {
        let turn = desk.begin(line, vec![calls(EDIT, change), says("했어요.")]);
        desk.end_of(&turn);
        turn
    };
    let undo = |turn: &Value, redo: bool| {
        let params = json!({ "turnId": turn, "redo": redo });
        call(&desk.core, "desk", "brain.undo", params).unwrap()
    };
    let first = turn_of("소개", edit("README.md", "A small app.", "one"));
    let second = turn_of("이름", edit("src/main.rs", "\"you\"", "\"me\""));
    let third = turn_of("소개 다시", edit("README.md", "one", "two"));

    let undone = undo(&second, false);
    assert_eq!(undone["request"], "이름");
    assert_eq!(undone["done"], json!(["src/main.rs"]));
    assert!(desk.file("src/main.rs").unwrap().contains("\"you\""));
    assert!(desk.file("README.md").unwrap().contains("two"));
    // Once taken back there is nothing of it left, and nothing of another turn goes in its place.
    assert_eq!(undo(&second, false), json!({ "done": [], "kept": [] }));
    assert_eq!(undo(&second, true)["done"], json!(["src/main.rs"]));
    assert!(desk.file("src/main.rs").unwrap().contains("\"me\""));

    // What a newer turn changed again stays as it is, and is named.
    let kept = undo(&first, false);
    assert_eq!(
        (&kept["done"], &kept["after"]),
        (&json!([]), &json!(["README.md"]))
    );
    assert!(desk.file("README.md").unwrap().contains("two"));
    undo(&third, false);
    undo(&first, false);
    assert!(desk.file("README.md").unwrap().contains("A small app."));
    assert_eq!(
        undo(&json!("turn-nobody-had"), false),
        json!({ "done": [], "kept": [] })
    );
}

#[test]
fn what_the_person_wrote_between_her_changes_comes_back_too() {
    let desk = editing("change-between");
    let app = desk.app();
    let core = desk.core.clone();
    // Between her two edits of one turn the file is saved by someone else.
    let steps = std::thread::spawn({
        let deliveries = core.events().subscribe_addressed();
        move || {
            wait_for(&deliveries, "work.files");
            put(&app, "README.md", "# 내 글\n");
        }
    });
    desk.say(
        "소개를 고쳐줘",
        vec![
            calls(EDIT, edit("README.md", "A small app.", "one")),
            calls(READ, json!({ "path": "README.md" })),
            says("음."),
        ],
    );
    steps.join().unwrap();
    desk.results();
    desk.runs(EDIT, edit("README.md", "내 글", "우리 글"));
    assert_eq!(desk.file("README.md").unwrap(), "# 우리 글\n");
    desk.undo(false);
    assert_eq!(desk.file("README.md").unwrap(), "# 내 글\n");
}

/// The home folder of some computers is a link: to another disk, or in `/tmp` on macOS.
#[cfg(unix)]
#[test]
fn an_undo_works_where_the_home_folder_is_a_link() {
    use std::os::unix::fs::symlink;
    let real = desk("change-linked").home;
    let link = real.with_extension("link");
    let _ = std::fs::remove_file(&link);
    symlink(&real, &link).unwrap();
    let desk = started(link);
    desk.give(APP, "edit");
    desk.runs(EDIT, edit("README.md", "A small app.", "one"));
    let new = json!({ "path": "docs/a/b.md", "content": "new\n" });
    desk.runs(WRITE, new);
    assert_eq!(desk.undo(false)["done"], json!(["docs/a/b.md"]));
    assert!(!desk.app().join("docs").exists());
    assert_eq!(desk.undo(false)["done"], json!(["README.md"]));
    assert!(desk.file("README.md").unwrap().contains("A small app."));

    // A folder below it that became a link since is another place, and nothing is changed there.
    desk.runs(EDIT, edit("src/main.rs", "\"you\"", "\"me\""));
    let moved = real.join("elsewhere");
    std::fs::rename(desk.app().join("src"), &moved).unwrap();
    symlink(&moved, desk.app().join("src")).unwrap();
    let undone = desk.undo(false);
    let why = undone["error"].as_str().unwrap();
    assert!(
        why.ends_with("was changed by someone else just now"),
        "{why}"
    );
    assert!(desk.file("src/main.rs").unwrap().contains("\"me\""));
}
