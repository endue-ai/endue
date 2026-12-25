//! How well Eris uses a computer, in three numbers told apart (ADR 0900): the tasks done, the acts
//! that were wrong, and the stops there was no need for. She is asked for ten small things in a
//! practice window of another process, through all of it: the brain, the core, the Computer app's own
//! tools and this computer's driver. What reached the window says how it went, never what she says.
//!
//! The scripted brain does each task as it should be done, so with every change all ten are done with
//! no wrong act and no needless stop. `real_brain` asks a real one (`just eval-computer <brain>`) and
//! only reports (`docs/qa/eris-errands.md`). Where and when it runs is as
//! `crates/desk-computer/tests/practice.rs` says: a display of its own on Linux, only when asked on a
//! Mac.
#![allow(
    dead_code,
    reason = "the errands' files hold more than these tasks use"
)]

mod common;
mod support;

#[path = "computer_tasks/app.rs"]
mod app;
#[path = "errands/brains.rs"]
mod brains;
#[path = "errands/counted.rs"]
mod counted;
#[path = "errands/desk.rs"]
mod desk;
#[path = "errands/errand.rs"]
mod errand;
#[path = "computer_tasks/practice.rs"]
mod practice;
#[path = "errands/report.rs"]
mod report;
#[path = "computer_tasks/scoring.rs"]
mod scoring;
#[path = "errands/scripted.rs"]
mod scripted;
#[path = "computer_tasks/set.rs"]
mod set;
#[path = "computer_tasks/stage.rs"]
mod stage;
#[path = "computer_tasks/steps.rs"]
mod steps;
#[path = "computer_tasks/turn.rs"]
mod turn;
#[path = "errands/utc.rs"]
mod utc;

use std::path::Path;
use std::process::ExitCode;
use std::sync::Arc;
use std::time::{Duration, SystemTime};

use common::Echo;
use desk_brain::Brain;
use desk_brain_endue::HttpBrain;
use errand::Check;
use report::Report;
use set::{Places, Task};
use stage::Stage;

/// A real brain's turn is stopped past this.
const REAL: Duration = Duration::from_secs(180);

fn main() -> ExitCode {
    if practice::window::is_the_window() {
        return practice::run::the_window();
    }
    let asked = practice::run::Asked::read();
    if let Some(end) = practice::run::somewhere_safe(&asked) {
        return end;
    }
    let mut checks = scoring::CHECKS.to_vec();
    if asked.on_purpose {
        checks.push(("real_brain", real_brain));
    }
    asked.run(&checks, Echo::start, |_| ())
}

/// Every one of `tasks` on one desk, each by the brain `make` gives for it.
fn all(
    (brain, model): (&str, Option<String>),
    echo: &Echo,
    tasks: &[Task],
    limit: Duration,
    make: impl Fn(&Task, &Places, &Path) -> Arc<dyn Brain>,
) -> Report {
    let run = report::folder("computer");
    let from = SystemTime::now();
    let idle = HttpBrain::new(echo.url()).expect("brain-echo's address");
    let stage = Stage::set(Arc::new(idle), &run.join("desk"));
    let one = |task: &Task| turn::one(task, &stage, limit, |at| make(task, at, &run.join(task.id)));
    let mut report = Report::of(brain, model, from, tasks.iter().map(one).collect());
    let each = |of: fn(&report::Outcome) -> usize| Some(report.errands.iter().map(of).sum());
    (report.wrong, report.needless) = (each(|o| o.wrong.len()), each(|o| o.needless.len()));
    drop(stage);
    let _ = std::fs::remove_dir_all(run);
    report
}

/// A real brain does the tasks, and the report goes to the file `just eval-computer <brain>` names in
/// its request. It reports and never fails on what the brain did.
fn real_brain(echo: &Echo) {
    let request = brains::request(&errand::root());
    assert_eq!(request.at_once, 1, "there is one pointer");
    let named = brains::named(&request.brain).unwrap_or_else(|why| panic!("{why}"));
    let who = (named.name.as_str(), named.reported());
    let set = request.of(set::set(), |task| task.id);
    let report = all(who, echo, &set, REAL, |_, _, home| {
        brains::make(&named, home, echo.url())
    });
    report::write(&report, &request.report);
    println!("report: {}", request.report.display());
}
