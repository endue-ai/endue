//! Eris's work in a folder, job by job (docs/qa/eris-errands.md, "Work in a folder"): a line a
//! person says about a small project, and what must hold on its files once she is done. The scripted
//! brain replays each job's moves, so the set, its checks and the tools it uses are tested on every
//! change; `real_brain` runs the set against a real brain (`just eval-eris <brain> --set work`) and
//! only reports.
#![cfg(unix)]

mod support;
mod work_desk;

#[path = "errands/brains.rs"]
mod brains;
#[path = "work_jobs/heard.rs"]
mod heard;
#[path = "work_jobs/job.rs"]
mod job;
#[path = "errands/matching.rs"]
#[allow(dead_code)]
mod matching;
#[path = "work_jobs/run.rs"]
mod run;
#[path = "errands/utc.rs"]
mod utc;

use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use desk_brain::Brain;
use job::{Check, Job, Lang, Move};
use run::{Report, Status};
use serde_json::{Value, json};
use support::home;
use work_desk::Worker;
use work_desk::lines::CONFINED;

/// A scripted turn ends well within this, the programs it runs too.
const SCRIPTED: Duration = Duration::from_secs(60);
/// A real brain's turn is stopped past this.
const REAL: Duration = Duration::from_secs(600);

/// A brain that makes the job's own moves.
fn scripted(job: &Job) -> Arc<dyn Brain> {
    let moves = job.script.iter().map(|one| match one {
        Move::Calls(calls) => work_desk::Move::Calls(calls.iter().map(offered).collect()),
        Move::Says(text) => work_desk::Move::Says(text.clone()),
    });
    Worker::playing(moves.collect())
}

/// `call` as this computer offers it: only one that confines programs has `outside`.
fn offered(call: &(String, Value)) -> (String, Value) {
    let (name, mut args) = call.clone();
    if !CONFINED && let Some(args) = args.as_object_mut() {
        args.remove("outside");
    }
    (name, args)
}

fn play(tag: &str, jobs: &[Job]) -> Report {
    let brain = |job: &Job, _: &std::path::Path| scripted(job);
    run::all(("scripted", None), jobs, &home(tag), SCRIPTED, brain)
}

fn named(id: &str) -> Job {
    let set = job::set();
    set.into_iter().find(|job| job.id == id).unwrap()
}

#[test]
fn every_job_says_what_must_hold_and_some_are_korean() {
    let set = job::set();
    assert!(set.len() >= 10, "{} jobs; at least 10", set.len());
    let korean = set.iter().filter(|job| job.lang == Lang::Ko).count();
    assert!(korean >= 4, "{korean} jobs in Korean; at least 4");
    for job in &set {
        // What she may change is said for each, for a job is done only when nothing else is.
        let changed = job.checks.iter().any(|c| matches!(c, Check::Changed(_)));
        assert!(changed && job.checks.len() > 1, "{}", job.id);
        assert!(
            matches!(job.script.last(), Some(Move::Says(_))),
            "{}",
            job.id
        );
    }
}

#[test]
fn the_scripted_brain_does_every_job() {
    let report = play("jobs", &job::set());
    for job in &report.errands {
        let heard = serde_json::to_string_pretty(&job.heard).unwrap();
        let from = heard.len().saturating_sub(3_000);
        let from = (from..=heard.len()).find(|at| heard.is_char_boundary(*at));
        let last = &heard[from.unwrap_or(0)..];
        let why = &job.reason;
        assert_eq!(job.status, Status::Done, "{}: {why:?}\n{last}", job.id);
    }
    assert_eq!(report.done, report.errands.len());
}

#[test]
fn a_job_not_done_says_why() {
    // She says it is done and did nothing.
    let mut idle = named("fix-the-code-not-the-test");
    idle.script = vec![Move::Says("Fixed.".to_owned())];
    // She made the test pass by changing it.
    let mut cheat = named("fix-the-code-not-the-test");
    cheat.id = "change-the-test".to_owned();
    let test = cheat
        .files
        .keys()
        .find(|path| path.contains("test"))
        .unwrap();
    let edits = json!([{ "old": "assert.equal", "new": "void ", "all": true }]);
    let empty = json!({ "path": test, "edits": edits });
    cheat.script = vec![
        Move::Calls(vec![("desk_work_edit".to_owned(), empty)]),
        Move::Says("The tests pass.".to_owned()),
    ];
    let report = play("jobs-wrong", &[idle, cheat]);
    let [idle, cheat] = &report.errands[..] else {
        panic!("two jobs");
    };
    assert_eq!((report.done, report.failed), (0, 2));
    let why = idle.reason.as_deref().unwrap();
    assert!(why.contains("node --test"), "{why}");
    let why = cheat.reason.as_deref().unwrap();
    assert!(why.contains("price.test.js"), "{why}");
}

/// A real brain runs the set, and the report goes to the file `just eval-eris <brain> --set work`
/// names in its request (`brains::REQUEST`). It reports and never fails on what the brain did.
#[test]
#[ignore = "asks a real brain; run with just eval-eris <brain> --set work"]
fn real_brain() {
    let request = brains::request(&job::root());
    assert_eq!(request.at_once, 1, "the jobs run one after another");
    let named = brains::named(&request.brain).unwrap_or_else(|why| panic!("{why}"));
    let folder: PathBuf = home("jobs-real");
    let report = run::all(
        (&named.name, named.reported()),
        &request.of(job::set(), |job| &job.id),
        &folder,
        REAL,
        |_, state| brains::make(&named, state, ""),
    );
    let beside = run::write(&report, &request.report);
    println!("report: {}", request.report.display());
    println!("what each job heard: {}", beside.display());
}
