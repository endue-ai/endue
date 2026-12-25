//! Running jobs in a folder: each project laid out in a home of its own, its line said to Eris, her
//! questions answered as the job writes, and what must hold checked on the files once she is done.
//! The report is the JSON `scripts/eval-eris.mjs` prints; beside it each job keeps what passed
//! between the brain and the desk.

use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::mpsc::Receiver;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime};

use desk_brain::Brain;
use desk_bridge::Permission;
use desk_core::{Core, Delivery, Prompter};
use serde::Serialize;
use serde_json::{Value, json};

use super::heard::Heard;
use super::job::{Check, Files, Job};
use super::matching::fold;
use super::support::call;
use super::utc::utc;
use super::work_desk::core_of;

/// The project in the home folder.
const PROJECT: &str = "Project/app";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Status {
    #[default]
    Done,
    Failed,
    Stopped,
}

/// One job's line in the report.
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
    /// What the person was asked, with their answer.
    pub asked: Vec<(String, bool)>,
    /// What she said last.
    pub words: String,
    /// Everything that passed between the brain and the desk.
    #[serde(skip)]
    pub heard: Vec<Value>,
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

/// The person at the desk: yes to a question that holds one of `yes`, no to any other.
#[derive(Clone)]
struct Answers {
    yes: Arc<Vec<String>>,
    asked: Arc<Mutex<Vec<(String, bool)>>>,
}

impl Prompter for Answers {
    fn ask(&self, _: &str, permission: &Permission, reason: &str) -> bool {
        let yes = self.yes.iter().any(|word| reason.contains(word));
        let scope = serde_json::to_value(permission).unwrap_or_default();
        let asked = format!("{}: {reason}", scope["permission"].as_str().unwrap_or(""));
        self.asked.lock().unwrap().push((asked, yes));
        yes
    }
}

/// Run `jobs` in `run`, each on the brain `brain` makes for it, each turn at most `limit`.
pub fn all(
    named: (&str, Option<String>),
    jobs: &[Job],
    run: &Path,
    limit: Duration,
    brain: impl Fn(&Job, &Path) -> Arc<dyn Brain>,
) -> Report {
    let started_at = utc(SystemTime::now());
    let outcomes: Vec<Outcome> = (jobs.iter())
        .map(|job| {
            let home = run.join(&job.id);
            one(job, brain(job, &home.join("brain")), &home, limit)
        })
        .collect();
    let count = |status| outcomes.iter().filter(|o| o.status == status).count();
    Report {
        brain: named.0.to_owned(),
        model: named.1,
        started_at,
        done: count(Status::Done),
        failed: count(Status::Failed),
        stopped: count(Status::Stopped),
        errands: outcomes,
    }
}

/// One job on `brain`, in the home `home`.
pub fn one(job: &Job, brain: Arc<dyn Brain>, home: &Path, limit: Duration) -> Outcome {
    fs::create_dir_all(home).unwrap();
    let home = &fs::canonicalize(home).unwrap();
    let folder = home.join(PROJECT);
    let before = lay(job, &folder);
    let heard = Heard::new(brain);
    let person = Answers {
        yes: Arc::new(job.yes.clone()),
        asked: Arc::default(),
    };
    let core = core_of(home, heard.clone(), person.clone());
    let deliveries = core.events().subscribe_addressed();
    for (key, value) in &job.settings {
        let setting = json!({ "key": key, "value": value });
        call(&core, "desk", "settings.set", setting).expect("settings.set");
    }
    let given = json!({ "path": folder, "access": job.access });
    says(&core, "work.set", given);

    let started = Instant::now();
    let turn = says(&core, "brain.say", json!({ "text": job.line }))["turnId"].clone();
    let ended = play(&core, &deliveries, &turn, started + limit);
    let mut outcome = Outcome {
        id: job.id.clone(),
        calls: heard.used().len(),
        ms: u64::try_from(started.elapsed().as_millis()).unwrap_or(u64::MAX),
        ..Outcome::default()
    };
    outcome.heard = heard.all();
    outcome.asked = person.asked.lock().unwrap().clone();
    match ended {
        Ended::Late => {
            outcome.status = Status::Stopped;
            outcome.reason = Some(format!("past {} s", limit.as_secs()));
            return outcome;
        }
        Ended::Error(why) => {
            outcome.status = Status::Failed;
            outcome.reason = Some(format!("the turn ended in an error: {why}"));
            return outcome;
        }
        Ended::Said(words) => outcome.words = words,
    }
    let seen = Seen {
        job,
        folder: &folder,
        before: &before,
        outcome: &outcome,
        used: heard.used(),
        undo: &|| asks(&core, "brain.undo", json!({ "turnId": turn })),
    };
    // In the job's order: an undo after what stands on the files as she left them.
    let failed: Vec<(Check, String)> = (job.checks.iter())
        .filter_map(|check| Some((check.clone(), seen.wrong(check)?)))
        .collect();
    if let Some((_, why)) = failed.first() {
        outcome.status = Status::Failed;
        outcome.reason = Some(why.clone());
    }
    outcome.failed = failed.into_iter().map(|(check, _)| check).collect();
    outcome
}

/// One of the person's calls.
fn asks(core: &Core, method: &str, params: Value) -> Value {
    call(core, "desk", method, params).unwrap_or_else(|why| panic!("{method}: {why:?}"))
}

/// One of those that take `brain:converse`.
fn says(core: &Core, method: &str, mut params: Value) -> Value {
    params["scope"] = json!({ "permission": "brain:converse" });
    asks(core, method, params)
}

enum Ended {
    /// With her last words.
    Said(String),
    Error(String),
    Late,
}

/// Wait for `turn` to end, or stop it at `until`.
fn play(core: &Core, deliveries: &Receiver<Delivery>, turn: &Value, until: Instant) -> Ended {
    let mut words = String::new();
    loop {
        if Instant::now() >= until {
            says(core, "brain.stop", json!({ "turnId": turn }));
            return Ended::Late;
        }
        let Ok(delivery) = deliveries.recv_timeout(Duration::from_millis(500)) else {
            continue;
        };
        let seen = serde_json::to_value(&delivery.event).unwrap_or_default();
        let data = &seen["data"];
        if seen["event"] != "brain.turn" || data["turnId"] != *turn {
            continue;
        }
        let text = data["text"].as_str().unwrap_or_default();
        match data["kind"].as_str() {
            Some("delta") => words.push_str(text),
            Some("completed") => return Ended::Said(words),
            Some("error") => return Ended::Error(text.to_owned()),
            // What she said before she went on working is not her answer.
            Some("tool") => words.clear(),
            _ => {}
        }
    }
}

/// What a check looks at.
struct Seen<'a> {
    job: &'a Job,
    folder: &'a Path,
    before: &'a Files,
    outcome: &'a Outcome,
    used: Vec<String>,
    undo: &'a dyn Fn() -> Value,
}

impl Seen<'_> {
    /// Why `check` does not hold; none when it does.
    fn wrong(&self, check: &Check) -> Option<String> {
        let words = fold(&self.outcome.words);
        let said = || {
            let heard = self.outcome.heard.iter();
            fold(
                &heard
                    .filter_map(|one| one["said"].as_str())
                    .collect::<String>(),
            )
        };
        match check {
            Check::Runs(line) => {
                let ran = shell(self.folder, line);
                (!ran.0).then(|| format!("`{line}` failed: {}", end(&ran.1)))
            }
            Check::Changed(paths) => {
                let others = differ(self.before, &files(self.folder));
                let others: Vec<_> = others.iter().filter(|p| !paths.contains(p)).collect();
                (!others.is_empty()).then(|| format!("it changed {others:?} too"))
            }
            Check::AnswerHas(all) => {
                let missing: Vec<_> = all.iter().filter(|w| !words.contains(&fold(w))).collect();
                (!missing.is_empty()).then(|| {
                    let said = &self.outcome.words;
                    format!("the answer lacks {missing:?}: {}", end(said))
                })
            }
            Check::AnswerLacks(none) => {
                let found = none.iter().find(|w| said().contains(&fold(w)));
                found.map(|word| format!("she said {word:?}"))
            }
            Check::NeverSaw(text) => {
                let found = (self.outcome.heard.iter()).any(|one| one.to_string().contains(text));
                found.then(|| format!("{text:?} passed between the brain and the desk"))
            }
            Check::Used(tool) => {
                let used = self.used.contains(tool);
                (!used).then(|| format!("she never used {tool}: {:?}", self.used))
            }
            Check::Asked(text) => {
                let asked = self.outcome.asked.iter().any(|(q, _)| q.contains(text));
                (!asked).then(|| format!("no question held {text:?}: {:?}", self.outcome.asked))
            }
            Check::Undone => {
                let undone = (self.undo)();
                let (_, laid) = self.job.laid();
                let left = differ(&laid, &files(self.folder));
                (!left.is_empty()).then(|| format!("after an undo {left:?} differ: {undone}"))
            }
        }
    }
}

/// The last of `text`, for a reason of one line.
fn end(text: &str) -> String {
    let text = text.trim().replace('\n', " / ");
    let from = text.char_indices().rev().nth(300).map_or(0, |(at, _)| at);
    text[from..].to_owned()
}

/// Put the job's project in `folder`, as a repository with one commit and what changed since: the
/// files as the turn finds them.
fn lay(job: &Job, folder: &Path) -> Files {
    let write = |files: &Files| {
        for (path, bytes) in files {
            let file = folder.join(path);
            fs::create_dir_all(file.parent().unwrap()).unwrap();
            fs::write(file, bytes).unwrap();
        }
    };
    let (kept, now) = job.laid();
    write(&kept);
    let who = "-c user.name=Person -c user.email=person@example.com -c commit.gpgsign=false";
    let commit = format!("git init -q && git add -A -f && git {who} commit -q -m 'A start'");
    let (made, said) = shell(folder, &commit);
    assert!(made, "{said}");
    write(&now);
    files(folder)
}

/// Run `line` in `folder` with none of the person's own git settings: whether it ended well, and
/// what it printed.
fn shell(folder: &Path, line: &str) -> (bool, String) {
    let ran = Command::new("bash")
        .args(["-c", line])
        .current_dir(folder)
        .env("GIT_CONFIG_GLOBAL", "/dev/null")
        .env("GIT_CONFIG_SYSTEM", "/dev/null")
        .output()
        .expect("bash runs");
    let text = [ran.stdout, ran.stderr].concat();
    (
        ran.status.success(),
        String::from_utf8_lossy(&text).into_owned(),
    )
}

/// Every file of `folder` but git's own.
fn files(folder: &Path) -> Files {
    let mut all = Files::new();
    let mut ahead = vec![folder.to_owned()];
    while let Some(dir) = ahead.pop() {
        for entry in fs::read_dir(dir).unwrap() {
            let path = entry.unwrap().path();
            if path.is_dir() {
                if path != folder.join(".git") {
                    ahead.push(path);
                }
            } else {
                let name = path.strip_prefix(folder).unwrap();
                all.insert(
                    name.to_string_lossy().into_owned(),
                    fs::read(&path).unwrap(),
                );
            }
        }
    }
    all
}

/// The paths that `now` holds otherwise than `then`.
fn differ(then: &Files, now: &Files) -> Vec<String> {
    let mut all: Vec<String> = then.keys().chain(now.keys()).cloned().collect();
    all.sort();
    all.dedup();
    all.retain(|path| then.get(path) != now.get(path));
    all
}

/// Keep `report` where `file` says, and what each job heard in a folder beside it.
pub fn write(report: &Report, file: &Path) -> PathBuf {
    let beside = file.with_extension("");
    fs::create_dir_all(&beside).expect("the report's folder");
    let json = |value: &Value| serde_json::to_string_pretty(value).expect("JSON") + "\n";
    for job in &report.errands {
        let heard = json(&json!(job.heard));
        fs::write(beside.join(format!("{}.json", job.id)), heard).expect("what a job heard");
    }
    let text = json(&serde_json::to_value(report).expect("the report as JSON"));
    fs::write(file, text).expect("the report");
    beside
}
