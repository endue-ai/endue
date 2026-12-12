//! Shortcuts in memory, for tests here and in the crates above. It lists what it was given, records
//! every run with its input as a [`Run`], and answers the output given for that shortcut; a run of
//! an identifier it does not list is `not_found`, as the program's is. A shortcut it [`holds`]
//! runs until its stop is raised, as a slow one would; a stop raised first ends a run unrecorded.
//!
//! [`holds`]: FakeShortcuts::holds

use std::collections::{BTreeMap, BTreeSet};
use std::sync::{Mutex, MutexGuard};
use std::thread;
use std::time::{Duration, Instant};

use super::{Ran, Shortcut, Shortcuts, Stop, stopped};
use crate::{Error, ErrorCode};

/// The longest a held run waits for its stop before it ends by itself.
const HELD_MAX: Duration = Duration::from_secs(20);

/// A run the fake was asked for, in order.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Run {
    pub id: String,
    pub input: Option<String>,
}

#[derive(Debug, Default)]
struct Inner {
    listed: Vec<Shortcut>,
    outputs: BTreeMap<String, String>,
    held: BTreeSet<String>,
    running: usize,
    runs: Vec<Run>,
}

/// Lists the shortcuts it was made with, in that order.
#[derive(Debug, Default)]
pub struct FakeShortcuts {
    inner: Mutex<Inner>,
}

impl FakeShortcuts {
    /// Shortcuts named by `(identifier, name)`.
    pub fn new(listed: &[(&str, &str)]) -> Self {
        let listed = listed.iter().map(|(id, name)| Shortcut {
            id: (*id).to_owned(),
            name: (*name).to_owned(),
        });
        let inner = Inner {
            listed: listed.collect(),
            ..Inner::default()
        };
        Self {
            inner: Mutex::new(inner),
        }
    }

    /// What a run of `id` prints from now on.
    pub fn prints(&self, id: &str, output: &str) {
        self.lock().outputs.insert(id.to_owned(), output.to_owned());
    }

    /// A run of `id` from now on goes on until its stop is raised.
    pub fn holds(&self, id: &str) {
        self.lock().held.insert(id.to_owned());
    }

    /// How many runs are going on now.
    pub fn running(&self) -> usize {
        self.lock().running
    }

    /// Every run so far, in order.
    pub fn runs(&self) -> Vec<Run> {
        self.lock().runs.clone()
    }

    fn lock(&self) -> MutexGuard<'_, Inner> {
        self.inner.lock().unwrap_or_else(|e| e.into_inner())
    }
}

impl Shortcuts for FakeShortcuts {
    fn list(&self) -> Result<Vec<Shortcut>, Error> {
        Ok(self.lock().listed.clone())
    }

    fn run(&self, id: &str, input: Option<&str>, stop: &Stop) -> Result<Ran, Error> {
        let held = {
            let mut inner = self.lock();
            if !inner.listed.iter().any(|s| s.id == id) {
                return Err(Error::new(ErrorCode::NotFound, format!("no shortcut {id}")));
            }
            if stop.raised() {
                return Err(stopped());
            }
            inner.runs.push(Run {
                id: id.to_owned(),
                input: input.map(str::to_owned),
            });
            inner.running += 1;
            inner.held.contains(id)
        };
        let start = Instant::now();
        while held && !stop.raised() && start.elapsed() < HELD_MAX {
            thread::sleep(Duration::from_millis(2));
        }
        let mut inner = self.lock();
        inner.running -= 1;
        if held && stop.raised() {
            return Err(stopped());
        }
        let output = inner.outputs.get(id).cloned();
        Ok(Ran { output })
    }
}
