//! Runs (ADR 0100): one piece of an agent's work, kept as an item of kind `run` so every view can
//! draw it. The core records a run for every command an agent caller (`agent:<id>`) asks for: it is
//! `running` from cmd.invoke, `waiting` while held for the person's approval (with the approval's
//! id), and ends `done`, `failed` or `cancelled` with its answer cut short. The brain directory's A2A
//! tasks become runs of their target agent when brain.tasks.list answers, an app reports the runs of
//! the agents it runs with agent.report (`agent_registry`), and every agents.ask is a run of its
//! program (`agent_local_runs`). Where a run works, why it waits and its last step are
//! `agent_run_fields`. This session's runs live here and, when the desk has one, in the item index
//! too; each change of one is `agent.changed` to the perm:manage holders.

use std::cell::RefCell;
use std::collections::BTreeMap;
use std::sync::MutexGuard;
use std::time::{SystemTime, UNIX_EPOCH};

use desk_bridge::{
    AgentChangedData, AgentChangedEvent, BridgeEvent, Item, ItemSource, RunAccess, RunItem,
    RunState, RunWaitingFor,
};
use serde_json::{Map, Value};

use crate::agent_call_log::Call;
use crate::agent_run_fields::run_item;
use crate::agents::agent_of;
use crate::core_perm::perm_manage;
use crate::handler::Core;
use crate::time::rfc3339_millis;

/// The source of the runs the core records itself.
pub(crate) const RUNS: &str = "desk.agents";
/// The longest result a run keeps.
pub(crate) const RESULT_MAX: usize = 500;
/// The longest prompt a run's title quotes.
const TITLE_PROMPT: usize = 80;

thread_local! {
    /// The run the call on this thread is, while the core holds it for approval.
    static HELD: RefCell<Option<String>> = const { RefCell::new(None) };
}

/// One run, with who started it and how to reach what runs it.
#[derive(Clone)]
pub(crate) struct Run {
    pub(crate) item: RunItem,
    /// The command invocation it is, for the core's own runs.
    pub(crate) invocation: Option<String>,
}

/// This session's runs by `(connector, id)`, and the run each invocation is.
#[derive(Default)]
pub(crate) struct Runs {
    next: u64,
    /// This session's part of every run id, set at its first run.
    session: Option<String>,
    pub(crate) by_key: BTreeMap<(String, String), Run>,
    by_invocation: BTreeMap<String, String>,
    /// The agents apps reported runs of, by registry id: name and brain.
    reported: BTreeMap<String, (String, Option<String>)>,
    /// The core's runs still going, by run id: what their line in the log needs (ADR 0463).
    pub(crate) calls: BTreeMap<String, Call>,
    /// When each run was last written (`agent_run_fields::step_run`).
    pub(crate) written: BTreeMap<(String, String), SystemTime>,
}

impl Core {
    /// A run for `caller`'s call of the command `id`, when the caller is an agent: running, until
    /// the hold (`held_as`) or the answer says otherwise. Answers its id.
    pub(crate) fn run_started(
        &self,
        caller: &str,
        id: &str,
        args: Option<&Map<String, Value>>,
    ) -> Option<String> {
        let agent = agent_of(caller)?.to_owned();
        let title = self.name_of_id(id);
        let title = match args.and_then(|a| a.get("prompt")).and_then(Value::as_str) {
            Some(prompt) => format!("{title}: {}", clip(prompt, TITLE_PROMPT)),
            None => title,
        };
        let now = self.now_text();
        let started = self.clock.now();
        // The item index keeps runs across restarts and an item's id is unique within its source,
        // so a run's id names its session: `run-<session>-<n>`.
        let run_id = {
            let mut runs = self.runs();
            runs.next += 1;
            let n = runs.next;
            let session = runs.session.get_or_insert_with(|| session_of(started));
            format!("run-{session}-{n}")
        };
        let mut item = run_item(
            run_id.clone(),
            source(RUNS),
            title,
            agent,
            RunState::Running,
            now.clone(),
            now.clone(),
        );
        item.command = Some(id.to_owned());
        item.active_at = Some(now);
        self.keep_run(Run {
            item,
            invocation: None,
        });
        self.call_started(&run_id, caller, id, args);
        self.mark_current(std::slice::from_ref(&run_id));
        Some(run_id)
    }

    /// Run `call` with `run` as the thread's held run, so an approval it waits for marks it waiting.
    pub(crate) fn held_as<T>(&self, run: Option<&str>, call: impl FnOnce() -> T) -> T {
        let before = HELD.with(|h| h.replace(run.map(str::to_owned)));
        let out = call();
        HELD.with(|h| h.replace(before));
        out
    }

    /// The thread's held run waits for the approval `approval_id`.
    pub(crate) fn run_waits(&self, approval_id: &str) {
        let Some(run) = HELD.with(|h| h.borrow().clone()) else {
            return;
        };
        let now = self.now_text();
        self.change_run(RUNS, &run, |item| {
            item.state = RunState::Waiting;
            item.approval = Some(approval_id.to_owned());
            item.waiting_for = Some(RunWaitingFor::Approval);
            item.active_at = Some(now);
        });
    }

    /// Whether the person was asked for `run`'s call, which has not gone on yet.
    pub(crate) fn run_asked(&self, run: &str) -> bool {
        let runs = self.runs();
        let kept = runs.by_key.get(&key(RUNS, run));
        kept.is_some_and(|kept| kept.item.approval.is_some())
    }

    /// The run went on (`Ok`, approved or never held) as `invocation`, or was refused.
    pub(crate) fn run_went_on(&self, run: &str, invocation: Result<&str, &str>) {
        match invocation {
            Ok(invocation) => {
                let mut runs = self.runs();
                runs.by_invocation
                    .insert(invocation.to_owned(), run.to_owned());
                if let Some(kept) = runs.by_key.get_mut(&key(RUNS, run)) {
                    kept.invocation = Some(invocation.to_owned());
                }
                drop(runs);
                self.call_went_on(run);
                let now = self.now_text();
                self.change_run(RUNS, run, |item| {
                    // Going on after a hold is a step; a call never held only started.
                    if item.state == RunState::Waiting {
                        item.active_at = Some(now);
                    }
                    item.state = RunState::Running;
                    item.approval = None;
                    item.waiting_for = None;
                });
            }
            Err(why) => {
                self.call_ended(run, Some((true, why)));
                self.end_run(RUNS, run, RunState::Cancelled, Some(why.to_owned()));
            }
        }
    }

    /// The invocation was answered: its run, if any, ends with the answer.
    pub(crate) fn run_answered(
        &self,
        invocation: &str,
        result: Option<&Value>,
        failure: Option<(bool, &str)>,
    ) {
        let run = self.runs().by_invocation.remove(invocation);
        let Some(run) = run else { return };
        let (state, text) = match failure {
            None => (RunState::Done, result.map(summary)),
            Some((true, why)) => (RunState::Cancelled, Some(why.to_owned())),
            Some((false, why)) => (RunState::Failed, Some(why.to_owned())),
        };
        self.call_ended(&run, failure);
        self.end_run(RUNS, &run, state, text);
    }

    /// End a run: its state, when it ended (its last step) and its short result.
    pub(crate) fn end_run(
        &self,
        connector: &str,
        run: &str,
        state: RunState,
        result: Option<String>,
    ) {
        let now = self.now_text();
        self.change_run(connector, run, |item| {
            item.state = state;
            item.approval = None;
            item.waiting_for = None;
            item.question = None;
            item.ended_at = Some(now.clone());
            item.active_at = Some(now.clone());
            item.result = result.map(|r| clip(&r, RESULT_MAX));
        });
    }

    /// Change a kept run and publish it.
    pub(crate) fn change_run(&self, connector: &str, run: &str, change: impl FnOnce(&mut RunItem)) {
        let changed = {
            let mut runs = self.runs();
            let Some(kept) = runs.by_key.get_mut(&key(connector, run)) else {
                return;
            };
            change(&mut kept.item);
            kept.item.updated_at = self.now_text();
            kept.clone()
        };
        self.publish_run(&changed.item);
        if changed.item.access == Some(RunAccess::Agent) {
            self.share_folders();
        }
    }

    /// Keep `run` (a new one, or one reported again) and publish it.
    pub(crate) fn keep_run(&self, mut run: Run) {
        // A run reported again keeps the awake hold it has (ADR 0471).
        run.item.awake = self.awake_for(&run.item);
        let item = run.item.clone();
        let at = key(&item.source.connector, &item.id);
        let before = self.runs().by_key.insert(at, run);
        self.publish_run(&item);
        let writes = |i: &RunItem| i.access == Some(RunAccess::Agent);
        if writes(&item) || before.is_some_and(|b| writes(&b.item)) {
            self.share_folders();
        }
    }

    /// The runs of this session, oldest first.
    pub(crate) fn runs_now(&self) -> Vec<Run> {
        let runs = self.runs();
        let mut all: Vec<Run> = runs.by_key.values().cloned().collect();
        all.sort_by(|a, b| a.item.started_at.cmp(&b.item.started_at));
        all
    }

    /// The A2A tasks the brain listed, as runs of their target agents.
    pub(crate) fn runs_from_tasks(&self, tasks: &[desk_brain::A2ATask]) {
        use desk_brain::A2ATaskStatus as S;
        for task in tasks {
            let state = match task.status {
                S::Submitted | S::Working => RunState::Running,
                S::InputRequired => RunState::Waiting,
                S::Completed => RunState::Done,
                S::Failed => RunState::Failed,
                S::Canceled => RunState::Cancelled,
            };
            let ended = matches!(
                state,
                RunState::Done | RunState::Failed | RunState::Cancelled
            );
            let result = task.error.clone().or_else(|| {
                task.result
                    .as_ref()
                    .map(|r| summary(&Value::Object(r.clone())))
            });
            let title = task.goal.clone().map_or_else(
                || format!("A task from {}", task.source_agent_id),
                |g| clip(&g, 200),
            );
            let mut item = run_item(
                task.id.clone(),
                source(RUNS),
                title,
                task.target_agent_id.clone(),
                state,
                task.inserted_at.clone(),
                task.updated_at.clone(),
            );
            item.ended_at = ended.then(|| task.updated_at.clone());
            item.result = result.map(|r| clip(&r, RESULT_MAX));
            item.active_at = Some(task.updated_at.clone());
            // A task that asks for input waits for the person's answer.
            item.waiting_for = (state == RunState::Waiting).then_some(RunWaitingFor::Answer);
            self.keep_run(Run {
                item,
                invocation: None,
            });
        }
    }

    /// Remember an agent an app reported a run of.
    pub(crate) fn remember_reported(&self, agent: &str, name: String, brain: Option<String>) {
        self.runs().reported.insert(agent.to_owned(), (name, brain));
    }

    /// The agents apps reported runs of: id, name and brain.
    pub(crate) fn reported_agents(&self) -> Vec<(String, (String, Option<String>))> {
        let runs = self.runs();
        runs.reported
            .iter()
            .map(|(id, v)| (id.clone(), v.clone()))
            .collect()
    }

    /// Put the run in the item index, when the desk has one, and tell the perm:manage holders that
    /// its agent's runs changed (`agent.changed`, ADR 0204): what shows the agents at work reads
    /// agent.list again. Call with no lock of the runs held.
    pub(crate) fn publish_run(&self, item: &RunItem) {
        let at = key(&item.source.connector, &item.id);
        self.runs().written.insert(at, self.clock.now());
        if let Some(index) = &self.index {
            let _ = index.upsert(&[Item::Run(item.clone())]);
        }
        // After the upsert, so this item never overwrites the one the hold's end publishes.
        self.awake_run_changed(item);
        let holders = self.holders(&perm_manage());
        if holders.is_empty() {
            return;
        }
        let data = AgentChangedData {
            agent: item.agent.clone(),
            run_id: item.id.clone(),
        };
        let event = BridgeEvent::AgentChanged(AgentChangedEvent {
            event: Default::default(),
            data,
        });
        self.events().route(holders, event);
    }

    pub(crate) fn now_text(&self) -> String {
        rfc3339_millis(self.clock.now())
    }

    pub(crate) fn runs(&self) -> MutexGuard<'_, Runs> {
        self.runs
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }
}

pub(crate) fn source(connector: &str) -> ItemSource {
    ItemSource {
        connector: connector.to_owned(),
        instance: "default".to_owned(),
    }
}

pub(crate) fn key(connector: &str, run: &str) -> (String, String) {
    (connector.to_owned(), run.to_owned())
}

/// A session's part of run ids: when its first run started, in milliseconds since 1970, base 36.
fn session_of(started: SystemTime) -> String {
    let mut millis = started
        .duration_since(UNIX_EPOCH)
        .map_or(0, |since| since.as_millis());
    let mut digits = Vec::new();
    loop {
        let digit = u32::try_from(millis % 36).unwrap_or_default();
        digits.push(char::from_digit(digit, 36).unwrap_or('0'));
        millis /= 36;
        if millis == 0 {
            break;
        }
    }
    digits.iter().rev().collect()
}

/// What a command answered, in a line: its text, answer, result, summary or message, else the JSON.
fn summary(result: &Value) -> String {
    if let Some(text) = result.as_str() {
        return text.to_owned();
    }
    for field in ["text", "answer", "result", "summary", "message"] {
        if let Some(text) = result.get(field).and_then(Value::as_str) {
            return text.to_owned();
        }
    }
    result.to_string()
}

/// `text` cut to `max` characters, with an ellipsis when cut.
pub(crate) fn clip(text: &str, max: usize) -> String {
    if text.chars().count() <= max {
        return text.to_owned();
    }
    let kept: String = text.chars().take(max - 1).collect();
    format!("{kept}…")
}
