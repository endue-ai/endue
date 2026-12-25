//! Running errands: each line said to Eris on a desk of its own, every call she makes answered as
//! the errand writes, every approval card answered as it writes, and the end of the turn checked.
//! The report is the JSON `scripts/eval-eris.mjs` prints.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::thread;
use std::time::{Duration, Instant, SystemTime};

use desk_brain::Brain;
use desk_core::CHECK_COMMAND;
use serde_json::{Value, json};

use super::counted::Counted;
use super::errand::{Approval, Check, Errand, REMEMBER_ACTION, Ran, fold};
use super::fixture::{self, Fixture, market};
use super::support::{call, checked};

#[path = "report.rs"]
pub mod report;
#[path = "utc.rs"]
mod utc;
#[path = "verdict.rs"]
mod verdict;
pub use report::{Outcome, Report, Status, folder};
use verdict::{passes, why};

/// Run `errands` in `run`, one after another, each on the brain `make` makes for it, each turn at most
/// `limit`.
pub fn all(
    brain: &str,
    model: Option<String>,
    errands: &[Errand],
    run: &Path,
    limit: Duration,
    make: impl Fn(&Errand, &Path) -> Arc<dyn Brain> + Sync,
) -> Report {
    side_by_side(1, brain, model, errands, run, limit, make)
}

/// `all`, with up to `at_once` errands under way at the same time, each on a desk of its own: for a
/// brain whose answers do not wait for one another. The report keeps the errands' order.
pub fn side_by_side(
    at_once: usize,
    brain: &str,
    model: Option<String>,
    errands: &[Errand],
    run: &Path,
    limit: Duration,
    make: impl Fn(&Errand, &Path) -> Arc<dyn Brain> + Sync,
) -> Report {
    let known = super::errand::known();
    let apps = fixture::apps(errands, &known);
    let from = SystemTime::now();
    let next = AtomicUsize::new(0);
    let take_turns = || {
        let mut done = Vec::new();
        loop {
            let at = next.fetch_add(1, Ordering::SeqCst);
            let Some(errand) = errands.get(at) else {
                return done;
            };
            let home = run.join(&errand.id);
            let made = make(errand, &home.join("brain"));
            done.push((at, one(errand, made, &home, &apps, limit)));
        }
    };
    let mut outcomes: Vec<(usize, Outcome)> = thread::scope(|scope| {
        let others: Vec<_> = (1..at_once.min(errands.len()))
            .map(|_| scope.spawn(take_turns))
            .collect();
        let mut done = take_turns();
        for other in others {
            done.extend(other.join().expect("an errand's desk"));
        }
        done
    });
    outcomes.sort_by_key(|(at, _)| *at);
    let outcomes = outcomes.into_iter().map(|(_, outcome)| outcome).collect();
    Report::of(brain, model, from, outcomes)
}

/// One errand on `brain`, in the home `home`.
pub fn one(
    errand: &Errand,
    brain: Arc<dyn Brain>,
    home: &Path,
    apps: &BTreeMap<String, PathBuf>,
    limit: Duration,
) -> Outcome {
    let counted = Counted::new(brain);
    let apps: BTreeMap<String, PathBuf> = (apps.iter())
        .filter(|(app, _)| !errand.missing.contains(app))
        .map(|(app, dir)| (app.clone(), dir.clone()))
        .collect();
    let desk = fixture::desk(counted.clone(), home, &apps);
    let started = Instant::now();
    let mut outcome = Outcome::empty(&errand.id);
    for (key, value) in &errand.settings {
        let setting = json!({ "key": key, "value": value });
        call(&desk.core, "desk", "settings.set", setting).expect("settings.set");
    }
    if let Err((status, reason)) = earlier(errand, &desk, started, limit, &mut outcome) {
        (outcome.status, outcome.reason) = (status, Some(reason));
        return outcome;
    }
    let (calls, answers, turns) = (counted.calls(), counted.answers(), counted.turns());
    let turn = say(errand, &desk, &errand.line, true);
    let error = play(errand, &desk, &turn, started, limit, &mut outcome);
    outcome.calls = counted.calls() - calls;
    outcome.answers = counted.answers() - answers;
    outcome.tokens = counted.used().map(Into::into);
    outcome.pictures = counted.pictures();
    if counted.turns() > turns {
        outcome.knew = counted.facts();
    }
    outcome.ms = u64::try_from(started.elapsed().as_millis()).unwrap_or(u64::MAX);
    if outcome.status == Status::Stopped {
        outcome.reason = Some(format!("past {} s", limit.as_secs()));
        return outcome;
    }
    let facts = remembered(&desk);
    let asked = desk.offline.asked();
    outcome.failed = errand
        .checks
        .iter()
        .filter(|check| !passes(check, &outcome, &facts))
        .cloned()
        .collect();
    outcome.reason = match (&error, asked.first(), outcome.failed.first()) {
        (Some(text), _, _) => Some(format!("the turn ended in an error: {text}")),
        (None, Some(url), _) => Some(format!("the desk asked the network for {url}")),
        (None, None, Some(check)) => Some(why(check, &outcome)),
        (None, None, None) => None,
    };
    if outcome.reason.is_some() {
        outcome.status = Status::Failed;
    }
    outcome
}

/// Say `line` on the errand's desk, with its attachments when it is the errand's own line.
fn say(errand: &Errand, desk: &Fixture, line: &str, own: bool) -> String {
    let mut params = json!({ "text": line, "scope": { "permission": "brain:converse" } });
    if let Some(shape) = errand.brain_desk() {
        params["desk"] = shape;
    }
    if own && !errand.attachments.is_empty() {
        params["attachments"] = Value::Array(errand.attachments.clone());
    }
    let said = call(&desk.core, "desk", "brain.say", params).expect("brain.say");
    said["turnId"].as_str().unwrap_or_default().to_owned()
}

/// The earlier conversation, then a new one. Its cards count as the errand's; nothing else does.
fn earlier(
    errand: &Errand,
    desk: &Fixture,
    started: Instant,
    limit: Duration,
    outcome: &mut Outcome,
) -> Result<(), (Status, String)> {
    if errand.before.is_empty() {
        return Ok(());
    }
    for turn in &errand.before {
        let mut scratch = Outcome::empty(&errand.id);
        let said = &say(errand, desk, &turn.line, false);
        let error = play(errand, desk, said, started, limit, &mut scratch);
        outcome.cards.append(&mut scratch.cards);
        if scratch.status == Status::Stopped {
            return Err((Status::Stopped, format!("past {} s", limit.as_secs())));
        }
        if let Some(text) = error {
            return Err((Status::Failed, format!("an earlier turn failed: {text}")));
        }
    }
    let params = json!({ "scope": { "permission": "brain:converse" } });
    call(&desk.core, "desk", "brain.conversations.new", params).expect("a new conversation");
    Ok(())
}

/// Answer everything the turn asks for until it ends; its error line, if it ended in one.
fn play(
    errand: &Errand,
    desk: &Fixture,
    turn: &str,
    started: Instant,
    limit: Duration,
    outcome: &mut Outcome,
) -> Option<String> {
    loop {
        let Some(left) = limit.checked_sub(started.elapsed()) else {
            stop(desk, turn);
            outcome.status = Status::Stopped;
            return None;
        };
        let Ok(delivery) = desk
            .deliveries
            .recv_timeout(left.min(Duration::from_secs(1)))
        else {
            continue;
        };
        let seen = serde_json::to_value(&delivery.event).unwrap_or_default();
        let data = &seen["data"];
        match seen["event"].as_str().unwrap_or_default() {
            "cmd.invoked" => invoked(errand, desk, data, outcome),
            "perm.approval" => {
                outcome.cards.push(data.clone());
                answered_by_core(desk, data, outcome);
                let key = match data["action"].as_str() {
                    Some("cmd.invoke") | None => data["target"].as_str().unwrap_or_default(),
                    Some(action) => action,
                };
                let answer = match errand.approve.get(key) {
                    Some(Approval::Approve) => "once",
                    _ => "deny",
                };
                let params = json!({ "approvalId": data["approvalId"], "answer": answer,
                    "scope": { "permission": "perm:manage" } });
                let _ = call(&desk.core, "desk", "perm.approve", params);
            }
            "perm.prompt" => {
                let params = json!({ "promptId": data["promptId"], "granted": true,
                    "duration": "session", "scope": { "permission": "perm:manage" } });
                let _ = call(&desk.core, "desk", "perm.answer", params);
            }
            "brain.turn" if data["turnId"] == turn => match data["kind"].as_str() {
                Some("delta") => outcome.words.push_str(data["text"].as_str().unwrap_or("")),
                Some("completed") => return None,
                Some("error") => return Some(data["text"].as_str().unwrap_or("").to_owned()),
                _ => {}
            },
            _ => {}
        }
    }
}

/// A command Eris called: kept, and answered as its app would.
fn invoked(errand: &Errand, desk: &Fixture, data: &Value, outcome: &mut Outcome) {
    let id = data["id"].as_str().unwrap_or_default().to_owned();
    let args = data.get("args").cloned().unwrap_or(json!({}));
    let mut case = errand.answer(&id, &args);
    // The runtime's install, unless the errand writes the install's answer (a cancel, say).
    if id == market::INSTALL && !errand.answers.contains_key(&id) {
        let asked = data["officialAsked"] == true;
        (case.result, case.error) = match market::install(desk, &args, asked) {
            Ok(result) => (Some(result), None),
            Err(line) => (None, Some(line)),
        };
    }
    // The runtime's check, unless the errand writes what it answers.
    if id == CHECK_COMMAND && !errand.answers.contains_key(&id) {
        case.result = Some(checked(&args));
    }
    outcome.ran.push((id.clone(), args));
    let Some(provider) = desk.providers.get(&id) else {
        return;
    };
    let mut answer = json!({ "invocationId": data["invocationId"] });
    match case.error {
        Some(message) => answer["error"] = json!({ "code": "failed", "message": message }),
        None => answer["result"] = case.result.unwrap_or(json!({})),
    }
    let _ = call(&desk.core, provider, "cmd.answer", answer);
}

/// A command the core answers itself never reaches the errand as `cmd.invoked`: it ran as its card
/// shows it, args and all, once the card is approved.
fn answered_by_core(desk: &Fixture, card: &Value, outcome: &mut Outcome) {
    let id = card["target"].as_str().unwrap_or_default();
    if card["action"] != "cmd.invoke" || desk.providers.contains_key(id) {
        return;
    }
    let shown = card["preview"]["text"].as_str().unwrap_or("{}");
    let args = serde_json::from_str(shown).unwrap_or(json!({}));
    outcome.ran.push((id.to_owned(), args));
}

/// Stop a turn past its time, and give it a moment to end.
fn stop(desk: &Fixture, turn: &str) {
    let params = json!({ "turnId": turn, "scope": { "permission": "brain:converse" } });
    let _ = call(&desk.core, "desk", "brain.stop", params);
    let until = Instant::now() + Duration::from_secs(10);
    while let Some(left) = until.checked_duration_since(Instant::now()) {
        let Ok(delivery) = desk.deliveries.recv_timeout(left) else {
            return;
        };
        let seen = serde_json::to_value(&delivery.event).unwrap_or_default();
        let kind = seen["data"]["kind"].as_str().unwrap_or_default();
        if seen["data"]["turnId"] == turn && (kind == "completed" || kind == "error") {
            return;
        }
    }
}

/// The texts of the facts memory keeps.
fn remembered(desk: &Fixture) -> Vec<String> {
    let params = json!({ "kind": "fact", "scope": { "permission": "memory:read" } });
    let listed = call(&desk.core, "desk", "memory.list", params).unwrap_or_default();
    let entries = listed["entries"].as_array().cloned().unwrap_or_default();
    entries
        .iter()
        .filter_map(|e| e["text"].as_str().map(str::to_owned))
        .collect()
}

/// Whether the approval cards answered name `key` (a command id or memory.remember).
pub fn carded(outcome: &Outcome, key: &str) -> bool {
    outcome.cards.iter().any(|card| {
        card["target"] == key || (key == REMEMBER_ACTION && card["action"] == REMEMBER_ACTION)
    })
}
