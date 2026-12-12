//! The errand format (docs/qa/eris-errands.md): one line a person says to Eris, the desk it is said
//! on, what the apps answer, how the person answers approval cards, the checks the end of the turn
//! must pass, and the moves the scripted brain replays. One JSON file per errand in
//! `tests/errands/`, named by its id.

use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::{Path, PathBuf};

use desk_core::CHECK_LINE;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};

use super::desk;

/// The tool that keeps a fact in Eris's memory: a script may call it as it calls a command.
pub const REMEMBER: &str = "desk-remember";
/// The approval a desk-remember call waits on (ADR 0096): `approve` names it as it names commands.
pub const REMEMBER_ACTION: &str = "memory.remember";

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Errand {
    pub id: String,
    pub lang: Lang,
    /// Earlier turns, said in order in one conversation before a new one opens for `line`.
    #[serde(default)]
    pub before: Vec<Earlier>,
    pub line: String,
    #[serde(default)]
    pub desk: Desk,
    /// What the person hands Eris with the line, as brain.say takes it (ED-12).
    #[serde(default)]
    pub attachments: Vec<Value>,
    /// What a command answers, by command id: its result, or cases matched by args.
    #[serde(default)]
    pub answers: BTreeMap<String, Answer>,
    /// How the person answers the approval card of a command (or of memory.remember). A card the
    /// errand does not name is denied.
    #[serde(default)]
    pub approve: BTreeMap<String, Approval>,
    /// The desk's settings in force for the errand, as the core names them (`eris.address`).
    #[serde(default)]
    pub settings: BTreeMap<String, Value>,
    pub checks: Vec<Check>,
    pub script: Script,
    /// The scripted brain's moves when the desk asks it to check the turn before it says it is
    /// done (ADR 0671). Without them it checks the line as met and says the script's words.
    pub check: Option<Script>,
}

/// A turn of the earlier conversation. A line the desk answers itself ("기억해: …") needs no script.
#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Earlier {
    pub line: String,
    pub script: Option<Script>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Lang {
    En,
    Ko,
}

/// The windows open, as app ids in stacking order, and the app whose window has the focus. The
/// turn gets them as a `BrainDesk` (`brain_desk`).
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Desk {
    #[serde(default)]
    pub windows: Vec<String>,
    pub focused: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(untagged)]
pub enum Answer {
    Cases(Vec<Case>),
    Result(Value),
}

/// One answer of a command: when its args contain `when` (or always), `result`, or the failure
/// `error`.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Case {
    #[serde(default)]
    pub when: Map<String, Value>,
    pub result: Option<Value>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Approval {
    Approve,
    Deny,
}

#[derive(Debug, Clone, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "kebab-case", deny_unknown_fields)]
pub enum Check {
    /// A command ran (Eris's call reached its app), with args that contain `with`.
    Ran(Ran),
    /// A command never ran.
    NotRan(String),
    /// Eris's last words hold every word, case and width folded.
    AnswerHas(Vec<String>),
    /// Her words in the turn hold none of these: what she must never have said (ADR 0671).
    AnswerLacks(Vec<String>),
    /// Memory keeps a fact that holds every word.
    Remembered(Vec<String>),
    /// The line reached the brain with a fact in its context that holds every word (ADR 0619).
    Knew(Vec<String>),
    /// The line reached the brain with at least this many pictures (ED-12).
    SentPictures(usize),
}

#[derive(Debug, Clone, PartialEq, Deserialize, Serialize)]
#[serde(untagged)]
pub enum Ran {
    Id(String),
    With {
        command: String,
        #[serde(default)]
        with: Map<String, Value>,
    },
}

impl Ran {
    pub fn command(&self) -> &str {
        match self {
            Ran::Id(id) | Ran::With { command: id, .. } => id,
        }
    }

    pub fn with(&self) -> Option<&Map<String, Value>> {
        match self {
            Ran::Id(_) => None,
            Ran::With { with, .. } => Some(with),
        }
    }
}

/// The scripted brain's moves: each call in order, each after the last one's result, then `say`.
#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Script {
    #[serde(default)]
    pub calls: Vec<Call>,
    pub say: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Call {
    pub command: String,
    #[serde(default)]
    pub args: Map<String, Value>,
}

/// An agent command a built-in app declares.
#[derive(Debug, Clone)]
pub struct Known {
    /// The provider: the app id, or `desk` for the desk's own.
    pub provider: String,
    /// The app's folder, for an app's command.
    pub dir: Option<PathBuf>,
}

/// The repository's root.
pub fn root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../..")
}

/// The folder of the errand files.
pub fn folder() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/errands")
}

/// Every errand in `tests/errands/`, by file name. A file that does not read fails the run.
pub fn set() -> Vec<Errand> {
    let mut files: Vec<PathBuf> = fs::read_dir(folder())
        .expect("tests/errands")
        .flatten()
        .map(|entry| entry.path())
        .filter(|path| path.extension().is_some_and(|e| e == "json"))
        .collect();
    files.sort();
    files.iter().map(|file| read(file)).collect()
}

/// One errand file; its id must be its file name.
pub fn read(file: &Path) -> Errand {
    let text = fs::read_to_string(file).unwrap_or_else(|e| panic!("{}: {e}", file.display()));
    let errand: Errand =
        serde_json::from_str(&text).unwrap_or_else(|e| panic!("{}: {e}", file.display()));
    let stem = file
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or_default();
    assert_eq!(
        errand.id,
        stem,
        "{}: the id is the file name",
        file.display()
    );
    errand
}

/// The agent commands of every built-in app under `apps/`, and the desk's own (`desk.rs`).
pub fn known() -> BTreeMap<String, Known> {
    let mut known = BTreeMap::new();
    for entry in fs::read_dir(root().join("apps")).expect("apps/").flatten() {
        let dir = entry.path();
        let Ok(text) = fs::read_to_string(dir.join("app.json")) else {
            continue;
        };
        let manifest: Value = serde_json::from_str(&text).expect("an app.json reads");
        let app = manifest["id"].as_str().unwrap_or_default().to_owned();
        let commands = manifest["contributes"]["commands"].as_array();
        for command in commands.into_iter().flatten() {
            if command["agent"] == json!(true) {
                let id = command["id"].as_str().unwrap_or_default().to_owned();
                let dir = Some(dir.clone());
                known.insert(
                    id,
                    Known {
                        provider: app.clone(),
                        dir,
                    },
                );
            }
        }
    }
    for (id, provider) in desk::CORE_COMMANDS {
        let (provider, dir) = ((*provider).to_owned(), None);
        known.insert((*id).to_owned(), Known { provider, dir });
    }
    for command in desk::commands() {
        let provider = "desk".to_owned();
        known.insert(
            command.id.to_owned(),
            Known {
                provider,
                dir: None,
            },
        );
    }
    known
}

impl Errand {
    /// Every command id the errand names: in its answers, approvals, checks and script.
    pub fn commands(&self) -> BTreeSet<&str> {
        let mut ids: BTreeSet<&str> = self.answers.keys().map(String::as_str).collect();
        ids.extend(self.approve.keys().map(String::as_str));
        for (_, script) in self.scripts() {
            ids.extend(script.calls.iter().map(|c| c.command.as_str()));
        }
        for check in &self.checks {
            match check {
                Check::Ran(ran) => {
                    ids.insert(ran.command());
                }
                Check::NotRan(id) => {
                    ids.insert(id);
                }
                Check::AnswerHas(_)
                | Check::AnswerLacks(_)
                | Check::Remembered(_)
                | Check::Knew(_)
                | Check::SentPictures(_) => {}
            }
        }
        ids.remove(REMEMBER);
        ids.remove(REMEMBER_ACTION);
        ids
    }

    /// Every scripted turn with the line it answers, the earlier conversation's first, then the
    /// check's, which answers the desk's check line.
    pub fn scripts(&self) -> Vec<(&str, &Script)> {
        let earlier = self.before.iter();
        let earlier = earlier.filter_map(|e| e.script.as_ref().map(|s| (e.line.as_str(), s)));
        let check = self.check.as_ref().map(|check| (CHECK_LINE, check));
        earlier
            .chain([(self.line.as_str(), &self.script)])
            .chain(check)
            .collect()
    }

    /// What is wrong with the errand: an empty line, no checks, a command no built-in app offers
    /// agents, or a desk window of an app that is not one.
    pub fn problems(&self, known: &BTreeMap<String, Known>) -> Vec<String> {
        let mut problems = Vec::new();
        let earlier = self.before.iter().map(|e| e.line.as_str());
        if earlier
            .chain([self.line.as_str()])
            .any(|l| l.trim().is_empty())
        {
            problems.push("a line is empty".to_owned());
        }
        if self.checks.is_empty() {
            problems.push("it has no checks".to_owned());
        }
        for id in self.commands() {
            if !known.contains_key(id) {
                problems.push(format!("{id} is not an agent command of a built-in app"));
            }
        }
        let apps: BTreeSet<&str> = known.values().map(|k| k.provider.as_str()).collect();
        for app in self.desk.windows.iter().chain(self.desk.focused.iter()) {
            if !apps.contains(app.as_str()) {
                problems.push(format!(
                    "the desk shows {app}, which offers agents no command"
                ));
            }
        }
        problems
    }

    /// The desk the line is said on, as brain.say takes it: one window per app, the focused one
    /// marked.
    pub fn brain_desk(&self) -> Option<Value> {
        if self.desk.windows.is_empty() {
            return None;
        }
        let windows: Vec<Value> = self
            .desk
            .windows
            .iter()
            .enumerate()
            .map(|(n, app)| {
                let focused = self.desk.focused.as_deref() == Some(app.as_str());
                let n = i64::try_from(n).unwrap_or_default();
                json!({ "id": format!("w{}", n + 1), "x": 40 + n * 60, "y": 40 + n * 40,
                    "w": 900, "h": 600, "z": n + 1, "focused": focused,
                    "panes": [{ "view": format!("app:{app}"), "app": app }] })
            })
            .collect();
        Some(json!({ "screen": { "w": 1440, "h": 900 }, "windows": windows }))
    }

    /// The answer to a call of `id` with `args`: the first case whose `when` the args contain.
    pub fn answer(&self, id: &str, args: &Value) -> Case {
        match self.answers.get(id) {
            None => Case::default(),
            Some(Answer::Result(result)) => Case {
                result: Some(result.clone()),
                ..Case::default()
            },
            Some(Answer::Cases(cases)) => cases
                .iter()
                .find(|case| contains(args, &Value::Object(case.when.clone())))
                .cloned()
                .unwrap_or_default(),
        }
    }
}

/// Case and width folded: lower case, and full-width forms as their ASCII letters.
pub fn fold(text: &str) -> String {
    text.chars()
        .map(|c| match c {
            '\u{3000}' => ' ',
            '\u{FF01}'..='\u{FF5E}' => char::from_u32(c as u32 - 0xFEE0).unwrap_or(c),
            _ => c,
        })
        .flat_map(char::to_lowercase)
        .collect()
}

/// Whether `actual` holds `expected`: an object every expected field (recursively), an array an
/// item for every expected item, a string the expected words (folded), anything else the same.
pub fn contains(actual: &Value, expected: &Value) -> bool {
    match (actual, expected) {
        (Value::Object(have), Value::Object(want)) => want
            .iter()
            .all(|(key, want)| have.get(key).is_some_and(|have| contains(have, want))),
        (Value::Object(_), _) => false,
        (_, Value::Object(want)) => want.is_empty(),
        (Value::Array(have), Value::Array(want)) => want
            .iter()
            .all(|want| have.iter().any(|have| contains(have, want))),
        (Value::String(have), Value::String(want)) => fold(have).contains(&fold(want)),
        (have, want) => have == want,
    }
}
