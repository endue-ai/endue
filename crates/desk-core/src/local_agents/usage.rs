//! The tokens the local agent sessions used (#863), counted from the programs' own session files:
//! each file read once whole, then only past the bytes already counted, off the request thread.
//! The first agents.usage, agents.accounts or agents.limits call of a run starts the count; after
//! it, the session folders and the reporter's folder are watched and a change counts again.
//! Nothing is counted on a timer, and a session that did not change is not read again. The counts
//! and Codex's limit windows (#864) live in memory and in a derived cache file under the desk's
//! folder (`usage.json`), which may be deleted at any time; the reporter's are read from its files.
//!
//! This module and `accounts` open only the files `files` and `accounts` list (session files, the
//! programs' account records, the desk's own files), make no connection and start no program.

mod cache;
mod parse;
mod read;
mod records;
mod rows;

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

use desk_bridge::LocalAgentId;

pub(crate) use rows::{Ask, span};

pub(crate) use self::read::{Found, files};
use self::records::{FileCount, State, slot};
use super::LocalAgentsOptions;
use super::limits::Book;
use super::limits::read::{self as limits_read, Stamp};

/// How often the first count says how far it has come, at most.
const PROGRESS: Duration = Duration::from_millis(250);

/// What tests watch of the count and of the watch of sessions: every path opened and the bytes of
/// session files read, a wait before each chunk read, and the watch's time. `LocalAgents::new`
/// leaves it off.
#[derive(Clone, Default)]
pub struct UsageProbe {
    pub reads: Option<Arc<Mutex<UsageReads>>>,
    pub chunk_wait: Option<Duration>,
    /// The watch of the sessions people start (#869) checks its runs only when the tests beat the
    /// time (`Core::agents_watch_tick`): no timer thread.
    pub hand_ticks: bool,
}

/// The paths the usage and accounts readers opened, in order, and the session bytes they read.
#[derive(Debug, Default)]
pub struct UsageReads {
    pub opened: Vec<PathBuf>,
    pub bytes: u64,
}

impl UsageProbe {
    pub(crate) fn opened(&self, path: &Path) {
        if let Some(reads) = &self.reads {
            crate::sync::lock(reads).opened.push(path.to_path_buf());
        }
    }

    pub(crate) fn read(&self, bytes: u64) {
        if let Some(reads) = &self.reads {
            crate::sync::lock(reads).bytes += bytes;
        }
    }

    pub(crate) fn wait(&self) {
        if let Some(wait) = self.chunk_wait {
            std::thread::sleep(wait);
        }
    }
}

/// What moved: counted usage, or limit windows.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Kind {
    Usage,
    Limits,
}

/// Who hears that counts or windows moved: what, and the agents whose accounts moved.
pub(crate) type Notify = Arc<dyn Fn(Kind, Vec<LocalAgentId>) + Send + Sync>;

/// The programs whose counts moved, by `slot`.
#[derive(Default, Clone, Copy)]
struct Moved([bool; 2]);

impl Moved {
    fn insert(&mut self, agent: LocalAgentId) {
        self.0[slot(agent)] = true;
    }

    fn is_empty(self) -> bool {
        !self.0.iter().any(|m| *m)
    }

    fn agents(self) -> Vec<LocalAgentId> {
        [LocalAgentId::Claude, LocalAgentId::Codex]
            .into_iter()
            .filter(|a| self.0[slot(*a)])
            .collect()
    }
}

/// The count of every session file, and the pass that keeps it.
#[derive(Clone)]
pub(crate) struct Usage {
    shared: Arc<Shared>,
}

struct Shared {
    probe: UsageProbe,
    claude_home: PathBuf,
    codex_home: PathBuf,
    data: Option<PathBuf>,
    state: Mutex<State>,
    control: Mutex<Control>,
    notify: OnceLock<Notify>,
    watch: Mutex<Option<desk_sys::fs::Watch>>,
    /// The reporter's files, by program, and the stamp of each as last read.
    reports: Mutex<Vec<(LocalAgentId, PathBuf, Option<Stamp>)>>,
}

#[derive(Default)]
struct Control {
    running: bool,
    again: bool,
}

impl Usage {
    pub(crate) fn new(options: &LocalAgentsOptions) -> Self {
        Self {
            shared: Arc::new(Shared {
                probe: UsageProbe::default(),
                claude_home: options.claude_home.clone(),
                codex_home: options.codex_home.clone(),
                data: options.data.clone(),
                state: Mutex::default(),
                control: Mutex::default(),
                notify: OnceLock::new(),
                watch: Mutex::default(),
                reports: Mutex::default(),
            }),
        }
    }

    /// Watch the count with `probe`; only before it starts.
    pub(crate) fn set_probe(&mut self, probe: UsageProbe) {
        if let Some(shared) = Arc::get_mut(&mut self.shared) {
            shared.probe = probe;
        }
    }

    pub(crate) fn probe(&self) -> &UsageProbe {
        &self.shared.probe
    }

    /// Tell `notify` when counts move. Set once.
    pub(crate) fn on_change(&self, notify: Notify) {
        let _ = self.shared.notify.set(notify);
    }

    /// Count what changed since the last pass, starting the count on the first call.
    pub(crate) fn refresh(&self) {
        refresh(&self.shared);
    }

    /// The rows of `span`, whether the count is complete for it, and how far the first one came.
    pub(crate) fn answer(
        &self,
        ask: &rows::Ask,
    ) -> (Vec<desk_bridge::UsageRow>, bool, Option<i64>) {
        let state = crate::sync::lock(&self.shared.state);
        let rows = rows::rows(&state, ask);
        let complete = state.done || state.through.is_some_and(|t| t <= ask.span.from);
        let through = (!state.done).then_some(state.through).flatten();
        (rows, complete, through)
    }

    /// The plan the program last recorded for its account, if it records one.
    pub(crate) fn plan(&self, agent: LocalAgentId) -> Option<String> {
        crate::sync::lock(&self.shared.state).plan(agent)
    }

    /// Read the reporter's file of each program from now on (its path follows the account).
    pub(crate) fn set_reports(&self, reports: Vec<(LocalAgentId, PathBuf)>) {
        let mut known = crate::sync::lock(&self.shared.reports);
        for (agent, path) in reports {
            match known.iter_mut().find(|(a, _, _)| *a == agent) {
                Some(entry) if entry.1 == path => {}
                Some(entry) => *entry = (agent, path, None),
                None => known.push((agent, path, None)),
            }
        }
    }

    /// Read the reporter's files that changed now, telling who listens when a window moved.
    pub(crate) fn read_reports(&self) {
        let mut moved = Moved::default();
        reports(&self.shared, &mut moved);
        tell(&self.shared, Kind::Limits, moved);
    }

    /// `agent`'s limit windows, and when its newest counted turn was.
    pub(crate) fn book(&self, agent: LocalAgentId) -> (Book, Option<i64>) {
        let state = crate::sync::lock(&self.shared.state);
        (state.limits[slot(agent)].clone(), state.last_turn(agent))
    }
}

/// Read each reporter file whose stamp changed into its program's book.
fn reports(shared: &Shared, moved: &mut Moved) {
    let mut known = crate::sync::lock(&shared.reports);
    for (agent, path, stamp) in known.iter_mut() {
        let Some((now, readings)) = limits_read::report(path, *stamp, &shared.probe) else {
            continue;
        };
        *stamp = Some(now);
        let mut state = crate::sync::lock(&shared.state);
        let book = &mut state.limits[slot(*agent)];
        let mut changed = false;
        for reading in readings {
            changed |= book.take(reading);
        }
        if changed {
            moved.insert(*agent);
        }
    }
}

fn refresh(shared: &Arc<Shared>) {
    {
        let mut state = crate::sync::lock(&shared.state);
        if !state.loaded {
            state.loaded = true;
            if let Some(path) = cache_path(shared) {
                shared.probe.opened(&path);
                cache::load(&path, &mut state);
            }
        }
    }
    let mut control = crate::sync::lock(&shared.control);
    if control.running {
        control.again = true;
        return;
    }
    control.running = true;
    drop(control);
    let worker = shared.clone();
    let started = std::thread::Builder::new()
        .name("desk-agents-usage".to_owned())
        .spawn(move || passes(&worker));
    if started.is_err() {
        crate::sync::lock(&shared.control).running = false;
    }
}

fn cache_path(shared: &Shared) -> Option<PathBuf> {
    shared.data.as_ref().map(|d| d.join("usage.json"))
}

/// Passes until no change came in during the last one.
fn passes(shared: &Arc<Shared>) {
    loop {
        pass(shared);
        let mut control = crate::sync::lock(&shared.control);
        if !control.again {
            control.running = false;
            return;
        }
        control.again = false;
    }
}

/// One pass over every session file, the most recently changed first.
fn pass(shared: &Arc<Shared>) {
    let files = read::files(&shared.claude_home, &shared.codex_home);
    let first = !crate::sync::lock(&shared.state).done;
    let mut moved = Moved::default();
    let mut limits = Moved::default();
    reports(shared, &mut limits);
    let mut changed = false;
    let mut told = Instant::now();
    for (n, found) in files.iter().enumerate() {
        changed |= count(shared, found, &mut moved, &mut limits);
        if first {
            let next = files.get(n + 1).map(|f| f.modified_secs() + 1);
            crate::sync::lock(&shared.state).through = next;
            if !moved.is_empty() && told.elapsed() >= PROGRESS {
                tell(shared, Kind::Usage, std::mem::take(&mut moved));
                told = Instant::now();
            }
        }
    }
    if first {
        let mut state = crate::sync::lock(&shared.state);
        state.done = true;
        state.through = None;
        for file in state.files.values() {
            moved.insert(file.agent);
        }
        changed = true;
    }
    if changed && let Some(path) = cache_path(shared) {
        shared.probe.opened(&path);
        let state = crate::sync::lock(&shared.state);
        // The cache is derived: a failed write loses nothing the next pass cannot count again.
        let _ = cache::save(&path, &state);
    }
    if first {
        watch(shared);
    }
    tell(shared, Kind::Usage, moved);
    tell(shared, Kind::Limits, limits);
}

/// Count what is new in one file; whether its entry changed. Agents whose counts moved go to
/// `moved`, those whose limit windows moved to `limits`.
fn count(shared: &Shared, found: &Found, moved: &mut Moved, limits: &mut Moved) -> bool {
    let (from, parser, fresh) = {
        let state = crate::sync::lock(&shared.state);
        match state.files.get(&found.path) {
            Some(known) if known.same(found) => return false,
            Some(known) if known.continues(found) => (known.offset, known.parser.clone(), false),
            Some(_) => (0, Default::default(), true),
            None => (0, Default::default(), false),
        }
    };
    let read = read::read(found, from, parser, &shared.probe);
    let mut state = crate::sync::lock(&shared.state);
    if fresh && state.forget(&found.path) {
        moved.insert(found.agent);
    }
    let Ok(read) = read else {
        // Unreadable now (moved away mid-pass): counted again when it changes.
        return fresh;
    };
    let entry = state
        .files
        .entry(found.path.clone())
        .or_insert_with(|| FileCount::new(found));
    entry.stamp(found);
    let (added, windows) = state.add(&found.path, read);
    if added {
        moved.insert(found.agent);
    }
    if windows {
        limits.insert(found.agent);
    }
    true
}

fn tell(shared: &Shared, kind: Kind, moved: Moved) {
    if let Some(notify) = shared.notify.get()
        && !moved.is_empty()
    {
        notify(kind, moved.agents());
    }
}

/// Watch the session folders, counting again when something changes under them.
fn watch(shared: &Arc<Shared>) {
    let reports: Vec<PathBuf> = crate::sync::lock(&shared.reports)
        .iter()
        .filter_map(|(_, path, _)| path.parent().map(Path::to_path_buf))
        .collect();
    for folder in &reports {
        // The desk's own folder: made here, so a report written later is heard.
        let _ = std::fs::create_dir_all(folder);
    }
    let folders: Vec<PathBuf> = [
        shared.claude_home.join("projects"),
        shared.codex_home.join("sessions"),
        shared.codex_home.join("archived_sessions"),
    ]
    .into_iter()
    .chain(reports)
    .filter(|p| p.is_dir())
    .collect();
    if folders.is_empty() {
        return;
    }
    let weak = Arc::downgrade(shared);
    let watching = desk_sys::fs::watch_all(&folders, move |_| {
        if let Some(shared) = weak.upgrade() {
            refresh(&shared);
        }
    });
    if let Ok(watch) = watching {
        *crate::sync::lock(&shared.watch) = Some(watch);
    }
}
