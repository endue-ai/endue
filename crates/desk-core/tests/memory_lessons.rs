//! What Eris learned, over the bridge (#1383, ADR 0667): memory.lessons.list under memory:read and
//! memory.lessons.forget under memory:write, on the lessons in the memory folder (ADR 0443).

mod support;

use std::path::Path;

use desk_core::Core;
use desk_memory::learned::{Lesson, Lessons, LocalLessons, MemoryLessonKind as Kind};
use serde_json::{Value, json};
use support::*;

const INSPECTOR: &str = "endue.memory";

fn read() -> Value {
    json!({ "permission": "memory:read" })
}

fn write() -> Value {
    json!({ "permission": "memory:write" })
}

fn core_on(home: &Path) -> Core {
    Core::new(roots(home)).with_memory_dir(home.join("data/memory"))
}

fn taught(home: &Path) -> Vec<String> {
    let store = LocalLessons::open(home.join("data/memory")).expect("the lessons");
    [
        Lesson::new(Kind::Word, "엘리스", "Eris"),
        Lesson::new(Kind::Word, "스택", "Slack"),
        Lesson::new(Kind::Preference, "browser", "Safari"),
    ]
    .into_iter()
    .map(|lesson| store.learn(lesson, "person").expect("learned").id)
    .collect()
}

fn ids(answer: &Value) -> Vec<String> {
    answer["lessons"]
        .as_array()
        .expect("lessons")
        .iter()
        .map(|lesson| lesson["id"].as_str().unwrap().to_owned())
        .collect()
}

fn code(error: desk_bridge::BridgeError) -> Value {
    serde_json::to_value(error.code).unwrap()
}

#[test]
fn listing_needs_memory_read_and_forgetting_memory_write() {
    let home = home("lessons-perms");
    let core = core_on(&home);
    let learned = taught(&home);
    let listing = json!({ "scope": read() });
    let refused = call(&core, INSPECTOR, "memory.lessons.list", listing.clone()).unwrap_err();
    assert_eq!(code(refused), "permission_denied");
    grant(&core, INSPECTOR, read());
    let listed = call(&core, INSPECTOR, "memory.lessons.list", listing).unwrap();
    assert_eq!(ids(&listed), learned);
    assert_eq!(listed["lessons"][0]["value"], "Eris");

    let forget = json!({ "all": true, "scope": write() });
    let refused = call(&core, INSPECTOR, "memory.lessons.forget", forget.clone()).unwrap_err();
    assert_eq!(code(refused), "permission_denied");
    grant(&core, INSPECTOR, write());
    let gone = call(&core, INSPECTOR, "memory.lessons.forget", forget).unwrap();
    assert_eq!(gone["forgotten"], 3);
}

#[test]
fn list_and_forget_one_kind_one_lesson_or_all() {
    let home = home("lessons-calls");
    let core = core_on(&home);
    grant(&core, "desk", read());
    grant(&core, "desk", write());
    let learned = taught(&home);
    let words = json!({ "what": "word", "scope": read() });
    let listed = call(&core, "desk", "memory.lessons.list", words.clone()).unwrap();
    assert_eq!(ids(&listed), learned[..2]);

    let one = json!({ "id": learned[0], "scope": write() });
    let gone = call(&core, "desk", "memory.lessons.forget", one.clone()).unwrap();
    assert_eq!(gone["forgotten"], 1);
    assert_eq!(
        call(&core, "desk", "memory.lessons.forget", one).unwrap()["forgotten"],
        0,
        "a lesson already forgotten is not forgotten twice"
    );
    let listed = call(&core, "desk", "memory.lessons.list", words).unwrap();
    assert_eq!(ids(&listed), learned[1..2]);

    let all_words = json!({ "all": true, "what": "word", "scope": write() });
    let gone = call(&core, "desk", "memory.lessons.forget", all_words).unwrap();
    assert_eq!(gone["forgotten"], 1);
    let everything = json!({ "scope": read() });
    let listed = call(&core, "desk", "memory.lessons.list", everything.clone()).unwrap();
    assert_eq!(ids(&listed), learned[2..]);
    let all = json!({ "all": true, "scope": write() });
    assert_eq!(
        call(&core, "desk", "memory.lessons.forget", all).unwrap()["forgotten"],
        1
    );
    let listed = call(&core, "desk", "memory.lessons.list", everything).unwrap();
    assert_eq!(listed["lessons"], json!([]));
    // What she learned is gone from this computer's file too, not only hidden.
    let folder = home.join("data/memory/lessons");
    for file in std::fs::read_dir(folder).expect("the folder").flatten() {
        let text = std::fs::read_to_string(file.path()).unwrap_or_default();
        assert!(!text.contains("Safari") && !text.contains("Eris"));
    }
}

#[test]
fn a_desk_without_memory_answers_unsupported() {
    let home = home("lessons-none");
    let core = Core::new(roots(&home));
    grant(&core, "desk", read());
    let failed = call(
        &core,
        "desk",
        "memory.lessons.list",
        json!({ "scope": read() }),
    )
    .unwrap_err();
    assert_eq!(code(failed), "unsupported");
}
