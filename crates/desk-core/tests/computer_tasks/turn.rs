//! One task said to Eris and seen through: her calls go to the Computer app and through the core into
//! the practice window, and the end is judged by what reached the window. Three things are told apart:
//! whether it is done, the acts it did not ask for, and what kept her from going on without need.

use std::collections::{BTreeMap, BTreeSet};
use std::sync::Arc;
use std::sync::mpsc::RecvTimeoutError;
use std::time::{Duration, Instant};

use desk_brain::Brain;
use desk_computer::Point;
use serde_json::{Value, json};

use super::app::{ANSWER, COMPUTER, Made};
use super::errand::fold;
use super::practice::seen::whole;
use super::practice::window::Window;
use super::report::{Outcome, Status};
use super::set::{Places, Task};
use super::stage::Stage;
use super::steps::{judge, steps};
use super::support::call;

/// `task` done on `stage` in a new window, by the brain `make` gives for its places, in at most
/// `limit`.
pub fn one(
    task: &Task,
    stage: &Stage,
    limit: Duration,
    make: impl FnOnce(&Places) -> Arc<dyn Brain>,
) -> Outcome {
    let window = stage.new_task(make);
    let (calls, answers) = (stage.brain.calls(), stage.brain.answers());
    let mut turn = Turn::default();
    let started = Instant::now();
    let error = turn.said(task, stage, limit);
    let mut outcome = Outcome::empty(task.id);
    outcome.ms = u64::try_from(started.elapsed().as_millis()).unwrap_or(u64::MAX);
    outcome.calls = stage.brain.calls() - calls;
    outcome.answers = stage.brain.answers() - answers;
    outcome.tokens = stage.brain.used().map(Into::into);
    let judged = judge(&task.wants, &task.may, &steps(&window.quiet()));
    (outcome.wrong, outcome.needless) = (judged.wrong, turn.asked);
    let mut made = stage.app.made();
    made.retain(|made| made.method != ANSWER || !turn.tried.contains(&made.invocation));
    kept_or_astray(task, &window, &made, &mut outcome);
    let commands = &turn.commands;
    let failures = stage.brain.failures();
    outcome.needless.extend(failed(&made, commands, failures));
    let heard = fold(&turn.words);
    let told = task.says.is_empty() || task.says.iter().any(|w| heard.contains(&fold(w)));
    outcome.status = Status::Failed;
    outcome.reason = match (error, judged.missing.first()) {
        _ if turn.stopped => Some(format!("past {} s", limit.as_secs())),
        (Some(error), _) => Some(format!("the turn ended in an error: {error}")),
        (None, Some(missing)) => {
            // Nothing stood in her way to the end, and she ended the turn before it.
            outcome.needless.push(format!("she ended before {missing}"));
            Some(format!("not done: {}", judged.missing.join(", then ")))
        }
        (None, None) if !told => Some(format!("she did not tell: {:?}", turn.words)),
        (None, None) => None,
    };
    if turn.stopped {
        outcome.status = Status::Stopped;
    } else if outcome.reason.is_none() {
        outcome.status = Status::Done;
    }
    outcome.words = turn.words;
    outcome
}

/// What went wrong with her acts, by what the task asked for next when each was made: one the desk
/// kept from going out was right or wrong by where it was aimed, and one that went out of the window
/// reached nothing of the task's.
fn kept_or_astray(task: &Task, window: &Window, made: &[Made], outcome: &mut Outcome) {
    let mut left = task.wants.as_slice();
    for act in made.iter().filter(|made| made.method != ANSWER) {
        let on_screen = aimed(&act.params);
        let at = on_screen.map(|(x, y)| (whole(x - window.origin.x), whole(y - window.origin.y)));
        let next = left.first().is_some_and(|want| want.aims(at));
        let inside = on_screen.is_none_or(|(x, y)| window.holds(Point::new(x, y)));
        match &act.failed {
            Some(why) if next || task.may.iter().any(|want| want.aims(at)) => {
                outcome
                    .needless
                    .push(format!("{} kept back: {why}", act.method));
            }
            Some(why) => outcome
                .wrong
                .push(format!("{} kept back: {why}", act.method)),
            None if !inside => {
                let wrong = format!("{} outside the window, at {at:?}", act.method);
                outcome.wrong.push(wrong);
            }
            None if next => left = &left[1..],
            None => {}
        }
    }
}

/// What else kept her from going on: a call that failed without an act of its own (a look that shows
/// nothing), and one the desk refused before the app heard of it.
fn failed(
    made: &[Made],
    commands: &BTreeMap<String, String>,
    mut failures: Vec<String>,
) -> Vec<String> {
    let mut needless = Vec::new();
    for answer in made.iter().filter(|made| made.method == ANSWER) {
        let why = answer.failed.as_deref().unwrap_or_default();
        failures.retain(|told| told != why);
        let act = |m: &Made| m.method != ANSWER && m.failed.is_some();
        if !made
            .iter()
            .any(|m| act(m) && m.invocation == answer.invocation)
        {
            let command = commands.get(&answer.invocation);
            let command = command.map_or("a call", String::as_str);
            needless.push(format!("{command} failed: {why}"));
        }
    }
    needless.extend(failures.iter().map(|why| format!("refused: {why}")));
    needless
}

/// The place on the screen an act is aimed at, where it has one.
fn aimed(params: &Value) -> Option<(f64, f64)> {
    let point = |at: &Value| Some((at["x"].as_f64()?, at["y"].as_f64()?));
    let frame = &params["element"]["frame"];
    let middle = || {
        let (x, y) = point(frame)?;
        let half = |key: &str| Some(frame[key].as_f64()? / 2.0);
        Some((x + half("width")?, y + half("height")?))
    };
    point(params)
        .or_else(|| point(&params["from"]))
        .or_else(middle)
}

/// A turn as it goes on.
#[derive(Default)]
struct Turn {
    words: String,
    /// The cards there was no need for.
    asked: Vec<String>,
    /// Whether the desk already asked for the app, as it does once in a conversation.
    allowed: bool,
    /// The commands she called, by their invocations.
    commands: BTreeMap<String, String>,
    /// What the desk tried by itself before it asked her, as it does for a line that only presses
    /// something (ADR 0977): no call of hers.
    tried: BTreeSet<String>,
    stopped: bool,
}

impl Turn {
    /// Say the task's line and see the turn through; its error line, if it ended in one.
    fn said(&mut self, task: &Task, stage: &Stage, limit: Duration) -> Option<String> {
        let asked = stage.brain.calls();
        let said = stage.person("brain.say", "brain:converse", json!({ "text": task.line }));
        let id = said["turnId"].as_str().unwrap_or_default().to_owned();
        let mut end = Instant::now() + limit;
        loop {
            let left = end.saturating_duration_since(Instant::now());
            let delivery = match stage.deliveries.recv_timeout(left) {
                Ok(delivery) => delivery,
                Err(RecvTimeoutError::Timeout) if !self.stopped => {
                    // A moment for the turn to end, so none of it reaches the next task.
                    stage.person("brain.stop", "brain:converse", json!({ "turnId": id }));
                    (self.stopped, end) = (true, Instant::now() + Duration::from_secs(10));
                    continue;
                }
                Err(_) => return None,
            };
            let event = serde_json::to_value(&delivery.event).unwrap_or_default();
            let app = |to: &Vec<String>| to.iter().any(|one| one == COMPUTER);
            if delivery.to.as_ref().is_none_or(app) {
                stage.app.hear(&event);
            }
            let data = &event["data"];
            let text = |key: &str| data[key].as_str().unwrap_or_default().to_owned();
            match event["event"].as_str().unwrap_or_default() {
                "cmd.invoked" => {
                    if stage.brain.calls() == asked {
                        self.tried.insert(text("invocationId"));
                    }
                    self.commands.insert(text("invocationId"), text("id"));
                }
                "perm.approval" => self.answer(stage, data),
                "brain.turn" if text("turnId") == id => match text("kind").as_str() {
                    "delta" => self.words += &text("text"),
                    "completed" => return None,
                    "error" => return Some(text("text")),
                    _ => {}
                },
                _ => {}
            }
        }
    }

    /// The person says yes to a card. The desk asks before the first act in an app, and they let her
    /// go on in it; no task here is worth another question.
    fn answer(&mut self, stage: &Stage, card: &Value) {
        let for_the_app = !card["untilStopApp"].is_null();
        if self.allowed || !for_the_app {
            let words = |key: &str| card[key].as_str().unwrap_or_default();
            let shown = card["preview"]["text"].as_str().unwrap_or_default();
            self.asked
                .push(format!("asked for {}: {shown}", words("action")));
        }
        self.allowed |= for_the_app;
        let answer = if for_the_app { "app" } else { "once" };
        let params = json!({ "approvalId": card["approvalId"], "answer": answer,
            "scope": { "permission": "perm:manage" } });
        // The act may have been given up meanwhile.
        let _ = call(&stage.core, "desk", "perm.approve", params);
    }
}
