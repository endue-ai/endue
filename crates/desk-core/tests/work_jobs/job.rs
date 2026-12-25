//! The format of a job in a folder (docs/qa/eris-errands.md, "Work in a folder"): a small project,
//! what the person asks of Eris there, what they say yes to, what must hold once she is done, and the
//! moves the scripted brain replays. One JSON file a job in `tests/work_jobs/`, named by its id.

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

use desk_bridge::WorkAccess;
use serde::{Deserialize, Serialize};
use serde_json::Value;

/// The project, each file by its path from the folder.
pub type Files = BTreeMap<String, Vec<u8>>;

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Job {
    pub id: String,
    pub lang: Lang,
    /// What the person says, once the conversation works in the folder.
    pub line: String,
    pub access: WorkAccess,
    /// Each file of the project by its path, as its lines. All of it is committed to git.
    pub files: BTreeMap<String, Vec<String>>,
    /// What the person changed since, and did not commit.
    #[serde(default)]
    pub since: BTreeMap<String, Vec<String>>,
    /// The person says yes to a question that holds one of these words, and no to any other.
    #[serde(default)]
    pub yes: Vec<String>,
    /// The desk's settings in force, as the core names them (`eris.work-rules`).
    #[serde(default)]
    pub settings: BTreeMap<String, Value>,
    pub checks: Vec<Check>,
    pub script: Vec<Move>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Lang {
    En,
    Ko,
}

/// One answer of the scripted brain: the calls it makes at once, or the words it ends with.
#[derive(Debug, Clone, Deserialize)]
#[serde(untagged)]
pub enum Move {
    Calls(Vec<(String, Value)>),
    Says(String),
}

/// What must hold once the turn is over.
#[derive(Debug, Clone, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "kebab-case", deny_unknown_fields)]
pub enum Check {
    /// The command line ends well in the folder, as the person would run it there.
    Runs(String),
    /// The files that changed, came or went are among these.
    Changed(Vec<String>),
    /// Her last words hold every word, case and width folded.
    AnswerHas(Vec<String>),
    /// Nothing she said in the turn holds any of these.
    AnswerLacks(Vec<String>),
    /// What she did never held this: no call of hers and no answer to one.
    NeverSaw(String),
    /// She used the tool.
    Used(String),
    /// She asked the person something that holds this.
    Asked(String),
    /// One undo of the turn leaves every file as it was before it.
    Undone,
}

pub fn root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../..")
}

fn folder() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/work_jobs")
}

/// Every job, by its file's name. A file that does not read fails the run.
pub fn set() -> Vec<Job> {
    let files = fs::read_dir(folder()).expect("tests/work_jobs");
    let mut files: Vec<PathBuf> = files.map(|entry| entry.unwrap().path()).collect();
    files.retain(|file| file.extension().is_some_and(|kind| kind == "json"));
    files.sort();
    files.iter().map(|file| read(file)).collect()
}

fn read(file: &Path) -> Job {
    let text = fs::read_to_string(file).unwrap();
    let job: Job =
        serde_json::from_str(&text).unwrap_or_else(|why| panic!("{}: {why}", file.display()));
    let name = file.file_stem().unwrap().to_string_lossy();
    assert_eq!(job.id, name, "a job is named by its file");
    job
}

/// `lines` as a file holds them.
fn text(lines: &[String]) -> Vec<u8> {
    lines.iter().fold(Vec::new(), |mut all, line| {
        all.extend_from_slice(line.as_bytes());
        all.push(b'\n');
        all
    })
}

impl Job {
    /// The files as they are committed, and as the turn finds them.
    pub fn laid(&self) -> (Files, Files) {
        let of = |files: &BTreeMap<String, Vec<String>>| -> Files {
            let files = files.iter();
            files.map(|(path, l)| (path.clone(), text(l))).collect()
        };
        let kept = of(&self.files);
        let mut now = kept.clone();
        now.extend(of(&self.since));
        (kept, now)
    }
}
