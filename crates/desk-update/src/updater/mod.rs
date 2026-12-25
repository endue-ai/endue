//! The updater: reads the channel index, chooses the next build, downloads and stages it, and
//! applies it when asked, over the app's `Transport` and `Installer`. One step runs at a time, and
//! every change reaches the listeners as a whole `Status`.
//!
//! A failed check or download while a build is staged leaves the state `staged`: the ready build is
//! what the person needs to see, and the schedule tries again. A failed install is the answer to the
//! person's own request, so it shows as `failed` with the build still staged.

mod carry;
mod github;
mod steps;

use std::sync::{Arc, Condvar, Mutex, MutexGuard};
use std::thread;

use semver::Version;

use crate::error::UpdateError;
use crate::official::Kept;
use crate::ports::{Config, Held, Installer, Prefs, Transport};
use crate::schedule::{Schedule, jitter};
use crate::stage::Stage;
use crate::status::{Chosen, State, Status};

type Listener = Box<dyn Fn(&Status) + Send + Sync>;

#[derive(Clone)]
pub struct Updater {
    inner: Arc<Inner>,
}

/// What a desk reads its own release's official list with (ADR 0861): the updater key, the running
/// version, the origin the desk updates from and the transport that reaches it; and the updates
/// folder, where a downloaded build carried the official apps the desk held (ADR 0864). Nothing
/// else of the updater's state.
#[derive(Clone)]
pub struct OfficialSource {
    pub pubkey: String,
    pub version: String,
    pub origin: String,
    pub transport: Arc<dyn Transport>,
    pub updates: std::path::PathBuf,
}

struct Inner {
    config: Config,
    current: Version,
    transport: Arc<dyn Transport>,
    installer: Arc<dyn Installer>,
    stage: Stage,
    salt: Vec<u8>,
    status: Mutex<Status>,
    listeners: Mutex<Vec<Listener>>,
    work: Work,
    prepared: Mutex<Option<String>>,
    /// What the desk holds as its own; none until the app says (ADR 0864).
    held: Mutex<Option<Arc<dyn Held>>>,
    /// The chosen build's `release.json` as read and verified, for the apps it carries.
    list: Mutex<Option<Kept>>,
}

impl Updater {
    /// An updater for the running build. A build staged by an earlier run comes back as `staged`,
    /// or `failed` with the installer's word when its last install did not go in; one that is not
    /// newer than the running build (the update went in) is removed.
    pub fn new(
        config: Config,
        transport: Arc<dyn Transport>,
        installer: Arc<dyn Installer>,
        prefs: Prefs,
    ) -> Result<Self, UpdateError> {
        let current = Version::parse(&config.version).map_err(|e| {
            UpdateError::Version(format!("{} is not a version: {e}", config.version))
        })?;
        let stage = Stage::open(&config.dir)
            .map(|s| s.running(&current))
            .map_err(|e| {
                UpdateError::Disk(format!(
                    "no updates folder at {}: {e}",
                    config.dir.display()
                ))
            })?;
        let salt = stage.salt();
        let mut status = Status::new(&config.version, config.commit.clone(), prefs.channel);
        match stage.staged() {
            Some(chosen) if newer(&chosen, &current) => {
                status = match installer.last_attempt(&chosen) {
                    Some(why) => status
                        .at(State::Failed, Some(chosen), true)
                        .because(UpdateError::Refused(why)),
                    None => status.at(State::Staged, Some(chosen), true),
                };
            }
            Some(_) => stage.discard(),
            None => {}
        }
        Ok(Self {
            inner: Arc::new(Inner {
                config,
                current,
                transport,
                installer,
                stage,
                salt,
                status: Mutex::new(status),
                listeners: Mutex::default(),
                work: Work::default(),
                prepared: Mutex::default(),
                held: Mutex::default(),
                list: Mutex::default(),
            }),
        })
    }

    /// The key, version, origin and transport the official list of this desk's release is read with,
    /// and the updates folder.
    pub fn official_source(&self) -> OfficialSource {
        let config = &self.inner.config;
        OfficialSource {
            pubkey: config.pubkey.clone(),
            version: config.version.clone(),
            origin: config.base.clone(),
            transport: Arc::clone(&self.inner.transport),
            updates: config.dir.clone(),
        }
    }

    /// Ask `held` what the desk holds each time a build downloads, from now on: the apps it holds
    /// are carried with the build (ADR 0864). An updater nobody told holds nothing.
    pub fn hold(&self, held: Arc<dyn Held>) {
        *lock(&self.inner.held) = Some(held);
    }

    /// Hear every status change. Listeners run on the updater's threads; they must not call `listen`.
    pub fn listen(&self, listener: impl Fn(&Status) + Send + Sync + 'static) {
        lock(&self.inner.listeners).push(Box::new(listener));
    }

    pub fn status(&self) -> Status {
        lock(&self.inner.status).clone()
    }

    /// Follow `prefs.channel` from now on; the status names it at once.
    pub fn follow(&self, prefs: Prefs) {
        if self.status().channel != prefs.channel {
            self.update(|s| s.channel = prefs.channel);
        }
    }

    /// Read the channel index in the background, unless a step is running. Answers at once.
    pub fn check(&self, prefs: Prefs) -> Status {
        if self.inner.work.try_begin() {
            self.checking(prefs);
            let me = self.clone();
            thread::spawn(move || {
                me.check_step(prefs);
                me.inner.work.end();
            });
        }
        self.status()
    }

    /// `check` on this thread.
    pub fn check_now(&self, prefs: Prefs) -> Status {
        if self.inner.work.try_begin() {
            self.checking(prefs);
            self.check_step(prefs);
            self.inner.work.end();
        }
        self.status()
    }

    /// Download the chosen build when it waits (`available`, or a download that failed). Answers at
    /// once; refused when there is nothing to download.
    pub fn download(&self) -> Result<Status, UpdateError> {
        let chosen = self.waiting()?;
        if self.inner.work.try_begin() {
            let me = self.clone();
            thread::spawn(move || {
                me.download_step(chosen);
                me.inner.work.end();
            });
        }
        Ok(self.status())
    }

    /// `download` on this thread.
    pub fn download_now(&self) -> Result<Status, UpdateError> {
        let chosen = self.waiting()?;
        if self.inner.work.try_begin() {
            self.download_step(chosen);
            self.inner.work.end();
        }
        Ok(self.status())
    }

    /// Install the staged build and restart into it, after the running step ends. Answers at once
    /// with `applying`; refused when nothing is staged.
    pub fn apply(&self) -> Result<Status, UpdateError> {
        let status = self.status();
        if status.state == State::Applying {
            return Ok(status);
        }
        let staged = self.applicable()?;
        self.start_apply(staged);
        Ok(self.status())
    }

    /// On startup, only a ready build of the exact version the person chose may run.
    pub fn apply_on_start(&self, version: &str) {
        if self.status().state == State::Staged
            && let Ok(staged) = self.applicable()
            && staged.version == version
        {
            self.start_apply(staged);
        }
    }

    fn start_apply(&self, staged: Chosen) {
        self.update(|s| *s = s.at(State::Applying, Some(staged.clone()), true));
        let me = self.clone();
        thread::spawn(move || {
            me.inner.work.begin();
            me.apply_step(staged);
            me.inner.work.end();
        });
    }

    /// `apply` on this thread.
    pub fn apply_now(&self) -> Result<Status, UpdateError> {
        let staged = self.applicable()?;
        self.update(|s| *s = s.at(State::Applying, Some(staged.clone()), true));
        self.inner.work.begin();
        self.apply_step(staged);
        self.inner.work.end();
        Ok(self.status())
    }

    /// Check by the schedule from now on, reading the preferences before each check.
    pub fn start(&self, prefs: impl Fn() -> Prefs + Send + 'static) {
        let me = self.clone();
        let _ = thread::Builder::new()
            .name("desk-update".to_owned())
            .spawn(move || {
                let mut schedule = Schedule::default();
                thread::sleep(schedule.first());
                loop {
                    let prefs = prefs();
                    me.follow(prefs);
                    let succeeded = !prefs.check || me.check_now(prefs).state != State::Failed;
                    thread::sleep(schedule.next(succeeded, jitter()));
                }
            });
    }

    fn waiting(&self) -> Result<Chosen, UpdateError> {
        let status = self.status();
        match (status.state, status.release) {
            (State::Available | State::Failed, Some(chosen)) if !status.staged => Ok(chosen),
            (State::Downloading, Some(chosen)) => Ok(chosen),
            _ => Err(UpdateError::Nothing(
                "no update is available to download".to_owned(),
            )),
        }
    }

    fn applicable(&self) -> Result<Chosen, UpdateError> {
        self.inner
            .stage
            .staged()
            .filter(|c| newer(c, &self.inner.current))
            .ok_or_else(|| UpdateError::Nothing("no update is staged".to_owned()))
    }

    fn update(&self, change: impl FnOnce(&mut Status)) {
        let status = {
            let mut status = lock(&self.inner.status);
            change(&mut status);
            status.clone()
        };
        for listener in lock(&self.inner.listeners).iter() {
            listener(&status);
        }
    }
}

fn newer(chosen: &Chosen, current: &Version) -> bool {
    Version::parse(&chosen.version).is_ok_and(|v| v > *current)
}

/// One step at a time: a check is skipped while another step runs; an apply waits its turn.
#[derive(Default)]
struct Work {
    busy: Mutex<bool>,
    idle: Condvar,
}

impl Work {
    fn try_begin(&self) -> bool {
        let mut busy = lock(&self.busy);
        !std::mem::replace(&mut *busy, true)
    }

    fn begin(&self) {
        let mut busy = lock(&self.busy);
        while *busy {
            busy = self.idle.wait(busy).unwrap_or_else(|p| p.into_inner());
        }
        *busy = true;
    }

    fn end(&self) {
        *lock(&self.busy) = false;
        self.idle.notify_all();
    }
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}
