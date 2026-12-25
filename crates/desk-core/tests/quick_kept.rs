//! What the desk does for a line with no model is in her record too (ADR 0995), as the desk's: with
//! what was asked, done and said, whether it worked or not. A line her brain answers is kept once, as
//! hers, and is all a later turn is told of; what the person stopped is kept by nobody.

mod common;
mod echoing;
mod quick_desk;
mod support;

use std::sync::Arc;
use std::sync::mpsc::Receiver;

use common::Echo;
use desk_bridge::{MemoryEntry, MemoryEpisode, MemoryKind};
use desk_core::{Core, Delivery};
use echoing::{Echoing, echoing, last_context};
use quick_desk::*;
use serde_json::{Value, json};
use support::*;

/// The quick desk, keeping a memory; what each turn told its brain is kept too.
struct Desk {
    core: Arc<Core>,
    deliveries: Receiver<Delivery>,
    brain: Arc<Echoing>,
    _echo: Echo,
}

impl Desk {
    fn new(tag: &str) -> Self {
        let echo = Echo::start();
        let brain = echoing(&echo);
        let home = home(tag);
        let dir = home.join("data/memory");
        let tune = |core: Core| core.with_memory_dir(dir);
        let (core, deliveries) = desk_with(&home, brain.clone(), None, false, tune);
        Self {
            core,
            deliveries,
            brain,
            _echo: echo,
        }
    }

    fn say(&self, line: &str) -> Turn {
        say(&self.core, &self.deliveries, line, None)
    }

    /// Every turn kept, oldest first.
    fn kept(&self) -> Vec<MemoryEpisode> {
        let memory = self.core.memory().unwrap();
        let page = memory.list(Some(MemoryKind::Episode), 500, None).unwrap();
        let turns = page.entries.into_iter().rev();
        turns
            .map(|entry| match entry {
                MemoryEntry::MemoryEpisode(turn) => turn,
                MemoryEntry::MemoryFact(fact) => panic!("a fact among the turns: {fact:?}"),
            })
            .collect()
    }
}

/// A kept turn as who kept it, what was asked, what was said, and each step with whether it worked.
fn told(turn: &MemoryEpisode) -> (String, String, String, Vec<(String, bool)>) {
    let steps = turn.steps.iter().flatten();
    (
        turn.by.clone(),
        turn.asked.clone(),
        turn.answered.clone(),
        steps.map(|step| (step.command.clone(), step.ok)).collect(),
    )
}

fn by_the_desk(
    asked: &str,
    said: &str,
    steps: &[(&str, bool)],
) -> (String, String, String, Vec<(String, bool)>) {
    let steps = steps
        .iter()
        .map(|(act, ok)| (format!("{SYSTEM}.{act}"), *ok));
    ("desk".into(), asked.into(), said.into(), steps.collect())
}

#[test]
fn an_act_is_kept_by_the_desk_as_it_was_asked_and_answered() {
    let desk = Desk::new("kept-act");
    for (line, said, steps) in [
        ("소리 꺼 줘", "소리를 껐어요.", &[("mute", true)][..]),
        ("sound off", "Muted the sound.", &[("mute", true)]),
        // Several in one line are one turn (ADR 0992).
        (
            "와이파이 끄고 소리 줄여 줘",
            "다 했어요.",
            &[("wifi", true), ("volume", true)],
        ),
    ] {
        let turn = desk.say(line);
        assert_eq!(turn.said, said, "{line}");
        let kept = desk.kept();
        assert_eq!(told(kept.last().unwrap()), by_the_desk(line, said, steps));
    }
    // The same line again is another turn: how often it is asked for is what the record is for.
    desk.say("소리 꺼 줘");
    desk.say("소리 꺼 줘");
    assert_eq!(desk.kept().len(), 5);
}

#[test]
fn an_act_that_fails_is_kept_as_one_that_did_not_work() {
    let desk = Desk::new("kept-failure");
    let mut fails =
        |_: &Value| json!({ "error": { "code": "failed", "message": "no sound card" } });
    let turn = say_to(&desk.core, &desk.deliveries, "소리 꺼 줘", None, &mut fails);
    assert!(!turn.completed, "{turn:?}");
    let kept = desk.kept();
    assert_eq!(kept.len(), 1);
    let (by, asked, _, steps) = told(&kept[0]);
    assert_eq!((by.as_str(), asked.as_str()), ("desk", "소리 꺼 줘"));
    assert_eq!(steps, [(format!("{SYSTEM}.mute"), false)]);
}

#[test]
fn a_line_her_brain_answers_is_kept_once_as_hers() {
    let desk = Desk::new("kept-hers");
    let turn = desk.say("다음 주 일정 어떻게 할까");
    assert!(turn.invoked.is_empty(), "{turn:?}");
    let kept: Vec<_> = desk.kept().iter().map(told).collect();
    let answer = "echo: 다음 주 일정 어떻게 할까".to_owned();
    let hers = (
        "eris".to_owned(),
        "다음 주 일정 어떻게 할까".to_owned(),
        answer,
        vec![],
    );
    assert_eq!(kept, [hers]);
}

#[test]
fn a_later_turn_is_told_of_her_own_turns_however_much_the_desk_did_since() {
    let desk = Desk::new("kept-context");
    for line in ["첫째 이야기", "둘째 이야기", "셋째 이야기"] {
        desk.say(line);
    }
    for _ in 0..4 {
        desk.say("소리 꺼 줘");
    }
    desk.say("넷째 이야기");
    let context = last_context(&desk.brain).unwrap();
    let asked: Vec<String> = context
        .episodes
        .unwrap()
        .into_iter()
        .map(|turn| turn.asked)
        .collect();
    assert_eq!(asked, ["셋째 이야기", "둘째 이야기", "첫째 이야기"]);
}

#[test]
fn what_the_person_stops_is_not_kept() {
    let desk = Desk::new("kept-stop");
    let mut stops = |invoked: &Value| {
        let params =
            json!({ "turnId": invoked["turn"], "scope": { "permission": "brain:converse" } });
        let stopped = call(&desk.core, "desk", "brain.stop", params).unwrap();
        assert_eq!(stopped["stopped"], true);
        json!({ "result": { "done": true } })
    };
    say_to(&desk.core, &desk.deliveries, "소리 꺼 줘", None, &mut stops);
    // The next line is after it, so the stopped one had its time.
    desk.say("소리 줄여 줘");
    let kept: Vec<String> = desk.kept().into_iter().map(|turn| turn.asked).collect();
    assert_eq!(kept, ["소리 줄여 줘"]);
}

#[test]
fn a_desk_with_no_memory_does_the_act_all_the_same() {
    let echo = Echo::start();
    let (core, deliveries) = desk("kept-nowhere", &echo, None);
    assert_eq!(
        say(&core, &deliveries, "소리 꺼 줘", None).said,
        "소리를 껐어요."
    );
    assert!(core.memory().is_none());
}
