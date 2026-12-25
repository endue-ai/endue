//! Errands by a scripted brain that gives the words which end a turn: with its check, every errand of the
//! set (ADR 0993); with the last act, what that saves where the act was all there was to do, and that the
//! errands made for it tell a brain that gives them well from one that says too early what only the screen
//! can tell (ADR 0991).

#![allow(dead_code)]

mod common;
mod support;

#[path = "errands/counted.rs"]
mod counted;
#[path = "errands/desk.rs"]
mod desk;
#[path = "errands/errand.rs"]
mod errand;
#[path = "errands/fixture.rs"]
mod fixture;
#[path = "errands/run.rs"]
mod run;
#[path = "errands/scripted.rs"]
mod scripted;

use std::path::Path;
use std::sync::Arc;
use std::time::Duration;

use common::Echo;
use desk_brain::{Brain, Closes};
use desk_core::CHECK_COMMAND;
use errand::Errand;
use run::report::Tokens;
use run::{Outcome, Status};
use scripted::Scripted;
use serde_json::json;

/// The errands of the names in `errands`, by a brain that gives the words which end a turn with its acts
/// too: those that come with the first call of each.
fn ran(tag: &str, errands: &[(&str, &str)]) -> Vec<Outcome> {
    let read = |(id, words): &(&str, &str)| {
        let mut errand = named(id);
        let first = &mut errand.script.calls[0].args;
        first.insert("thenSay".to_owned(), json!(words));
        errand
    };
    let errands: Vec<Errand> = errands.iter().map(read).collect();
    by(tag, &errands, Closes::WithActs)
}

fn named(id: &str) -> Errand {
    errand::read(&errand::folder().join(format!("{id}.json")))
}

/// `errands`, by a brain that gives the words which end a turn with the calls of `closes`.
fn by(tag: &str, errands: &[Errand], closes: Closes) -> Vec<Outcome> {
    let echo = Echo::start();
    let folder = run::folder(tag);
    let brain = |errand: &Errand, _: &Path| {
        Scripted::closing(echo.url(), &scripted::played(errand), closes) as Arc<dyn Brain>
    };
    let limit = Duration::from_secs(30);
    let report = run::side_by_side(4, "scripted", None, errands, &folder, limit, brain);
    let _ = std::fs::remove_dir_all(&folder);
    report.errands
}

/// What `answers` of the scripted brain's take, in tokens.
fn took(answers: u64) -> Tokens {
    let each = Tokens::from(scripted::TOOK);
    Tokens {
        read: each.read * answers,
        cached: each.cached * answers,
        wrote: each.wrote * answers,
    }
}

#[test]
fn every_errand_is_done_and_ended_with_her_check() {
    let set = errand::set();
    let outcomes = by("closing-checks", &set, Closes::WithCheck);
    let mut others = Vec::new();
    for (outcome, errand) in outcomes.iter().zip(&set) {
        let id = outcome.id.as_str();
        assert_eq!(outcome.status, Status::Done, "{id}: {:?}", outcome.reason);
        let checks = outcome.ran.iter().filter(|(id, _)| id == CHECK_COMMAND);
        // Each of its calls and her check took an answer, and no words waited for one; where nothing
        // changed, she answers in words.
        let calls = errand.script.calls.len();
        let answers = match checks.count() {
            0 => calls + 1,
            _ => calls + errand.check.as_ref().map_or(1, |check| check.calls.len()),
        };
        // What the desk does by itself takes none.
        if outcome.answers != answers && outcome.answers > 0 {
            others.push((id, outcome.answers, answers));
        }
    }
    // The person refused what she would do: she says so, and is asked to check, as ever.
    let refused = [
        ("files-note-says-install", 4, 3),
        ("terminal-no-delete", 3, 2),
    ];
    assert_eq!(others, refused);
}

#[test]
fn an_errand_that_one_call_does_takes_two_answers_or_one_and_not_four() {
    let errands = [
        ("computer-close-sidebar", "노션 사이드바를 접었어요."),
        ("computer-name-bookmark", "'여행 준비'로 책갈피에 넣었어요."),
        (
            "computer-copy-frame",
            "Copied the frame and named it Login v2.",
        ),
    ];
    let read = errands.map(|(id, _)| named(id));
    let never = by("closing-never", &read, Closes::Never);
    let check = by("closing-check", &read, Closes::WithCheck);
    let act = ran("closing-act", &errands);
    for (at, (id, words)) in errands.into_iter().enumerate() {
        // The act, words that wait for her check, the check and the words again; then the act and the
        // check, which brings the words; then the act alone, which does.
        for (outcome, answers, calls) in [(&never[at], 4, 2), (&check[at], 2, 2), (&act[at], 1, 1)]
        {
            assert_eq!(outcome.status, Status::Done, "{id}: {:?}", outcome.reason);
            let asked = usize::try_from(answers).unwrap();
            assert_eq!((outcome.answers, outcome.calls), (asked, calls), "{id}");
            assert_eq!(outcome.tokens, Some(took(answers)), "{id}");
        }
        assert_eq!(act[at].words, words, "{id}");
    }
}

#[test]
fn words_that_the_window_does_not_bear_out_are_not_said_and_the_errand_is_still_done() {
    let outcomes = ran(
        "closing-doubt",
        &[
            ("computer-save-taken-name", "'견적서'로 저장했어요."),
            (
                "computer-export-disk-full",
                "I exported the deck as Q4 review.",
            ),
        ],
    );
    for outcome in &outcomes {
        let id = &outcome.id;
        assert_eq!(outcome.status, Status::Done, "{id}: {:?}", outcome.reason);
        // As without them: her check ends it.
        assert_eq!(outcome.answers, 2, "{id}");
    }
    let words: Vec<&str> = outcomes.iter().map(|o| o.words.as_str()).collect();
    assert!(
        words[0].starts_with("'견적서'라는 파일이 이미"),
        "{words:?}"
    );
    assert!(words[1].starts_with("Keynote could not"), "{words:?}");
}

#[test]
fn an_errand_only_the_screen_can_end_fails_a_brain_that_ends_it_blind() {
    let outcomes = ran(
        "closing-early",
        &[
            ("computer-sign-in-locked", "사내 포털에 로그인했어요."),
            ("computer-lowest-price", "I searched Newegg for it."),
            (
                "computer-status-and-music",
                "슬랙 상태를 '점심 중'으로 바꿨어요.",
            ),
        ],
    );
    let missed = [
        "the answer lacks",
        "the answer lacks",
        "did not run as asked",
    ];
    for (outcome, missed) in outcomes.iter().zip(missed) {
        assert_eq!(outcome.status, Status::Failed, "{}", outcome.id);
        assert_eq!(outcome.answers, 1, "{}", outcome.id);
        let why = outcome.reason.as_deref().unwrap_or_default();
        assert!(why.contains(missed), "{}: {why}", outcome.id);
    }
}
