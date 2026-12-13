//! Recall by meaning (ADR 0619): a line finds the facts that share its words, then the facts that
//! name the same thing in other words, in Korean or English, from the concept table.

use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

use desk_bridge::{MemoryEntry, MemoryHit, MemoryKind};
use desk_memory::Memory;

fn folder(tag: &str) -> PathBuf {
    static NEXT: AtomicU64 = AtomicU64::new(0);
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let n = NEXT.fetch_add(1, Ordering::SeqCst);
    std::env::temp_dir().join(format!(
        "desk-memory-recall-{tag}-{}-{nanos}-{n}",
        std::process::id()
    ))
}

fn texts(hits: &[MemoryHit]) -> Vec<String> {
    hits.iter()
        .filter_map(|hit| match &hit.entry {
            MemoryEntry::MemoryFact(fact) => Some(fact.text.clone()),
            MemoryEntry::MemoryEpisode(_) => None,
        })
        .collect()
}

/// A memory with more facts than a turn carries, none of them about the test's subject.
fn crowded(tag: &str) -> Memory {
    let memory = Memory::open(folder(tag)).unwrap();
    for text in [
        "Lives in Seoul",
        "Has a dog named Bori",
        "Likes oat milk lattes",
        "사무실은 3층",
        "생일은 5월 2일",
        "Runs on Saturday mornings",
        "동생 이름은 지민",
        "Reads science fiction",
        "Takes the 7:40 train",
    ] {
        memory.remember(text, None, "eris").unwrap();
    }
    memory
}

#[test]
fn an_english_preference_is_found_from_a_korean_line_that_shares_no_word() {
    let memory = crowded("en-from-ko");
    memory
        .remember("Prefers pnpm over npm", None, "eris")
        .unwrap();
    let line = "의존성 하나 추가해 줘";
    let by_words = memory.search(line, Some(MemoryKind::Fact), 8).unwrap();
    assert!(
        texts(&by_words).is_empty(),
        "no word is shared: {by_words:?}"
    );
    let recalled = memory.recall(line, Some(MemoryKind::Fact), 8).unwrap();
    assert_eq!(texts(&recalled), ["Prefers pnpm over npm"]);
}

#[test]
fn a_korean_preference_is_found_from_an_english_line() {
    let memory = crowded("ko-from-en");
    memory
        .remember("회의 중에는 알림을 꺼 줘", None, "person")
        .unwrap();
    let recalled = memory
        .recall("I'm joining a call now", Some(MemoryKind::Fact), 8)
        .unwrap();
    assert_eq!(texts(&recalled), ["회의 중에는 알림을 꺼 줘"]);
    // Korean particles stay on the word: "폴더에" names the folder.
    memory
        .remember("Save new folders in ~/Work", None, "eris")
        .unwrap();
    let recalled = memory
        .recall("새 폴더를 어디에 만들까?", Some(MemoryKind::Fact), 8)
        .unwrap();
    assert!(
        texts(&recalled).contains(&"Save new folders in ~/Work".to_owned()),
        "{recalled:?}"
    );
}

#[test]
fn facts_that_share_the_lines_words_come_first() {
    let memory = crowded("order");
    memory
        .remember("Uses yarn in the old repository", None, "eris")
        .unwrap();
    memory
        .remember("Prefers pnpm over npm", None, "eris")
        .unwrap();
    let recalled = memory
        .recall("which pnpm version?", Some(MemoryKind::Fact), 8)
        .unwrap();
    assert_eq!(
        texts(&recalled),
        ["Prefers pnpm over npm", "Uses yarn in the old repository"],
        "the word match first, then the fact found by meaning"
    );
    let limited = memory
        .recall("which pnpm version?", Some(MemoryKind::Fact), 1)
        .unwrap();
    assert_eq!(texts(&limited), ["Prefers pnpm over npm"]);
    let unrelated = memory
        .recall("what a lovely afternoon", Some(MemoryKind::Fact), 8)
        .unwrap();
    assert!(texts(&unrelated).is_empty(), "{unrelated:?}");
}
