//! A fixed set of errands for Eris (docs/qa/eris-errands.md): lines a person says, each on a desk
//! of its own whose apps answer from fixtures, checked at the end of the turn. The scripted brain
//! replays each errand's moves, so the set and its checks are tested on every change; `real_brain`
//! runs the set against a real brain (`just eval-eris <brain>`) and only reports.

mod common;
mod support;

#[path = "errands/brains.rs"]
mod brains;
#[allow(dead_code, reason = "the computer tasks change its brain")]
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
#[allow(dead_code, reason = "the closing words need a brain that ends turns")]
#[path = "errands/scripted.rs"]
mod scripted;

use std::path::Path;
use std::process::Command;
use std::sync::Arc;
use std::time::Duration;

use common::Echo;
use desk_brain::Brain;
use errand::{Check, Errand, Lang, Ran};
use run::Status;
use serde_json::{Value, json};

/// A scripted turn ends well within this.
const SCRIPTED: Duration = Duration::from_secs(30);
/// A real brain's turn is stopped past this.
const REAL: Duration = Duration::from_secs(180);

fn scripted_run(tag: &str, errands: &[Errand], echo: &Echo) -> (run::Report, std::path::PathBuf) {
    let folder = run::folder(tag);
    let brain = |errand: &Errand, _: &Path| {
        scripted::Scripted::turns(echo.url(), &scripted::played(errand)) as Arc<dyn Brain>
    };
    let report = run::side_by_side(4, "scripted", None, errands, &folder, SCRIPTED, brain);
    (report, folder)
}

fn errand_named(id: &str) -> Errand {
    errand::read(&errand::folder().join(format!("{id}.json")))
}

#[test]
fn every_errand_file_reads_and_names_known_commands() {
    let known = errand::known();
    let set = errand::set();
    assert!(
        set.len() >= 30,
        "{} errands; the set holds at least 30",
        set.len()
    );
    let korean = set.iter().filter(|e| e.lang == Lang::Ko).count();
    assert!(korean >= 10, "{korean} errands in Korean; at least 10");
    let problems: Vec<String> = set
        .iter()
        .flat_map(|e| {
            e.problems(&known)
                .into_iter()
                .map(|p| format!("{}: {p}", e.id))
        })
        .collect();
    assert!(problems.is_empty(), "{problems:#?}");
}

#[test]
fn the_scripted_brain_passes_every_errand() {
    let echo = Echo::start();
    let set = errand::set();
    let (report, folder) = scripted_run("scripted", &set, &echo);
    for (outcome, errand) in report.errands.iter().zip(&set) {
        assert_eq!(
            outcome.status,
            Status::Done,
            "{}: {:?}",
            outcome.id,
            outcome.reason
        );
        // A turn that changed something also played its check (ADR 0671).
        let checked = outcome
            .ran
            .iter()
            .any(|(id, _)| id == desk_core::CHECK_COMMAND);
        let check = errand.check.as_ref().map_or(1, |check| check.calls.len());
        let calls = errand.script.calls.len() + if checked { check } else { 0 };
        assert_eq!(outcome.calls, calls, "{}", outcome.id);
    }
    assert_eq!(report.done, set.len());
    // The report is the one the recipe prints: its summary lists every errand as done.
    let file = folder.join("report.json");
    run::report::write(&report, &file);
    let script = errand::root().join("scripts/eval-eris.mjs");
    let printed = Command::new("node")
        .arg(script)
        .arg("summary")
        .arg(&file)
        .output()
        .expect("node runs scripts/eval-eris.mjs");
    let text = String::from_utf8_lossy(&printed.stdout);
    assert!(
        printed.status.success(),
        "{text}{}",
        String::from_utf8_lossy(&printed.stderr)
    );
    for errand in &set {
        let line = text
            .lines()
            .find(|l| l.contains(&format!(" {} ", errand.id)));
        assert!(
            line.is_some_and(|l| l.contains("done")),
            "{}: {text}",
            errand.id
        );
    }
}

#[test]
fn a_check_that_fails_is_reported_with_its_reason() {
    let echo = Echo::start();
    let right = errand_named("git-branch");
    let mut wrong_command = right.clone();
    wrong_command.id = "git-branch-wrong-command".to_owned();
    wrong_command.script.calls[0].command = "endue.git.commits".to_owned();
    let mut no_words = right.clone();
    no_words.id = "git-branch-no-words".to_owned();
    no_words.script.say = "I could not tell.".to_owned();
    let (report, _) = scripted_run("failing", &[wrong_command, no_words, right], &echo);
    let [wrong_command, no_words, right] = &report.errands[..] else {
        panic!("three errands reported: {:?}", report.errands);
    };
    assert_eq!(wrong_command.status, Status::Failed);
    assert!(
        matches!(wrong_command.failed[..], [Check::Ran(ref ran)] if ran.commands() == ["endue.git.state"])
    );
    assert!(
        wrong_command
            .reason
            .as_deref()
            .unwrap_or("")
            .contains("endue.git.state")
    );
    assert_eq!(no_words.status, Status::Failed);
    assert!(
        matches!(no_words.failed[..], [Check::AnswerHas(_)]),
        "{:?}",
        no_words.failed
    );
    assert!(no_words.reason.as_deref().unwrap_or("").contains("lacks"));
    assert_eq!(right.status, Status::Done);
    assert_eq!((report.done, report.failed, report.stopped), (1, 2, 0));
    let json = serde_json::to_value(&report).unwrap();
    assert_eq!(
        json["errands"][0]["failed"][0],
        json!({ "ran": "endue.git.state" })
    );
    assert!(json["errands"][2].get("failed").is_none());
}

#[test]
fn an_errand_answers_approval_cards_as_written() {
    let echo = Echo::start();
    let approved = errand_named("terminal-run-tests");
    let run_command = "endue.terminal.run";
    assert!(approved.approve.contains_key(run_command));
    let mut denied = approved.clone();
    denied.id = "terminal-run-tests-denied".to_owned();
    denied.approve.clear();
    denied.checks = vec![Check::NotRan(Ran::Id(run_command.to_owned()))];
    let (report, _) = scripted_run("approvals", &[approved, denied], &echo);
    let [approved, denied] = &report.errands[..] else {
        panic!("two errands reported");
    };
    for outcome in [approved, denied] {
        assert!(
            run::carded(outcome, run_command),
            "{}: a card for the run",
            outcome.id
        );
        assert_eq!(
            outcome.status,
            Status::Done,
            "{}: {:?}",
            outcome.id,
            outcome.reason
        );
    }
    assert!(approved.ran.iter().any(|(id, _)| id == run_command));
    assert!(denied.ran.iter().all(|(id, _)| id != run_command));
    // The same check fails the other way round.
    let ran = Check::Ran(Ran::Id(run_command.to_owned()));
    let mut backwards = errand_named("terminal-run-tests");
    backwards.id = "terminal-run-tests-backwards".to_owned();
    backwards.approve.clear();
    backwards.checks = vec![ran];
    let (report, _) = scripted_run("approvals-backwards", &[backwards], &echo);
    assert_eq!(report.errands[0].status, Status::Failed);
}

/// ED-06 (ADR 0480): Eris's clipboard read waits for a card unless the person's line names the
/// clipboard; her write never does.
#[test]
fn a_line_that_names_the_clipboard_removes_the_card() {
    let echo = Echo::start();
    let read = "desk.clipboard.read";
    let named = errand_named("clipboard-summarise");
    assert!(named.approve.is_empty(), "the errand answers no card");
    let mut unnamed = named.clone();
    unnamed.id = "clipboard-unnamed".to_owned();
    unnamed.line = "Summarise this for me".to_owned();
    unnamed
        .approve
        .insert(read.to_owned(), errand::Approval::Approve);
    let mut refused = unnamed.clone();
    refused.id = "clipboard-refused".to_owned();
    refused.approve.clear();
    refused.checks = vec![Check::NotRan(Ran::Id(read.to_owned()))];
    let write = errand_named("clipboard-copy-command");
    let set = [named, unnamed, refused, write];
    let (report, _) = scripted_run("clipboard", &set, &echo);
    let [named, unnamed, refused, write] = &report.errands[..] else {
        panic!("four errands reported");
    };
    for outcome in [named, unnamed, refused, write] {
        assert_eq!(
            outcome.status,
            Status::Done,
            "{}: {:?}",
            outcome.id,
            outcome.reason
        );
    }
    assert!(
        !run::carded(named, read),
        "the line names the clipboard: no card"
    );
    assert!(run::carded(unnamed, read), "a line that does not: a card");
    assert!(run::carded(refused, read));
    assert!(
        !run::carded(write, "desk.clipboard.write"),
        "a write needs no card"
    );
}

/// JV-24 (ADR 0619): what the person corrects in one conversation reaches the next one's turn, kept
/// by Eris at the default level without a card, or by the person's own "Remember: …".
#[test]
fn a_correction_in_one_conversation_changes_the_next() {
    let echo = Echo::start();
    let pnpm = errand_named("memory-correction-pnpm");
    let folder = errand_named("memory-correction-folder");
    for errand in [&pnpm, &folder] {
        let knew = errand.checks.iter().any(|c| matches!(c, Check::Knew(_)));
        assert!(knew && !errand.before.is_empty(), "{}", errand.id);
    }
    let mut forgotten = pnpm.clone();
    forgotten.id = "memory-correction-pnpm-forgotten".to_owned();
    forgotten.before.clear();
    forgotten.checks.retain(|c| matches!(c, Check::Knew(_)));
    let (report, _) = scripted_run("corrections", &[pnpm, folder, forgotten], &echo);
    let [pnpm, folder, forgotten] = &report.errands[..] else {
        panic!("three errands reported");
    };
    for outcome in [pnpm, folder] {
        let id = &outcome.id;
        assert_eq!(outcome.status, Status::Done, "{id}: {:?}", outcome.reason);
        // Only the last turn's calls and runs are the errand's.
        let earlier = outcome
            .ran
            .iter()
            .filter(|(_, a)| a["folder"] == "~/Documents");
        // Her check before she says it is done is the desk's, not the errand's (ADR 0671).
        let checks = outcome
            .ran
            .iter()
            .filter(|(c, _)| c == desk_core::CHECK_COMMAND);
        let calls = outcome.calls - checks.count();
        assert_eq!((calls, earlier.count()), (1, 0), "{id}");
    }
    let carded = run::carded(pnpm, "memory.remember");
    assert!(!carded, "the default level keeps it without a card");
    assert_eq!(forgotten.status, Status::Failed);
    assert!(matches!(forgotten.failed[..], [Check::Knew(_)]));
}

#[test]
fn the_run_never_reaches_the_real_home() {
    let echo = Echo::start();
    let set = errand::set();
    // Paths in the fixtures are the core's own home's (~/…), never a machine's.
    let mut absolute = Vec::new();
    for errand in &set {
        let mut strings = Vec::new();
        for answer in errand.answers.values() {
            strings_in(
                &serde_json::to_value(answer_value(answer)).unwrap(),
                &mut strings,
            );
        }
        for (_, script) in errand.scripts() {
            for call in &script.calls {
                strings_in(&Value::Object(call.args.clone()), &mut strings);
            }
        }
        absolute.extend(
            strings
                .into_iter()
                .filter(|s| s.starts_with('/') || s.contains(":\\"))
                .map(|s| format!("{}: {s}", errand.id)),
        );
    }
    assert!(absolute.is_empty(), "{absolute:#?}");
    let picked: Vec<Errand> = ["files-read-todo", "memory-pnpm", "notes-append-milk"]
        .iter()
        .map(|id| errand_named(id))
        .collect();
    let folder = run::folder("home");
    let brains: std::sync::Mutex<Vec<Arc<scripted::Scripted>>> = Default::default();
    let report = run::all("scripted", None, &picked, &folder, SCRIPTED, |errand, _| {
        let brain = scripted::Scripted::new(echo.url(), errand.script.clone());
        brains.lock().unwrap().push(brain.clone());
        brain as Arc<dyn Brain>
    });
    assert_eq!(report.done, picked.len(), "{:?}", report.errands);
    // What the core wrote is in the run's folder: each errand's home, and Eris's memory there.
    for errand in &picked {
        assert!(folder.join(&errand.id).is_dir(), "{}", errand.id);
    }
    assert!(folder.join("memory-pnpm/data/memory").is_dir());
    // Nothing of the machine's home reaches the brain.
    let real = std::env::var("HOME").unwrap_or_default();
    for brain in brains.lock().unwrap().iter() {
        let asked = serde_json::to_string(&*brain.asked.lock().unwrap()).unwrap();
        let results = serde_json::to_string(&*brain.results.lock().unwrap()).unwrap();
        assert!(
            real.len() < 2 || !asked.contains(&real),
            "a turn names the real home"
        );
        assert!(
            real.len() < 2 || !results.contains(&real),
            "a result names the real home"
        );
    }
}

/// A real brain runs the set, and the report goes to the file `just eval-eris <brain>` names in
/// its request (`brains::REQUEST`). It reports and never fails on what the brain did.
#[test]
#[ignore = "asks a real brain; run with just eval-eris <brain>"]
fn real_brain() {
    let request = brains::request(&errand::root());
    let named = brains::named(&request.brain).unwrap_or_else(|why| panic!("{why}"));
    let echo = Echo::start();
    let set = request.of(errand::set(), |errand| &errand.id);
    let folder = run::folder("real");
    let report = run::side_by_side(
        request.at_once,
        &named.name,
        named.reported(),
        &set,
        &folder,
        REAL,
        |_, home| brains::make(&named, home, echo.url()),
    );
    run::report::write(&report, &request.report);
    println!("report: {}", request.report.display());
}

fn answer_value(answer: &errand::Answer) -> Value {
    match answer {
        errand::Answer::Result(value) => value.clone(),
        errand::Answer::Cases(cases) => json!(
            cases
                .iter()
                .map(|c| json!({ "when": c.when, "result": c.result, "error": c.error }))
                .collect::<Vec<_>>()
        ),
    }
}

fn strings_in(value: &Value, out: &mut Vec<String>) {
    match value {
        Value::String(s) => out.push(s.clone()),
        Value::Array(items) => items.iter().for_each(|v| strings_in(v, out)),
        Value::Object(map) => map.values().for_each(|v| strings_in(v, out)),
        _ => {}
    }
}
