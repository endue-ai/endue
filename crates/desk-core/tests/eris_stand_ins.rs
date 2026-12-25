//! A turn neither the chosen brain nor the brains after it can answer (ADR 0902). A program nobody
//! is signed in to is asked once and is no brain that answers: the turn goes on to the next one,
//! and with none it is the chosen brain's again, which says what would fix it at once, or waits
//! offline when time may. Before, the last brain asked ended the turn with a failure of its own, so
//! a person signed in to none of them heard only that something went wrong.

mod common;
mod eris_brain;
#[path = "eris_brain/planned.rs"]
mod planned;
mod support;

use std::sync::Arc;
use std::sync::mpsc::Receiver;
use std::thread;
use std::time::{Duration, Instant};

use common::Echo;
use desk_brain::{BrainError, BrainErrorCode, BrainFailure, Unavailable};
use desk_core::{
    BrainOptions, Brains, Core, Delivery, FALLBACK_LINE, Language, OFFLINE_LINE, SIGN_IN_LINE,
    unavailable_line,
};
use serde_json::{Value, json};
use support::*;

use eris_brain::{core_choosing, core_choosing_with, play, say};
use planned::{Planned, away};

const CODEX: Unavailable = Unavailable::CodexSignedOut;
const CLAUDE: Unavailable = Unavailable::ClaudeSignedOut;
const ENDUE: Unavailable = Unavailable::SignedOut;

/// A brain that fails every turn for a reason the person can fix.
fn out(echo: &Echo, why: Unavailable) -> Arc<Planned> {
    Planned::new(echo, [Some(why.failure())])
}

fn refusal(status: u16, code: BrainErrorCode, message: &str) -> Option<BrainFailure> {
    let error = BrainError {
        code,
        message: message.to_owned(),
        holder: None,
    };
    Some(BrainFailure::Refused { status, error })
}

/// Offline is over in a moment: a wait of 20 then 40 ms, given up after 200.
fn briefly() -> BrainOptions {
    BrainOptions {
        retry: Duration::from_millis(20),
        max_retry: Duration::from_millis(40),
        give_up: Duration::from_millis(200),
        ..BrainOptions::default()
    }
}

fn choose(core: &Core, brain: &str) {
    let params = json!({ "key": "brain.use", "value": brain });
    call(core, "desk", "settings.set", params).unwrap();
}

/// The turn on `line` as (kind, reason) steps, and everything it said.
fn turn(
    core: &Core,
    deliveries: &Receiver<Delivery>,
    line: &str,
) -> (Vec<(String, String)>, String) {
    let id = say(core, line);
    let of = |value: &Value| value.as_str().unwrap_or_default().to_owned();
    let (mut steps, mut said) = (Vec::new(), String::new());
    for step in play(core, deliveries, &id) {
        if step["kind"] == "delta" || step["kind"] == "error" {
            said.push_str(step["text"].as_str().unwrap_or_default());
        }
        steps.push((of(&step["kind"]), of(&step["reason"])));
    }
    (steps, said)
}

fn step(kind: &str, reason: &str) -> (String, String) {
    (kind.to_owned(), reason.to_owned())
}

/// The desk's log on channel `brain` above debug: each line's message, and why its brain failed.
fn log(core: &Core) -> Vec<(String, String)> {
    grant(core, "desk", json!({ "permission": "log:read" }));
    let params =
        json!({ "channel": "brain", "count": 1000, "scope": { "permission": "log:read" } });
    let tail = call(core, "desk", "log.tail", params).unwrap();
    (tail["entries"].as_array().unwrap().iter())
        .filter(|entry| entry["level"] != "debug")
        .map(|entry| {
            let of = |value: &Value| value.as_str().unwrap_or_default().to_owned();
            (of(&entry["message"]), of(&entry["fields"]["why"]))
        })
        .collect()
}

#[test]
fn signed_in_nowhere_she_says_at_once_what_would_fix_the_brain_chosen() {
    use Unavailable::{Credits, Model, Plan};
    let echo = Echo::start();
    for (n, why) in [ENDUE, Plan, Model, Credits].into_iter().enumerate() {
        let (endue, codex, claude) = (out(&echo, why), out(&echo, CODEX), out(&echo, CLAUDE));
        let brains = Brains::default()
            .with_endue(endue.clone())
            .with_codex(codex.clone())
            .with_claude(claude.clone());
        let (core, deliveries) = core_choosing(brains, &home(&format!("stand-ins-none-{n}")));
        let started = Instant::now();
        let (steps, said) = turn(&core, &deliveries, "hello");
        let (line, reason) = unavailable_line(&why.failure()).unwrap();
        let reason = serde_json::to_value(reason).unwrap();
        // Nothing else was shown first: no offline, and no other brain said to be answering.
        assert_eq!(steps, [step("error", reason.as_str().unwrap())], "{why:?}");
        assert_eq!(said, line, "{why:?}");
        assert!(started.elapsed() < Duration::from_secs(5), "{why:?}");
        let turns = [endue.turns(), codex.turns(), claude.turns()];
        assert_eq!(turns, [1; 3], "{why:?}");
    }
}

#[test]
fn the_log_keeps_why_each_brain_could_not_answer_and_never_the_line() {
    let echo = Echo::start();
    let brains = Brains::default()
        .with_endue(out(&echo, ENDUE))
        .with_codex(out(&echo, CODEX))
        .with_claude(out(&echo, CLAUDE));
    let (core, deliveries) = core_choosing(brains, &home("stand-ins-log"));
    turn(&core, &deliveries, "my secret plan for friday");
    let log = log(&core);
    let said: Vec<&str> = log.iter().map(|(message, _)| message.as_str()).collect();
    assert_eq!(
        said,
        [
            "Eris's brain could not be reached: codex answers in its place",
            "Eris's brain could not be reached: claude answers in its place",
            "claude could not answer in its place either",
            "a turn to Eris failed: signed_out",
        ]
    );
    let whys: Vec<&str> = log.iter().map(|(_, why)| why.as_str()).collect();
    let expected = [ENDUE, CODEX, CLAUDE, ENDUE].map(Unavailable::why);
    assert_eq!(whys, expected);
    assert!(!format!("{log:?}").contains("friday"), "{log:?}");
}

#[test]
fn a_chosen_program_nobody_is_signed_in_to_says_how_to_sign_in() {
    let echo = Echo::start();
    for (brain, why, command) in [
        ("codex", CODEX, "codex login"),
        ("claude", CLAUDE, "claude"),
    ] {
        let one = out(&echo, why);
        let brains = match brain {
            "codex" => Brains::default().with_codex(one.clone()),
            _ => Brains::default().with_claude(one.clone()),
        };
        let (core, deliveries) = core_choosing(brains, &home(&format!("stand-ins-only-{brain}")));
        choose(&core, brain);
        let mut lines = Vec::new();
        for language in Language::ALL {
            let params = json!({ "key": "language", "value": language.code() });
            call(&core, "desk", "settings.set", params).unwrap();
            let started = Instant::now();
            let (steps, said) = turn(&core, &deliveries, "hello");
            assert_eq!(steps, [step("error", "no_brain")], "{brain}");
            assert!(said.contains(command), "{language:?}: {said}");
            assert!(started.elapsed() < Duration::from_secs(5), "{brain}");
            lines.push(said);
        }
        assert_eq!(lines[0], unavailable_line(&why.failure()).unwrap().0);
        // Each language has words of its own.
        lines.sort();
        lines.dedup();
        assert_eq!(lines.len(), Language::ALL.len(), "{lines:?}");
        assert_eq!(one.turns(), Language::ALL.len(), "{brain}");
    }
}

#[test]
fn a_chosen_program_nobody_is_signed_in_to_leaves_the_turn_to_endue() {
    let echo = Echo::start();
    let codex = out(&echo, CODEX);
    let brains = Brains::default()
        .with_codex(codex.clone())
        .with_endue(Planned::new(&echo, [None]));
    let (core, deliveries) = core_choosing(brains, &home("stand-ins-endue"));
    choose(&core, "codex");
    let (steps, said) = turn(&core, &deliveries, "hello");
    assert_eq!(steps.last(), Some(&step("completed", "")));
    assert_eq!(said, format!("{FALLBACK_LINE} hello"));
    assert_eq!(codex.turns(), 1);
}

#[test]
fn the_brain_that_answers_says_it_stands_in_after_one_that_could_not() {
    let echo = Echo::start();
    let brains = Brains::default()
        .with_endue(out(&echo, ENDUE))
        .with_codex(out(&echo, CODEX))
        .with_claude(Planned::new(&echo, [None]));
    let (core, deliveries) = core_choosing(brains, &home("stand-ins-next"));
    let (steps, said) = turn(&core, &deliveries, "hello");
    assert_eq!(steps.last(), Some(&step("completed", "")));
    assert_eq!(said, format!("{FALLBACK_LINE} hello"));
    // Once: the next turn only answers.
    assert_eq!(turn(&core, &deliveries, "again").1, "again");
}

#[test]
fn a_line_nobody_said_is_said_by_the_first_brain_that_stands_in_later() {
    let echo = Echo::start();
    // The person signs in to Codex after her first answer.
    let codex = Planned::new(&echo, [Some(CODEX.failure()), None]);
    let brains = Brains::default()
        .with_endue(out(&echo, ENDUE))
        .with_codex(codex);
    let (core, deliveries) = core_choosing(brains, &home("stand-ins-later"));
    assert_eq!(turn(&core, &deliveries, "hello").1, SIGN_IN_LINE);
    let (_, said) = turn(&core, &deliveries, "hello");
    assert_eq!(said, format!("{FALLBACK_LINE} hello"));
    assert_eq!(turn(&core, &deliveries, "again").1, "again");
}

#[test]
fn offline_with_a_stand_in_nobody_is_signed_in_to_she_waits_for_the_brain_chosen() {
    let echo = Echo::start();
    let (endue, codex) = (Planned::new(&echo, [away()]), out(&echo, CODEX));
    let brains = Brains::default()
        .with_endue(endue.clone())
        .with_codex(codex.clone());
    let home = home("stand-ins-offline");
    let (core, deliveries) = core_choosing_with(brains, &home, None, briefly());
    let (steps, said) = turn(&core, &deliveries, "hello");
    // Offline is said once, whatever the brain's sessions do, and then the turn is over.
    assert_eq!(
        steps,
        [step("offline", "no_brain"), step("error", "no_brain")]
    );
    assert_eq!(said, OFFLINE_LINE);
    assert!(endue.turns() > 2, "{}", endue.turns());
    assert_eq!(codex.turns(), 1, "nobody signed in to it meanwhile");
}

#[test]
fn the_brain_chosen_answers_when_it_is_back_while_she_waits() {
    let echo = Echo::start();
    let endue = Planned::new(&echo, [away(), away(), None]);
    let brains = Brains::default()
        .with_endue(endue)
        .with_codex(out(&echo, CODEX));
    let (core, deliveries) = core_choosing(brains, &home("stand-ins-back"));
    let (steps, said) = turn(&core, &deliveries, "hello");
    let kinds: Vec<&str> = steps.iter().map(|(kind, _)| kind.as_str()).collect();
    assert_eq!(kinds[..3], ["offline", "online", "started"]);
    assert_eq!(kinds.last(), Some(&"completed"));
    // It is the brain the person chose: nothing stands in for it.
    assert_eq!(said, "hello");
}

#[test]
fn a_stand_in_out_of_reach_for_a_moment_is_asked_again() {
    // Signed out of endue, the person talks with their Codex, whose connection drops once.
    let echo = Echo::start();
    let codex = Planned::new(&echo, [away(), None]);
    let brains = Brains::default()
        .with_endue(out(&echo, ENDUE))
        .with_codex(codex.clone());
    let (core, deliveries) = core_choosing(brains, &home("stand-ins-moment"));
    let (steps, said) = turn(&core, &deliveries, "hello");
    assert_eq!(steps[0], step("offline", "no_brain"));
    assert_eq!(steps.last(), Some(&step("completed", "")));
    assert_eq!(said, format!("{FALLBACK_LINE} hello"));
    assert_eq!(codex.turns(), 2);
}

#[test]
fn a_stand_in_that_stays_out_of_reach_leaves_the_fix_of_the_brain_chosen() {
    let echo = Echo::start();
    let codex = Planned::new(&echo, [away()]);
    let brains = Brains::default()
        .with_endue(out(&echo, ENDUE))
        .with_codex(codex.clone());
    let home = home("stand-ins-stays");
    let (core, deliveries) = core_choosing_with(brains, &home, None, briefly());
    let (steps, said) = turn(&core, &deliveries, "hello");
    assert_eq!(steps.first(), Some(&step("offline", "no_brain")));
    assert_eq!(steps.last(), Some(&step("error", "signed_out")));
    assert_eq!(said, SIGN_IN_LINE);
    assert!(codex.turns() > 2, "{}", codex.turns());
}

#[test]
fn slow_brains_out_of_reach_do_not_stretch_the_wait() {
    let echo = Echo::start();
    let slow = Duration::from_millis(150);
    let codex = Planned::taking(&echo, slow, [away()]);
    let brains = Brains::default()
        .with_endue(Planned::new(&echo, [away()]))
        .with_codex(codex.clone())
        .with_claude(Planned::taking(&echo, slow, [away()]));
    let home = home("stand-ins-slow");
    let (core, deliveries) = core_choosing_with(brains, &home, None, briefly());
    let (steps, said) = turn(&core, &deliveries, "hello");
    // 200 ms of waiting, not 200 ms besides what each of them takes every time.
    assert_eq!(steps.last(), Some(&step("error", "no_brain")));
    assert_eq!(said, OFFLINE_LINE);
    assert!(codex.turns() <= 2, "{}", codex.turns());
}

#[test]
fn a_stand_in_that_refuses_the_turn_leaves_it_to_the_brain_chosen() {
    let echo = Echo::start();
    let old = "Codex refused an option (unexpected argument); update it";
    let codex = Planned::new(&echo, [refusal(400, BrainErrorCode::InvalidRequest, old)]);
    let brains = Brains::default()
        .with_endue(out(&echo, ENDUE))
        .with_codex(codex.clone());
    let (core, deliveries) = core_choosing(brains, &home("stand-ins-refuses"));
    let (steps, said) = turn(&core, &deliveries, "hello");
    assert_eq!(steps, [step("error", "signed_out")]);
    assert_eq!(said, SIGN_IN_LINE);
    assert_eq!(codex.turns(), 1);
}

#[test]
fn a_stand_in_at_its_limit_still_says_when_it_answers_again() {
    let echo = Echo::start();
    let limit = "You've hit your usage limit. Try again at 6pm.";
    let codex = Planned::new(&echo, [refusal(429, BrainErrorCode::RateLimited, limit)]);
    let brains = Brains::default()
        .with_endue(out(&echo, ENDUE))
        .with_codex(codex);
    let (core, deliveries) = core_choosing(brains, &home("stand-ins-limit"));
    let (steps, said) = turn(&core, &deliveries, "hello");
    assert_eq!(steps, [step("error", "failed")]);
    assert_eq!(said, limit);
}

#[test]
fn a_turn_stopped_while_a_stand_in_is_asked_says_nothing_more() {
    let echo = Echo::start();
    let codex = Planned::taking(&echo, Duration::from_millis(300), [Some(CODEX.failure())]);
    let brains = Brains::default()
        .with_endue(out(&echo, ENDUE))
        .with_codex(codex.clone());
    let (core, deliveries) = core_choosing(brains, &home("stand-ins-stopped"));
    let id = say(&core, "hello");
    while codex.turns() == 0 {
        thread::sleep(Duration::from_millis(5));
    }
    let params = json!({ "turnId": id, "scope": { "permission": "brain:converse" } });
    assert_eq!(
        call(&core, "desk", "brain.stop", params).unwrap()["stopped"],
        true
    );
    let steps = play(&core, &deliveries, &id);
    assert_eq!(steps.last().unwrap()["reason"], "stopped");
    thread::sleep(Duration::from_millis(500));
    let after: Vec<Value> = deliveries
        .try_iter()
        .map(|delivery| serde_json::to_value(&delivery.event).unwrap())
        .filter(|event| event["event"] == "brain.turn" && event["data"]["turnId"] == id)
        .collect();
    assert!(after.is_empty(), "{after:?}");
}

#[test]
fn turns_side_by_side_each_come_back_from_a_stand_in() {
    // More at once than there are lanes: each one that comes back leaves its lane to the next.
    let echo = Echo::start();
    let codex = Planned::taking(&echo, Duration::from_millis(30), [Some(CODEX.failure())]);
    let brains = Brains::default()
        .with_endue(out(&echo, ENDUE))
        .with_codex(codex);
    let (core, deliveries) = core_choosing(brains, &home("stand-ins-lanes"));
    for _ in 0..3 {
        let ids: Vec<String> = (0..4).map(|n| say(&core, &format!("line {n}"))).collect();
        let mut ended = Vec::new();
        while ended.len() < ids.len() {
            let delivery = deliveries
                .recv_timeout(Duration::from_secs(10))
                .expect("every turn ends");
            let event = serde_json::to_value(&delivery.event).unwrap();
            if event["event"] == "brain.turn" {
                assert_eq!(event["data"]["kind"], "error", "{event}");
                assert_eq!(event["data"]["text"], SIGN_IN_LINE);
                ended.push(event["data"]["turnId"].as_str().unwrap().to_owned());
            }
        }
        ended.sort();
        ended.dedup();
        assert_eq!(ended.len(), ids.len());
    }
}
