//! Eris keeps what the person corrects and prefers, and finds it again by meaning (ADR 0619): every
//! brain is told to keep a correction or a preference as one fact; a turn's context recalls facts
//! by meaning as well as by word; "기억해: …" keeps a fact as the person's own act, at any level,
//! without the brain; "그거 잊어" forgets the fact just kept.

mod common;
mod echoing;
mod support;

use std::time::{Duration, SystemTime};

use common::Echo;
use desk_core::Core;
use desk_memory::Memory;
use echoing::*;
use serde_json::{Value, json};
use support::*;

fn facts(core: &Core) -> Vec<Value> {
    let params = json!({ "kind": "fact", "scope": { "permission": "memory:read" } });
    let listed = call(core, "desk", "memory.list", params).unwrap();
    listed["entries"].as_array().cloned().unwrap_or_default()
}

fn asked(brain: &Echoing) -> usize {
    brain.contexts.lock().unwrap().len()
}

#[test]
fn every_brain_is_told_to_keep_corrections_and_preferences() {
    let echo = Echo::start();
    let brain = echoing(&echo);
    let (core, deliveries) = core_on(brain.clone(), &home("corrections-rule"), true);
    say(&core, &deliveries, "hello there");
    let rule = context_facts(&brain)
        .into_iter()
        .find(|fact| fact.starts_with("desk.eris.memory: "))
        .expect("a desk with memory sends the rule");
    assert!(rule.contains("desk-remember"), "{rule}");
    assert!(rule.contains("기억해 둘게요"), "{rule}");
    let brain = echoing(&echo);
    let (core, deliveries) = core_on(brain.clone(), &home("corrections-no-memory"), false);
    say(&core, &deliveries, "hello there");
    let facts = context_facts(&brain);
    assert!(
        facts.iter().all(|f| !f.starts_with("desk.eris.memory")),
        "a desk without memory offers no desk-remember: {facts:?}"
    );
}

#[test]
fn a_turn_recalls_a_preference_by_meaning() {
    let echo = Echo::start();
    let brain = echoing(&echo);
    let (core, deliveries) = core_on(brain.clone(), &home("corrections-recall"), true);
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
        "Prefers pnpm over npm",
    ] {
        remember(&core, text);
    }
    say(&core, &deliveries, "의존성 하나 추가해 줘");
    let facts = context_facts(&brain);
    assert!(
        facts.iter().any(|f| f.ends_with(": Prefers pnpm over npm")),
        "{facts:?}"
    );
    assert!(
        facts.iter().all(|f| !f.ends_with(": Lives in Seoul")),
        "past eight facts only those that bear on the line: {facts:?}"
    );
}

#[test]
fn remember_colon_keeps_the_fact_at_every_level_without_the_brain() {
    let echo = Echo::start();
    let brain = echoing(&echo);
    let (core, deliveries) = core_on(brain.clone(), &home("corrections-keep"), true);
    let params = json!({ "key": "eris.approvals", "value": "every" });
    call(&core, "desk", "settings.set", params).unwrap();
    let (words, cards) = say(&core, &deliveries, "기억해: 회의록은 Notion에 정리");
    assert!(
        cards.is_empty(),
        "the person's own words need no card: {cards:?}"
    );
    assert!(words.contains("기억해 둘게요"), "{words}");
    assert_eq!(asked(&brain), 0, "the brain never hears it");
    let kept = facts(&core);
    assert_eq!(kept.len(), 1, "{kept:?}");
    assert_eq!(kept[0]["text"], "회의록은 Notion에 정리");
    assert_eq!(kept[0]["by"], "person");
    let (words, _) = say(&core, &deliveries, "Remember: I take my coffee black.");
    assert!(words.contains("I'll remember that"), "{words}");
    assert_eq!(facts(&core)[0]["text"], "I take my coffee black.");
    // Without the opening word and its mark, the line is the brain's.
    say(&core, &deliveries, "Remember that I prefer pnpm");
    assert_eq!(asked(&brain), 1);
    assert_eq!(facts(&core).len(), 2);
}

#[test]
fn forget_that_forgets_the_fact_just_kept() {
    let echo = Echo::start();
    let brain = echoing(&echo);
    let (core, deliveries) = core_on(brain.clone(), &home("corrections-forget"), true);
    remember(&core, "Lives in Seoul");
    say(&core, &deliveries, "기억해: 커피는 디카페인");
    let (words, _) = say(&core, &deliveries, "그거 잊어");
    assert!(words.contains("잊었어요"), "{words}");
    let left: Vec<Value> = facts(&core).iter().map(|f| f["text"].clone()).collect();
    assert_eq!(left, [json!("Lives in Seoul")]);
    say(&core, &deliveries, "remember: standups are at 10");
    let (words, _) = say(&core, &deliveries, "Forget that.");
    assert!(words.contains("Forgot"), "{words}");
    assert_eq!(facts(&core).len(), 1);
    assert_eq!(asked(&brain), 0, "neither line reached the brain");
}

#[test]
fn forget_that_with_nothing_kept_lately_goes_to_the_brain() {
    let echo = Echo::start();
    let brain = echoing(&echo);
    let home = home("corrections-forget-old");
    let dir = home.join("data/memory");
    let an_hour_ago = SystemTime::now() - Duration::from_secs(3600);
    let old = Memory::open(&dir).unwrap().with_clock(move || an_hour_ago);
    old.remember("Lives in Seoul", None, "eris").unwrap();
    drop(old);
    let (core, deliveries) = core_on(brain.clone(), &home, true);
    let (words, _) = say(&core, &deliveries, "그거 잊어");
    assert_eq!(asked(&brain), 1, "the brain hears the line");
    assert!(words.starts_with("echo:"), "{words}");
    assert_eq!(facts(&core).len(), 1, "nothing is forgotten");
}
