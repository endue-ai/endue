//! What the person sees of the computer's use (ADR 0123): `computer.activity` for the banner (with
//! `behind` for an act in an app that is not in front, ADR 0830), and
//! every act of an agent on its run (ADR 0100) with a screenshot of the main display after it, kept
//! as a PNG in the screenshots folder (the newest `MAX_SHOTS`) and put on its step once it is taken
//! (ADR 0979). The run's `raw.computer.steps` holds the steps, its body says them in words, and its
//! deep link opens the latest screenshot.

use std::fs;
use std::path::Path;

use desk_bridge::{
    ApprovalAction, BridgeError, BridgeEvent, ComputerActivityData, ComputerActivityEvent,
    ComputerActivityState, ComputerSeePermission, Permission, RunItem, RunState,
};
use desk_computer::screen::{Capture, Target};
use serde_json::{Value, json};

use super::acting::Acting;
use super::after::Left;
use super::outcome::Outcome;
use crate::agent_runs::{RUNS, clip};
use crate::core_perm::perm_manage;
use crate::handler::Core;

/// The screenshots kept, the oldest removed first.
const MAX_SHOTS: usize = 300;
/// The steps a run keeps, the oldest dropped first.
const MAX_STEPS: usize = 50;
/// A screenshot after an act is at most this many pixels.
const SHOT: (u32, u32) = (1280, 800);

/// What `computer.activity` says of `state` from `caller`, with nothing else known yet.
pub(crate) fn told(state: ComputerActivityState, caller: &str) -> ComputerActivityData {
    ComputerActivityData {
        state,
        caller: caller.to_owned(),
        agent: None,
        action: None,
        app: None,
        run_id: None,
        behind: None,
    }
}

/// How an act ended, for its run: what it did and in which app, what it came to and how long it
/// took, where that is known (ADR 0897, ADR 0900).
pub(super) struct Ended<'a> {
    pub(super) summary: &'a str,
    pub(super) app: &'a str,
    pub(super) outcome: Option<&'a Outcome>,
    pub(super) ms: Option<u64>,
}

impl<'a> Ended<'a> {
    pub(super) fn of(summary: &'a str, app: &'a str) -> Self {
        Self {
            summary,
            app,
            outcome: None,
            ms: None,
        }
    }
}

impl Core {
    /// `computer.activity` to the perm:manage holders and the holders of computer:see without apps.
    pub(crate) fn activity(&self, data: ComputerActivityData) {
        let see = Permission::ComputerSee(ComputerSeePermission {
            permission: Default::default(),
            apps: None,
        });
        let mut to = self.holders(&perm_manage());
        to.extend(self.holders(&see));
        to.sort();
        to.dedup();
        let event = BridgeEvent::ComputerActivity(ComputerActivityEvent {
            event: Default::default(),
            data,
        });
        self.events().publish_to(to, event);
    }

    /// An agent's act ended: a step on its run with a screenshot after it, and the run of an
    /// agent's own call ends with it.
    pub(super) fn act_ended(
        &self,
        acting: &Acting,
        ended: &Ended<'_>,
        outcome: Result<(), &BridgeError>,
    ) {
        let Some(run) = &acting.run else { return };
        let summary = ended.summary;
        let mut step = json!({ "action": summary, "app": ended.app, "at": self.now_text(),
            "ok": outcome.is_ok() });
        if let Some(came_to) = ended.outcome {
            step["outcome"] = json!(came_to.seen);
            if let Some(note) = &came_to.note {
                step["note"] = json!(note);
            }
        }
        if let Some(ms) = ended.ms {
            step["ms"] = json!(ms);
        }
        if let Err(failed) = outcome {
            step["error"] = json!(failed.message);
        }
        self.change_run(RUNS, run, |item| {
            if let Some(steps) = steps_of(item) {
                steps.push(step.clone());
                let extra = steps.len().saturating_sub(MAX_STEPS);
                steps.drain(..extra);
                item.body = Some(body(steps));
            }
            if !acting.delegated {
                item.title = clip(summary, 200);
            }
        });
        if !acting.delegated {
            let (state, text) = match outcome {
                Ok(()) => (RunState::Done, summary.to_owned()),
                Err(e) if e.code == desk_bridge::ErrorCode::Cancelled => {
                    (RunState::Cancelled, e.message.clone())
                }
                Err(e) => (RunState::Failed, e.message.clone()),
            };
            self.end_run(RUNS, run, state, Some(text));
        }
        if outcome.is_ok() {
            let run = run.clone();
            self.after_act(move |core, left| {
                if let Some(url) = core.shot_after(&run, left) {
                    core.change_run(RUNS, &run, |item| pictured(item, &step, url));
                }
            });
        }
    }

    /// A screenshot of the main display as an act `left` it, kept in the screenshots folder; its file
    /// URL. Nothing without a folder, when the OS does not let the desk see the screen, or once
    /// another act went out.
    fn shot_after(&self, run: &str, left: &Left<'_>) -> Option<String> {
        let dir = self.computer.shots()?;
        let computer = self.computer.computer().ok()?;
        let capture = Capture::of(Target::MainDisplay).fit(SHOT.0, SHOT.1);
        let shot = self.recorded(computer.as_ref(), capture)?;
        if left.late() {
            return None;
        }
        fs::create_dir_all(&dir).ok()?;
        let name = format!("{:06}-{run}.png", self.computer.next_shot());
        let file = dir.join(name);
        fs::write(&file, &shot.png).ok()?;
        prune(&dir);
        Some(file_url(&file))
    }
}

/// The steps on the computer a run holds.
fn steps_of(item: &mut RunItem) -> Option<&mut Vec<Value>> {
    let raw = item.raw.get_or_insert_with(Default::default);
    let computer = raw
        .entry("computer")
        .or_insert_with(|| json!({ "steps": [] }));
    computer.get_mut("steps")?.as_array_mut()
}

/// The screenshot after `step` is at `url`.
fn pictured(item: &mut RunItem, step: &Value, url: String) {
    if let Some(steps) = steps_of(item)
        && let Some(step) = steps.iter_mut().rfind(|kept| *kept == step)
    {
        step["screenshot"] = json!(url);
        item.body = Some(body(steps));
    }
    item.deep_link = Some(url);
}

/// The run's body: each step in words, with where its screenshot is.
fn body(steps: &[Value]) -> String {
    let line = |(n, step): (usize, &Value)| {
        let action = step["action"].as_str().unwrap_or_default();
        let mut text = format!("{}. {action}", n + 1);
        if let Some(error) = step["error"].as_str() {
            text.push_str(&format!(" (failed: {error})"));
        }
        if let Some(note) = step["note"].as_str() {
            text.push_str(&format!(" ({note})"));
        }
        if let Some(url) = step["screenshot"].as_str() {
            text.push_str(&format!(" [screenshot]({url})"));
        }
        text
    };
    steps
        .iter()
        .enumerate()
        .map(line)
        .collect::<Vec<_>>()
        .join("\n")
}

/// Keep the newest `MAX_SHOTS` screenshots; names sort by when they were taken.
fn prune(dir: &Path) {
    let Ok(read) = fs::read_dir(dir) else { return };
    let mut shots: Vec<_> = read
        .flatten()
        .map(|entry| entry.path())
        .filter(|path| path.extension().is_some_and(|e| e == "png"))
        .collect();
    shots.sort();
    let extra = shots.len().saturating_sub(MAX_SHOTS);
    for old in &shots[..extra] {
        let _ = fs::remove_file(old);
    }
}

/// `file:///…` with everything but unreserved characters and `/` percent-encoded.
pub(crate) fn file_url(path: &Path) -> String {
    let text = path.to_string_lossy().replace('\\', "/");
    let mut url = String::from("file://");
    if !text.starts_with('/') {
        url.push('/');
    }
    for byte in text.bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'.' | b'_' | b'~' | b'/' | b':' => {
                url.push(byte as char)
            }
            _ => url.push_str(&format!("%{byte:02X}")),
        }
    }
    url
}

/// The method an act is, as a run's command names it.
pub(crate) fn method_name(method: ApprovalAction) -> &'static str {
    match method {
        ApprovalAction::ComputerInputClick => "computer.input.click",
        ApprovalAction::ComputerInputMove => "computer.input.move",
        ApprovalAction::ComputerInputDrag => "computer.input.drag",
        ApprovalAction::ComputerInputScroll => "computer.input.scroll",
        ApprovalAction::ComputerInputType => "computer.input.type",
        ApprovalAction::ComputerInputKeys => "computer.input.keys",
        ApprovalAction::ComputerAxPerform => "computer.ax.perform",
        ApprovalAction::ComputerAxSet => "computer.ax.set",
        ApprovalAction::ComputerAppsLaunch => "computer.apps.launch",
        ApprovalAction::ComputerAppsActivate => "computer.apps.activate",
        ApprovalAction::ComputerAppsQuit => "computer.apps.quit",
        ApprovalAction::ComputerDo => "computer.do",
        ApprovalAction::ComputerWindowsAct => "computer.windows.act",
        ApprovalAction::ComputerPlan => "computer.plan",
        ApprovalAction::ComputerFilesOpen => "computer.files.open",
        ApprovalAction::ComputerPagesOpen => "computer.pages.open",
        _ => "computer",
    }
}
