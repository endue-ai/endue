//! The tasks Eris delegated, as the runtime's scheduler reports them (ADR 0445, ADR 0507): one JSON
//! file per batch in `delegations/` in the data folder, rewritten as its tasks change. A desk that
//! opens the folder again finds every task that was queued or running `interrupted`: nothing starts
//! again by itself, because a worker may change files. Without a folder they live as long as the
//! core.

use std::fs;
use std::path::PathBuf;

use desk_bridge::{BrainDelegationState as State, BrainDelegationTask as Task};
use serde::{Deserialize, Serialize};

/// The most batches kept; the oldest finished ones go first.
const KEEP_BATCHES: usize = 200;

/// One batch: when it was first kept, for the order, and its tasks in their order.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Batch {
    id: String,
    made: u64,
    tasks: Vec<Task>,
}

#[derive(Default)]
pub(crate) struct Delegations {
    dir: Option<PathBuf>,
    /// Newest first.
    batches: Vec<Batch>,
}

/// Whether a task still waits for or has a worker.
pub(crate) fn busy(task: &Task) -> bool {
    matches!(task.state, State::Queued | State::Running)
}

impl Delegations {
    /// The batches kept in `dir`, their unfinished tasks now `interrupted`.
    pub(crate) fn open(dir: PathBuf) -> Self {
        let mut batches: Vec<Batch> = fs::read_dir(&dir)
            .into_iter()
            .flatten()
            .flatten()
            .filter(|entry| entry.path().extension().is_some_and(|e| e == "json"))
            .filter_map(|entry| fs::read(entry.path()).ok())
            .filter_map(|bytes| serde_json::from_slice(&bytes).ok())
            .collect();
        batches.sort_by(|a, b| b.made.cmp(&a.made).then_with(|| b.id.cmp(&a.id)));
        let mut kept = Self {
            dir: Some(dir),
            batches,
        };
        let at = crate::time::rfc3339_now();
        for index in 0..kept.batches.len() {
            let batch = &mut kept.batches[index];
            let cut: Vec<&mut Task> = batch.tasks.iter_mut().filter(|t| busy(t)).collect();
            if cut.is_empty() {
                continue;
            }
            for task in cut {
                task.state = State::Interrupted;
                task.updated_at = Some(at.clone());
            }
            kept.write(index);
        }
        kept
    }

    /// Keep `tasks`, each in place of the one with its id or added to its batch; a new batch is
    /// the newest.
    pub(crate) fn save(&mut self, tasks: Vec<Task>, made: u64) {
        let at = crate::time::rfc3339_now();
        let mut touched: Vec<String> = Vec::new();
        for mut task in tasks {
            task.updated_at = Some(at.clone());
            if !self.batches.iter().any(|b| b.id == task.batch) {
                let made = self.batches.first().map_or(made, |b| made.max(b.made + 1));
                let batch = Batch {
                    id: task.batch.clone(),
                    made,
                    tasks: Vec::new(),
                };
                self.batches.insert(0, batch);
            }
            if !touched.contains(&task.batch) {
                touched.push(task.batch.clone());
            }
            let Some(batch) = self.batches.iter_mut().find(|b| b.id == task.batch) else {
                continue;
            };
            match batch.tasks.iter_mut().find(|t| t.id == task.id) {
                Some(kept) => *kept = task,
                None => batch.tasks.push(task),
            }
        }
        for id in touched {
            if let Some(index) = self.batches.iter().position(|b| b.id == id) {
                self.write(index);
            }
        }
        self.trim();
    }

    /// Every task, newest batch first.
    pub(crate) fn tasks(&self) -> impl Iterator<Item = &Task> {
        self.batches.iter().flat_map(|b| b.tasks.iter())
    }

    /// Remove every batch none of whose tasks is queued or running; the number of tasks removed.
    pub(crate) fn clear(&mut self) -> u64 {
        let (gone, kept): (Vec<Batch>, Vec<Batch>) = std::mem::take(&mut self.batches)
            .into_iter()
            .partition(|b| !b.tasks.iter().any(busy));
        self.batches = kept;
        let mut cleared = 0;
        for batch in &gone {
            self.remove_file(&batch.id);
            cleared += u64::try_from(batch.tasks.len()).unwrap_or(u64::MAX);
        }
        cleared
    }

    /// Past `KEEP_BATCHES`, the oldest finished batches go.
    fn trim(&mut self) {
        while self.batches.len() > KEEP_BATCHES {
            let Some(oldest) = self.batches.iter().rposition(|b| !b.tasks.iter().any(busy)) else {
                return;
            };
            let batch = self.batches.remove(oldest);
            self.remove_file(&batch.id);
        }
    }

    fn write(&self, index: usize) {
        let (Some(dir), Some(batch)) = (&self.dir, self.batches.get(index)) else {
            return;
        };
        let _ = fs::create_dir_all(dir);
        if let Ok(bytes) = serde_json::to_vec_pretty(batch) {
            let file = dir.join(format!("{}.json", batch.id));
            let temp = dir.join(format!(".{}.json.tmp", batch.id));
            if fs::write(&temp, bytes).is_ok() {
                let _ = fs::rename(&temp, &file);
            }
        }
    }

    fn remove_file(&self, batch: &str) {
        if let Some(dir) = &self.dir {
            let _ = fs::remove_file(dir.join(format!("{batch}.json")));
        }
    }
}
