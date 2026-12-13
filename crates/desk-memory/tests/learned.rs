//! Acceptance tests of #970: what Eris learns is kept as versions two computers can merge, path
//! scores stay on this computer, and forgetting leaves a tombstone.

use std::fs;
use std::path::Path;
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, UNIX_EPOCH};

use desk_memory::learned::{
    Lesson, Lessons, LocalLessons, MemoryLessonKind as Kind, MemoryPathKind as PathKind,
    MemoryScope, TRUST_NEW, TRUST_UP, forgotten,
};
use desk_memory::{Memory, MemoryError};

fn folder(name: &str) -> std::path::PathBuf {
    let dir = std::env::temp_dir().join(format!("desk-learned-{name}-{}", std::process::id()));
    let _ = fs::remove_dir_all(&dir);
    dir
}

/// A store whose clock moves one second per reading.
fn open(dir: &Path) -> LocalLessons {
    let ticks = Arc::new(AtomicU64::new(0));
    LocalLessons::open(dir)
        .expect("the store opens")
        .with_clock(move || {
            UNIX_EPOCH + Duration::from_secs(1_800_000_000 + ticks.fetch_add(1, Ordering::SeqCst))
        })
}

#[test]
fn a_lesson_is_kept_with_what_a_merge_needs_and_survives_a_reopen() {
    let dir = folder("kept");
    let store = open(&dir);
    let word = store
        .learn(Lesson::new(Kind::Word, "스택", "Slack").lang("ko"), "eris")
        .expect("learned");
    assert!(word.id.starts_with("les_"));
    assert_eq!(
        (word.device.as_str(), word.clock, word.trust),
        (store.device(), 1, TRUST_NEW)
    );
    assert_eq!(word.scope, MemoryScope::Portable);
    assert!(word.device.starts_with("dev_") && !word.updated.is_empty());

    let phrase = Lesson::new(Kind::Phrase, "회의 준비", "")
        .steps(vec!["왼쪽 절반".into(), "방해 금지 켜".into()]);
    let phrase = store.learn(phrase, "person").expect("learned");
    assert_eq!(phrase.clock, 2);

    let again = open(&dir);
    assert_eq!(again.device(), store.device());
    assert_eq!(again.lessons(None).expect("read"), [word.clone(), phrase]);
    assert_eq!(again.lessons(Some(Kind::Word)).expect("read"), [word]);
    let _ = fs::remove_dir_all(dir);
}

#[test]
fn learning_the_same_thing_again_is_one_lesson_that_is_trusted_more() {
    let dir = folder("again");
    let store = open(&dir);
    let first = store
        .learn(Lesson::new(Kind::Word, "스택", "Slack"), "eris")
        .expect("learned");
    let second = store
        .learn(Lesson::new(Kind::Word, " 스택 ", "Stocks"), "person")
        .expect("learned");
    assert_eq!(second.id, first.id);
    assert_eq!(
        (second.value.as_str(), second.trust, second.by.as_str()),
        ("Stocks", TRUST_NEW + TRUST_UP, "person")
    );
    assert_eq!(second.at, first.at);
    // The same word in one app is another lesson.
    let in_app = store
        .learn(
            Lesson::new(Kind::Word, "스택", "Stack").app("com.apple.dt.Xcode"),
            "eris",
        )
        .expect("learned");
    assert_ne!(in_app.id, first.id);
    assert_eq!(store.lessons(None).expect("read").len(), 2);
    let _ = fs::remove_dir_all(dir);
}

#[test]
fn a_lesson_that_keeps_failing_is_no_longer_used_and_a_forgotten_one_stays_gone() {
    let dir = folder("judge");
    let store = open(&dir);
    let recipe = Lesson::new(Kind::Recipe, "back", "keys: cmd+[")
        .app("com.apple.Safari")
        .on_this_device();
    let recipe = store.learn(recipe, "eris").expect("learned");
    assert_eq!(recipe.scope, MemoryScope::Device);
    assert_eq!(
        store.judge(&recipe.id, true).expect("judged").trust,
        TRUST_NEW + TRUST_UP
    );
    let mut trust = TRUST_NEW + TRUST_UP;
    while trust > 0 {
        trust = store.judge(&recipe.id, false).expect("judged").trust;
    }
    assert!(store.lessons(None).expect("read").is_empty());

    let word = store
        .learn(Lesson::new(Kind::Word, "스택", "Slack"), "eris")
        .expect("learned");
    assert!(store.forget_lesson(&word.id).expect("forgotten"));
    assert!(!store.forget_lesson(&word.id).expect("already gone"));
    assert!(matches!(
        store.judge(&word.id, true),
        Err(MemoryError::NotFound(_))
    ));
    assert!(open(&dir).lessons(None).expect("read").is_empty());
    // The tombstone holds no learned words.
    let file = fs::read_to_string(
        dir.join("lessons")
            .join(format!("{}.jsonl", store.device())),
    )
    .expect("the file");
    let last = file.lines().last().expect("a line");
    assert!(
        last.contains("\"gone\":true") && !last.contains("Slack"),
        "{last}"
    );
    // Learning it again after forgetting is a new lesson.
    assert_ne!(
        store
            .learn(Lesson::new(Kind::Word, "스택", "Slack"), "eris")
            .expect("learned")
            .id,
        word.id
    );
    let _ = fs::remove_dir_all(dir);
}

#[test]
fn two_computers_that_take_each_others_files_read_the_same_lessons() {
    let (a_dir, b_dir) = (folder("merge-a"), folder("merge-b"));
    let (a, b) = (open(&a_dir), open(&b_dir));
    assert_ne!(a.device(), b.device());
    let word = a
        .learn(Lesson::new(Kind::Word, "스택", "Slack"), "eris")
        .expect("learned");
    a.learn(
        Lesson::new(Kind::Preference, "browser.side", "left"),
        "eris",
    )
    .expect("learned");
    b.learn(Lesson::new(Kind::Word, "줌", "Zoom"), "eris")
        .expect("learned");

    let sync = |from: &Path, to: &Path| {
        fs::create_dir_all(to.join("lessons")).expect("the folder");
        for entry in fs::read_dir(from.join("lessons"))
            .expect("the folder")
            .flatten()
        {
            fs::copy(entry.path(), to.join("lessons").join(entry.file_name())).expect("copied");
        }
    };
    sync(&a_dir, &b_dir);
    // B changes A's lesson and forgets A's preference, after seeing them.
    let changed = b
        .learn(Lesson::new(Kind::Word, "스택", "Stack Overflow"), "person")
        .expect("learned");
    assert_eq!(changed.id, word.id);
    assert!(changed.clock > word.clock);
    let preference = b.lessons(Some(Kind::Preference)).expect("read").remove(0);
    assert!(b.forget_lesson(&preference.id).expect("forgotten"));
    sync(&b_dir, &a_dir);
    sync(&a_dir, &b_dir);

    let (from_a, from_b) = (
        a.lessons(None).expect("read"),
        b.lessons(None).expect("read"),
    );
    assert_eq!(from_a, from_b);
    let values: Vec<&str> = from_a.iter().map(|lesson| lesson.value.as_str()).collect();
    assert_eq!(values, ["Stack Overflow", "Zoom"]);
    // A device's next write is after everything it has seen.
    let next = a
        .learn(Lesson::new(Kind::Word, "아크", "Arc"), "eris")
        .expect("learned");
    assert!(next.clock > changed.clock);
    // Compacting drops A's history and changes nothing that is read.
    a.compact().expect("compacted");
    assert_eq!(open(&a_dir).lessons(None).expect("read").len(), 3);
    for dir in [a_dir, b_dir] {
        let _ = fs::remove_dir_all(dir);
    }
}

#[test]
fn the_path_that_works_most_often_then_fastest_is_tried_first() {
    let dir = folder("scores");
    let store = open(&dir);
    let safari = "com.apple.Safari";
    assert!(store.ranking(safari, "back").expect("ranked").is_empty());
    for ms in [40, 30, 50] {
        store
            .score(safari, "back", PathKind::Keys, true, ms)
            .expect("scored");
    }
    store
        .score(safari, "back", PathKind::Menu, true, 120)
        .expect("scored");
    store
        .score(safari, "back", PathKind::Api, false, 5)
        .expect("scored");
    store
        .score(safari, "back", PathKind::Api, true, 10)
        .expect("scored");
    store
        .score(safari, "reload", PathKind::Eris, true, 900)
        .expect("scored");
    store
        .score("com.apple.finder", "back", PathKind::Element, true, 1)
        .expect("scored");
    assert_eq!(
        store.ranking(safari, "back").expect("ranked"),
        [PathKind::Keys, PathKind::Menu, PathKind::Api]
    );
    // Scores stay in the folder that never syncs.
    assert!(dir.join("local").join("scores.jsonl").exists());
    assert!(!dir.join("lessons").exists());
    let _ = fs::remove_dir_all(dir);
}

#[test]
fn forgetting_a_fact_or_an_episode_leaves_a_tombstone_and_old_folders_still_read() {
    let dir = folder("gone");
    // A folder written before this change: facts only.
    fs::create_dir_all(&dir).expect("the folder");
    fs::write(
        dir.join("facts.yaml"),
        "version: 0\nfacts:\n  - text: Reviews PRs in the morning.\n",
    )
    .expect("written");
    let memory = Memory::open(&dir).expect("an old folder opens");
    assert!(forgotten(&dir).is_empty());
    let fact = memory
        .remember("Prefers pnpm.", None, "eris")
        .expect("kept");
    memory
        .record("what time is it", "nine", Vec::new(), "eris")
        .expect("kept");
    assert_eq!(memory.forget(&fact.id).expect("forgotten"), 1);
    assert_eq!(memory.forget("fact_missing00").expect("nothing"), 0);
    let gone = forgotten(&dir);
    assert_eq!(gone.len(), 1);
    assert_eq!(gone[0].id, fact.id);
    assert_eq!(gone[0].device, open(&dir).device());
    assert_eq!(memory.forget_all(None).expect("forgotten"), 2);
    assert_eq!(forgotten(&dir).len(), 3);
    // Bad input is refused before anything is written.
    let store = open(&dir);
    assert!(matches!(
        store.learn(Lesson::new(Kind::Word, "  ", "x"), "eris"),
        Err(MemoryError::Invalid(_))
    ));
    let _ = fs::remove_dir_all(dir);
}

#[test]
fn kept_lists_every_standing_lesson_and_forgetting_them_all_leaves_only_tombstones() {
    // #1383: the person sees and erases what Eris learned (ADR 0667).
    let dir = folder("kept-all");
    let store = open(&dir);
    let word = store
        .learn(
            Lesson::new(Kind::Word, "엘리스", "Eris").lang("ko"),
            "person",
        )
        .expect("learned");
    let doubted = store
        .learn(Lesson::new(Kind::Word, "스택", "Slack"), "eris")
        .expect("learned");
    let choice = store
        .learn(Lesson::new(Kind::Preference, "browser", "Safari"), "eris")
        .expect("learned");
    for _ in 0..2 {
        store.judge(&doubted.id, false).expect("judged");
    }
    // A lesson no longer believed is not used, but it is still kept about the person.
    assert_eq!(store.lessons(Some(Kind::Word)).expect("read").len(), 1);
    let kept: Vec<String> = store.kept(None).into_iter().map(|l| l.id).collect();
    assert_eq!(
        kept,
        [word.id.clone(), doubted.id.clone(), choice.id.clone()]
    );
    assert_eq!(store.kept(Some(Kind::Preference)).len(), 1);

    assert_eq!(store.forget_lessons(Some(Kind::Word)).expect("forgot"), 2);
    assert_eq!(store.kept(None).len(), 1);
    assert_eq!(store.forget_lessons(None).expect("forgot"), 1);
    assert_eq!(store.forget_lessons(None).expect("nothing left"), 0);
    assert!(open(&dir).kept(None).is_empty(), "they do not come back");

    // This computer's file keeps no older version of what was learned.
    let own = fs::read_to_string(
        dir.join("lessons")
            .join(format!("{}.jsonl", store.device())),
    )
    .expect("the file");
    assert!(!own.contains("Eris") && !own.contains("Safari") && !own.contains("Slack"));
    assert_eq!(own.lines().count(), 3, "one tombstone a lesson");
    let _ = fs::remove_dir_all(dir);
}

#[test]
fn forgetting_one_lesson_for_good_drops_its_older_versions() {
    let dir = folder("kept-one");
    let store = open(&dir);
    let word = store
        .learn(Lesson::new(Kind::Word, "노션", "Notion"), "person")
        .expect("learned");
    store
        .learn(Lesson::new(Kind::Word, "노션", "Notion"), "person")
        .expect("learned again");
    assert!(store.forget_for_good(&word.id).expect("forgot"));
    assert!(!store.forget_for_good(&word.id).expect("already gone"));
    let own = fs::read_to_string(
        dir.join("lessons")
            .join(format!("{}.jsonl", store.device())),
    )
    .expect("the file");
    assert!(!own.contains("Notion"));
    assert_eq!(own.lines().count(), 1);
    let _ = fs::remove_dir_all(dir);
}
