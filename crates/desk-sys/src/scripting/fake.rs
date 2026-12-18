//! The apps' scripts in memory, for tests here and in the crates above. macOS's answer is set per
//! app ([`FakeScripting::with_consent`], granted unless set), and asking turns `NotAsked` into the
//! answer set with [`FakeScripting::answering_ask`], as the person would. A run is recorded with its
//! params and answers what was set for its script, or `{}`; a run of a script it [`holds`] waits
//! until its stop is raised, as a slow one would. Like osascript, a run reaches the app only once
//! macOS lets it: a script of an app not granted fails `permission_denied`. Opening an app that is
//! not running makes macOS's answer for it the one set with [`FakeScripting::answering_launch`]
//! (not asked unless set), as a person who never allowed it would have.
//!
//! [`holds`]: FakeScripting::holds

use std::collections::{BTreeMap, BTreeSet};
use std::sync::{Mutex, MutexGuard};
use std::thread;
use std::time::{Duration, Instant};

use serde_json::{Value, json};

use super::{App, Consent, Script, Scripting, Stop};
use crate::{Error, ErrorCode};

/// The longest a held run waits for its stop before it ends by itself.
const HELD_MAX: Duration = Duration::from_secs(20);

/// A run the fake was asked for, in order.
#[derive(Debug, Clone, PartialEq)]
pub struct Run {
    pub script: &'static str,
    pub params: Value,
}

#[derive(Debug, Default)]
struct Inner {
    consent: BTreeMap<App, Consent>,
    on_ask: BTreeMap<App, Consent>,
    on_launch: BTreeMap<App, Consent>,
    asked: usize,
    launched: Vec<App>,
    answers: BTreeMap<&'static str, Result<Value, Error>>,
    held: BTreeSet<&'static str>,
    running: usize,
    runs: Vec<Run>,
}

/// Scripts that answer what they were given.
#[derive(Debug, Default)]
pub struct FakeScripting {
    inner: Mutex<Inner>,
}

impl FakeScripting {
    pub fn new() -> Self {
        Self::default()
    }

    /// macOS's answer for `app` from now on.
    pub fn with_consent(self, app: App, consent: Consent) -> Self {
        self.set_consent(app, consent);
        self
    }

    /// Change macOS's answer for `app`, as the person does in System Settings.
    pub fn set_consent(&self, app: App, consent: Consent) {
        self.lock().consent.insert(app, consent);
    }

    /// What the person answers macOS's prompt for `app` with (granted unless set).
    pub fn answering_ask(self, app: App, consent: Consent) -> Self {
        self.lock().on_ask.insert(app, consent);
        self
    }

    /// macOS's answer for `app` once it is opened while it was not running (not asked unless set);
    /// `NotRunning` leaves it closed, as an app that does not open.
    pub fn answering_launch(self, app: App, consent: Consent) -> Self {
        self.lock().on_launch.insert(app, consent);
        self
    }

    /// The apps opened so far, in order.
    pub fn launched(&self) -> Vec<App> {
        self.lock().launched.clone()
    }

    /// `script` answers `answer` from now on.
    pub fn answering(self, script: &Script, answer: Value) -> Self {
        self.lock().answers.insert(script.id, Ok(answer));
        self
    }

    /// `script` answers `answer` from now on, as the app's contents change.
    pub fn set_answer(&self, script: &Script, answer: Value) {
        self.lock().answers.insert(script.id, Ok(answer));
    }

    /// `script` fails with `error` from now on.
    pub fn failing(self, script: &Script, error: Error) -> Self {
        self.lock().answers.insert(script.id, Err(error));
        self
    }

    /// A run of `script` waits until its stop is raised.
    pub fn holds(self, script: &Script) -> Self {
        self.lock().held.insert(script.id);
        self
    }

    /// Every run so far, in order.
    pub fn runs(&self) -> Vec<Run> {
        self.lock().runs.clone()
    }

    /// How many times macOS's prompt was shown.
    pub fn asked(&self) -> usize {
        self.lock().asked
    }

    /// How many runs are going on now.
    pub fn running(&self) -> usize {
        self.lock().running
    }

    fn lock(&self) -> MutexGuard<'_, Inner> {
        self.inner.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn consent_of(&self, app: App) -> Consent {
        let inner = self.lock();
        inner.consent.get(&app).copied().unwrap_or(Consent::Granted)
    }
}

impl Scripting for FakeScripting {
    fn consent(&self, app: App, ask: bool) -> Result<Consent, Error> {
        let consent = self.consent_of(app);
        if !ask || consent != Consent::NotAsked {
            return Ok(consent);
        }
        let mut inner = self.lock();
        inner.asked += 1;
        let answer = inner.on_ask.get(&app).copied().unwrap_or(Consent::Granted);
        inner.consent.insert(app, answer);
        Ok(answer)
    }

    fn launch(&self, app: App) -> Result<(), Error> {
        let mut inner = self.lock();
        inner.launched.push(app);
        let now = inner.consent.get(&app).copied().unwrap_or(Consent::Granted);
        if now == Consent::NotRunning {
            let opened = inner
                .on_launch
                .get(&app)
                .copied()
                .unwrap_or(Consent::NotAsked);
            inner.consent.insert(app, opened);
        }
        Ok(())
    }

    fn run(&self, script: &Script, params: &Value, stop: &Stop) -> Result<Value, Error> {
        if stop.raised() {
            return Err(stopped(script));
        }
        match self.consent_of(script.app) {
            Consent::Granted => {}
            Consent::NotRunning => {
                let why = format!("{} is not open", script.app.name());
                return Err(Error::new(ErrorCode::NotFound, why));
            }
            _ => {
                let why = format!(
                    "Not authorized to send Apple events to {}.",
                    script.app.name()
                );
                return Err(Error::new(ErrorCode::PermissionDenied, why));
            }
        }
        let held = {
            let mut inner = self.lock();
            inner.runs.push(Run {
                script: script.id,
                params: params.clone(),
            });
            inner.running += 1;
            inner.held.contains(script.id)
        };
        let start = Instant::now();
        while held && !stop.raised() && start.elapsed() < HELD_MAX {
            thread::sleep(Duration::from_millis(10));
        }
        let mut inner = self.lock();
        inner.running -= 1;
        if stop.raised() {
            return Err(stopped(script));
        }
        inner
            .answers
            .get(script.id)
            .cloned()
            .unwrap_or(Ok(json!({})))
    }
}

fn stopped(script: &Script) -> Error {
    let why = format!("{} was stopped before it finished", script.id);
    Error::new(ErrorCode::Cancelled, why)
}
