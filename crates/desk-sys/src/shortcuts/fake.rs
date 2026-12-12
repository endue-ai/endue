//! Shortcuts in memory, for tests here and in the crates above. It lists what it was given, records
//! every run with its input as a [`Run`], and answers the output given for that shortcut; a run of
//! an identifier it does not list is `not_found`, as the program's is.

use std::collections::BTreeMap;
use std::sync::{Mutex, MutexGuard};

use super::{Ran, Shortcut, Shortcuts};
use crate::{Error, ErrorCode};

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

    fn run(&self, id: &str, input: Option<&str>) -> Result<Ran, Error> {
        let mut inner = self.lock();
        if !inner.listed.iter().any(|s| s.id == id) {
            return Err(Error::new(ErrorCode::NotFound, format!("no shortcut {id}")));
        }
        inner.runs.push(Run {
            id: id.to_owned(),
            input: input.map(str::to_owned),
        });
        let output = inner.outputs.get(id).cloned();
        Ok(Ran { output })
    }
}
