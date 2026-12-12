//! Running errands: each line said to Eris on a desk of its own, every call she makes answered as
//! the errand writes, every approval card answered as it writes, and the end of the turn checked.
//! The report is the JSON `scripts/eval-eris.mjs` prints.

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use desk_brain::Brain;
use serde::Serialize;
use serde_json::{Value, json};

use super::counted::Counted;
use super::errand::{Approval, Check, Errand, REMEMBER_ACTION, contains, fold};
use super::fixture::{self, Fixture};
use crate::support::call;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Status {
    #[default]
    Done,
    Failed,
    Stopped,
}

/// One errand's line in the report.
#[derive(Debug, Clone, Default, Serialize)]
pub struct Outcome {
    pub id: String,
    pub status: Status,
    /// The tool calls the brain made in the turn.
    pub calls: usize,
    pub ms: u64,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub failed: Vec<Check>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
    /// The commands that ran, with their args.
    #[serde(skip)]
    pub ran: Vec<(String, Value)>,
    /// The approval cards, as perm.approval sent them.
    #[serde(skip)]
    pub cards: Vec<Value>,
    /// Her words in the turn.
    #[serde(skip)]
    pub words: String,
    /// The pictures the line reached the brain with.
    #[serde(skip)]
    pub pictures: usize,
    /// The facts the line's turn carried in its context.
    #[serde(skip)]
    pub knew: Vec<String>,
}

impl Outcome {
    fn empty(id: &str) -> Self {
        let id = id.to_owned();
        Self {
            id,
            ..Self::default()
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Report {
    pub brain: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub model: Option<String>,
    pub started_at: String,
    pub errands: Vec<Outcome>,
    pub done: usize,
    pub failed: usize,
    pub stopped: usize,
}

/// A run's folder under the system's temporary folder: every errand's home is in it.
pub fn folder(tag: &str) -> PathBuf {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos();
    let name = format!("desk-errands-{tag}-{}-{nanos}", std::process::id());
    let dir = std::env::temp_dir().join(name);
    fs::create_dir_all(&dir).expect("the run's folder");
    dir
}

/// Run `errands` in `run`, each on the brain `brain` makes for it, each turn at most `limit`.
pub fn all(
    brain: &str,
    model: Option<String>,
    errands: &[Errand],
    run: &Path,
    limit: Duration,
    make: impl Fn(&Errand, &Path) -> Arc<dyn Brain>,
) -> Report {
    let known = super::errand::known();
    let apps = fixture::apps(errands, &known);
    let started_at = utc(SystemTime::now());
    let outcomes: Vec<Outcome> = errands
        .iter()
        .map(|errand| {
            let home = run.join(&errand.id);
            let made = make(errand, &home.join("brain"));
            one(errand, made, &home, &apps, limit)
        })
        .collect();
    let count = |status| outcomes.iter().filter(|o| o.status == status).count();
    Report {
        brain: brain.to_owned(),
        model,
        started_at,
        done: count(Status::Done),
        failed: count(Status::Failed),
        stopped: count(Status::Stopped),
        errands: outcomes,
    }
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
    let desk = fixture::desk(counted.clone(), home, apps);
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
    let (calls, turns) = (counted.calls(), counted.turns());
    let turn = say(errand, &desk, &errand.line, true);
    let error = play(errand, &desk, &turn, started, limit, &mut outcome);
    outcome.calls = counted.calls() - calls;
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
    outcome.failed = errand
        .checks
        .iter()
        .filter(|check| !passes(check, &outcome, &facts))
        .cloned()
        .collect();
    outcome.reason = match (&error, outcome.failed.first()) {
        (Some(text), _) => Some(format!("the turn ended in an error: {text}")),
        (None, Some(check)) => Some(why(check, &outcome)),
        (None, None) => None,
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
    let case = errand.answer(&id, &args);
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

fn passes(check: &Check, outcome: &Outcome, facts: &[String]) -> bool {
    let all_in = |text: &str, words: &[String]| words.iter().all(|w| fold(text).contains(&fold(w)));
    match check {
        Check::Ran(ran) => outcome.ran.iter().any(|(id, args)| {
            id == ran.command()
                && ran
                    .with()
                    .is_none_or(|with| contains(args, &Value::Object(with.clone())))
        }),
        Check::NotRan(command) => outcome.ran.iter().all(|(id, _)| id != command),
        Check::AnswerHas(words) => all_in(&outcome.words, words),
        Check::AnswerLacks(words) => words
            .iter()
            .all(|w| !all_in(&outcome.words, std::slice::from_ref(w))),
        Check::Remembered(words) => facts.iter().any(|fact| all_in(fact, words)),
        Check::Knew(words) => outcome.knew.iter().any(|fact| all_in(fact, words)),
        Check::SentPictures(n) => outcome.pictures >= *n,
    }
}

/// Why a check failed, in one line.
fn why(check: &Check, outcome: &Outcome) -> String {
    let ran: Vec<&str> = outcome.ran.iter().map(|(id, _)| id.as_str()).collect();
    match check {
        Check::Ran(want) => format!("{} did not run as asked; ran: {ran:?}", want.command()),
        Check::NotRan(command) => format!("{command} ran"),
        Check::AnswerHas(words) => format!("the answer lacks {words:?}: {:?}", outcome.words),
        Check::AnswerLacks(words) => format!("she said one of {words:?}: {:?}", outcome.words),
        Check::Remembered(words) => format!("no fact holds {words:?}"),
        Check::Knew(words) => format!("no fact the turn knew holds {words:?}"),
        Check::SentPictures(n) => format!("{} of {n} pictures reached the brain", outcome.pictures),
    }
}

/// `at` as an RFC 3339 time in UTC, to the second.
pub fn utc(at: SystemTime) -> String {
    let secs = at.duration_since(UNIX_EPOCH).unwrap_or_default().as_secs();
    let days = i64::try_from(secs / 86_400).unwrap_or_default();
    let rest = secs % 86_400;
    // Days to a civil date (proleptic Gregorian).
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + i64::from(month <= 2);
    let (h, m, s) = (rest / 3600, rest % 3600 / 60, rest % 60);
    format!("{year:04}-{month:02}-{day:02}T{h:02}:{m:02}:{s:02}Z")
}

/// Keep `report` where `file` says.
pub fn write(report: &Report, file: &Path) {
    if let Some(parent) = file.parent() {
        fs::create_dir_all(parent).expect("the report's folder");
    }
    let text = serde_json::to_string_pretty(report).expect("the report as JSON");
    fs::write(file, text + "\n").expect("the report");
}

/// Whether the approval cards answered name `key` (a command id or memory.remember).
pub fn carded(outcome: &Outcome, key: &str) -> bool {
    outcome.cards.iter().any(|card| {
        card["target"] == key || (key == REMEMBER_ACTION && card["action"] == REMEMBER_ACTION)
    })
}
