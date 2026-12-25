//! The files of the runs that are going on (ADR 0580): in `<data>/agents/runs/`, per run its record
//! (`<id>.json`: the run as it started and its program), what its program writes (`<id>.out`) and
//! its errors (`<id>.err`), kept from its start to its end, so a desk that starts again reads them
//! again, with where a confined run's own temporary folder and proxy are (ADR 0590). A desk without
//! a data folder keeps them in a temporary folder of its own, which ends with it, and so do its
//! runs.

use std::fs::{self, File};
use std::io;
use std::path::{Path, PathBuf};

use desk_bridge::LocalAgentRun;
use serde::{Deserialize, Serialize};
use tempfile::TempDir;

use super::program::Program;
use super::run_confine::Kept;

/// A run as kept while it goes on.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub(crate) struct Record {
    pub(crate) run: LocalAgentRun,
    #[serde(flatten)]
    pub(crate) program: Program,
    /// Its confinement, when it runs confined (ADR 0590).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) confined: Option<Kept>,
}

/// Where the runs' files are.
pub(crate) struct Folder {
    dir: PathBuf,
    /// The temporary folder of a desk without a data folder.
    temp: Option<TempDir>,
}

impl Folder {
    /// `<data>/runs`, or a temporary folder when there is no data folder (or it could not be made).
    pub(crate) fn new(data: Option<&Path>) -> Self {
        if let Some(data) = data {
            return Self {
                dir: data.join("runs"),
                temp: None,
            };
        }
        let temp = tempfile::Builder::new().prefix("desk-runs-").tempdir().ok();
        let dir = temp.as_ref().map_or_else(
            || std::env::temp_dir().join("desk-runs"),
            |t| t.path().to_path_buf(),
        );
        Self { dir, temp }
    }

    /// Whether a run outlives this desk: its files stay for the next start to read.
    pub(crate) fn keeps(&self) -> bool {
        self.temp.is_none()
    }

    pub(crate) fn out(&self, id: &str) -> PathBuf {
        self.dir.join(format!("{id}.out"))
    }

    pub(crate) fn err(&self, id: &str) -> PathBuf {
        self.dir.join(format!("{id}.err"))
    }

    fn record(&self, id: &str) -> PathBuf {
        self.dir.join(format!("{id}.json"))
    }

    /// New, empty output and error files for run `id`, to hand its program.
    pub(crate) fn create(&self, id: &str) -> io::Result<(File, File)> {
        fs::create_dir_all(&self.dir)?;
        Ok((File::create(self.out(id))?, File::create(self.err(id))?))
    }

    /// Write `record` whole, in place of the one before.
    pub(crate) fn keep(&self, record: &Record) {
        let id = &record.run.run_id;
        let Ok(bytes) = serde_json::to_vec(record) else {
            return;
        };
        let temp = self.dir.join(format!(".{id}.json.tmp"));
        if fs::write(&temp, bytes).is_ok() {
            let _ = fs::rename(&temp, self.record(id));
        }
    }

    /// Every record kept, as the desk wrote them; files of runs with no record go.
    pub(crate) fn records(&self) -> Vec<Record> {
        let names: Vec<PathBuf> = fs::read_dir(&self.dir)
            .map(|entries| entries.flatten().map(|e| e.path()).collect())
            .unwrap_or_default();
        let mut records = Vec::new();
        for path in names {
            let Some(id) = path
                .file_stem()
                .and_then(|s| s.to_str())
                .filter(|id| is_run_id(id))
            else {
                continue;
            };
            let record = fs::read(self.record(id))
                .ok()
                .and_then(|bytes| serde_json::from_slice::<Record>(&bytes).ok())
                .filter(|r| r.run.run_id == id);
            match record {
                Some(r) if path.extension().is_some_and(|e| e == "json") => records.push(r),
                Some(_) => {}
                None => {
                    let _ = fs::remove_file(&path);
                }
            }
        }
        records
    }

    /// Remove run `id`'s files.
    pub(crate) fn remove(&self, id: &str) {
        for path in [self.record(id), self.out(id), self.err(id)] {
            let _ = fs::remove_file(path);
        }
    }
}

/// Whether `id` is a run id the desk gives (`run-<n>`), so it names files in the folder alone.
pub(crate) fn is_run_id(id: &str) -> bool {
    number(id).is_some()
}

/// The number of a run id (`run-7` is 7).
pub(crate) fn number(id: &str) -> Option<u64> {
    let digits = id.strip_prefix("run-")?;
    (!digits.is_empty() && digits.bytes().all(|b| b.is_ascii_digit()))
        .then(|| digits.parse().ok())
        .flatten()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_run_ids_name_files() {
        assert_eq!(number("run-12"), Some(12));
        assert!(!is_run_id("run-"));
        assert!(!is_run_id("run-1/../x"));
        assert!(!is_run_id(".run-1"));
    }
}
