//! The sessions people start themselves, as runs (#869): once the desk asks for its agents
//! (`start`, at the first agents.* call while `desk.agents.watch` is on), the session folders of
//! Claude Code and Codex are watched by file-system events. The first look reads the tails of the
//! sessions written in the last day and follows the ones still at work, 64 at most, the most
//! recently active; after it, a change reads only what was appended (`session`) and where each
//! session stands (`marks`) goes to the board as its run (`Board`, the core's runs under
//! `desk.agents.observed`). One check a minute, while a followed run is open, finds the runs whose
//! turn ended a minute ago done, and stops the ones whose program went away mid-work; nothing else
//! runs on a timer. The first look stops the board's open runs of sessions no longer at work.
//! Nothing here writes to a program's files, starts a program or signals one.

mod follow;
pub(crate) mod marks;
pub(crate) mod session;

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Condvar, Mutex, Weak};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use desk_bridge::LocalAgentId;

pub(crate) use self::follow::untitled;
pub(crate) use self::session::Standing;
use self::session::{Current, Followed};
use super::UsageProbe;
use super::limits::RunLimit;

/// The most sessions followed at once.
pub(crate) const FOLLOWED_MAX: usize = 64;
/// How often open runs are checked.
const CHECK: Duration = Duration::from_secs(60);

/// What the board knows of a session's runs, and whether a run of the desk's own does its work.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Claim {
    No,
    Open,
    /// It ended at this time (milliseconds).
    EndedAt(i64),
}

/// A session's run as it stands, for the board.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct Shown {
    pub(crate) agent: LocalAgentId,
    pub(crate) session: String,
    pub(crate) n: u32,
    pub(crate) title: Option<String>,
    pub(crate) cwd: Option<String>,
    pub(crate) branch: Option<String>,
    pub(crate) standing: Standing,
    /// The agent's last words.
    pub(crate) said: Option<String>,
    /// When the limit it ran into resets, when it failed on one that is known.
    pub(crate) resets_at: Option<String>,
    /// Milliseconds since 1970.
    pub(crate) started_at: i64,
    pub(crate) active_at: i64,
    pub(crate) ended_at: Option<i64>,
}

/// Where the watch's runs go: the core's board.
pub(crate) trait Board: Send + Sync {
    fn now(&self) -> SystemTime;
    /// The number of the session's newest run on the board, and whether it is open.
    fn last_run(&self, session: &str) -> Option<(u32, bool)>;
    /// Whether a run of agents.ask names the session.
    fn claim(&self, session: &str) -> Claim;
    /// Put the run on the board as it stands; `new` when it starts.
    fn show(&self, run: &Shown, new: bool);
    /// Take the session's run off the board: a run of the desk's own turned out to do its work.
    fn forget(&self, session: &str, n: u32);
    /// Say that a session is not followed, since more are active than the watch follows.
    fn left_out(&self, agent: LocalAgentId, session: &str, path: &Path);
    /// Whether a process of `agent`'s program works in `cwd`; none when the process table cannot
    /// tell (it cannot be read, or does not say where a process of the program works).
    fn alive(&self, agent: LocalAgentId, cwd: Option<&str>) -> Option<bool>;
    /// Stop every open run on the board whose session is not one of `kept`.
    fn stop_others(&self, kept: &[String]);
}

/// How the watch went: the watches it holds, the checks it ran, lines it skipped and sessions it
/// left out.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct WatchCounts {
    pub watches: usize,
    pub followed: usize,
    pub checks: u64,
    pub skipped: u64,
    pub left_out: u64,
}

/// The watch of the sessions people start, for one `LocalAgents`.
pub(crate) struct Observer {
    shared: Arc<Shared>,
}

pub(super) struct Shared {
    pub(super) probe: UsageProbe,
    pub(super) claude_home: PathBuf,
    pub(super) codex_home: PathBuf,
    /// Whether the desk asked for its agents: the watch runs whenever the setting lets it.
    wanted: AtomicBool,
    on: AtomicBool,
    pub(super) state: Mutex<State>,
    tick: Condvar,
}

#[derive(Default)]
pub(super) struct State {
    pub(super) board: Option<Arc<dyn Board>>,
    pub(super) limits: Vec<(LocalAgentId, RunLimit)>,
    watches: Vec<desk_sys::fs::Watch>,
    pub(super) followed: Vec<Followed>,
    pub(super) counts: WatchCounts,
    next_check: Option<SystemTime>,
    /// Bumped on every stop, so a timer of an earlier watch ends.
    generation: u64,
    timer: bool,
}

impl Observer {
    pub(crate) fn new(options: &super::LocalAgentsOptions) -> Self {
        Self {
            shared: Arc::new(Shared {
                probe: UsageProbe::default(),
                claude_home: options.claude_home.clone(),
                codex_home: options.codex_home.clone(),
                wanted: AtomicBool::new(false),
                on: AtomicBool::new(false),
                state: Mutex::default(),
                tick: Condvar::new(),
            }),
        }
    }

    /// Watch with `probe` (tests); only before it starts.
    pub(crate) fn set_probe(&mut self, probe: UsageProbe) {
        if let Some(shared) = Arc::get_mut(&mut self.shared) {
            shared.probe = probe;
        }
    }

    pub(crate) fn is_on(&self) -> bool {
        self.shared.on.load(Ordering::Acquire)
    }

    /// The desk asked for its agents; the watch may run from now on.
    pub(crate) fn want(&self) -> bool {
        !self.shared.wanted.swap(true, Ordering::AcqRel)
    }

    pub(crate) fn wanted(&self) -> bool {
        self.shared.wanted.load(Ordering::Acquire)
    }

    /// Start watching: the session folders, the first look and the minute's check.
    pub(crate) fn start(&self, board: Arc<dyn Board>, limits: Vec<(LocalAgentId, RunLimit)>) {
        let shared = &self.shared;
        let mut state = crate::sync::lock(&shared.state);
        if shared.on.swap(true, Ordering::AcqRel) {
            return;
        }
        state.board = Some(board);
        state.limits = limits;
        state.watches = watch(shared);
        state.counts.watches = state.watches.len();
        follow::first_look(shared, &mut state);
        arm(shared, &mut state);
    }

    /// Stop watching: the watches go, the followed sessions are forgotten, the check ends.
    pub(crate) fn stop(&self) {
        let watches = {
            let mut state = crate::sync::lock(&self.shared.state);
            if !self.shared.on.swap(false, Ordering::AcqRel) {
                return;
            }
            state.followed.clear();
            state.next_check = None;
            state.generation += 1;
            state.timer = false;
            state.counts.watches = 0;
            std::mem::take(&mut state.watches)
        };
        self.shared.tick.notify_all();
        // Not under the lock: a watch's own thread may be waiting for it.
        drop(watches);
    }

    /// Something changed at `path`: read what a followed session appended, or follow a session
    /// that started being written.
    pub(crate) fn changed(&self, path: &Path) {
        changed(&self.shared, path);
    }

    /// The timer's beat: check the open runs when a minute has passed since the last check.
    pub(crate) fn tick(&self) {
        tick(&self.shared);
    }

    /// A run of agents.ask does the work of `session`: its observed run, if any, leaves the board.
    pub(crate) fn claimed(&self, session: &str) {
        let mut state = crate::sync::lock(&self.shared.state);
        let board = state.board.clone();
        for f in state.followed.iter_mut().filter(|f| f.session == session) {
            if let (Some(board), Some(n)) = (&board, f.open_run()) {
                board.forget(session, n);
            }
            f.current = Current::Desk;
        }
    }

    pub(crate) fn counts(&self) -> WatchCounts {
        let state = crate::sync::lock(&self.shared.state);
        WatchCounts {
            followed: state.followed.len(),
            ..state.counts
        }
    }
}

fn changed(shared: &Arc<Shared>, path: &Path) {
    if !shared.on.load(Ordering::Acquire) {
        return;
    }
    let Some(agent) = agent_of(shared, path) else {
        return;
    };
    let mut state = crate::sync::lock(&shared.state);
    if !shared.on.load(Ordering::Acquire) {
        return;
    }
    follow::changed(shared, &mut state, agent, path);
    arm(shared, &mut state);
}

/// The program whose session folder holds `path`.
fn agent_of(shared: &Shared, path: &Path) -> Option<LocalAgentId> {
    let projects = shared.claude_home.join("projects");
    if path.parent().and_then(Path::parent) == Some(projects.as_path()) {
        return Some(LocalAgentId::Claude);
    }
    path.starts_with(shared.codex_home.join("sessions"))
        .then_some(LocalAgentId::Codex)
}

fn tick(shared: &Arc<Shared>) {
    let mut state = crate::sync::lock(&shared.state);
    let Some(board) = state.board.clone() else {
        return;
    };
    let now = board.now();
    let due = state.next_check.is_some_and(|due| now >= due);
    if !shared.on.load(Ordering::Acquire) || !due {
        return;
    }
    state.counts.checks += 1;
    state.next_check = None;
    follow::check(&mut state, millis(now));
    arm(shared, &mut state);
}

/// Keep the minute's check while a followed run is open; a thread waits for it, unless the tests
/// beat the time themselves.
fn arm(shared: &Arc<Shared>, state: &mut State) {
    let open = state.followed.iter().any(|f| f.open_run().is_some());
    if !open || !shared.on.load(Ordering::Acquire) {
        state.next_check = None;
        return;
    }
    let Some(board) = state.board.clone() else {
        return;
    };
    if state.next_check.is_none() {
        state.next_check = Some(board.now() + CHECK);
    }
    if shared.probe.hand_ticks || state.timer {
        return;
    }
    state.timer = true;
    let generation = state.generation;
    let weak = Arc::downgrade(shared);
    let started = std::thread::Builder::new()
        .name("desk-agents-watch".to_owned())
        .spawn(move || timer(&weak, generation));
    if started.is_err() {
        state.timer = false;
    }
}

/// Wait for each check's time on the core's clock, until no run is open or the watch stops.
fn timer(weak: &Weak<Shared>, generation: u64) {
    loop {
        let Some(shared) = weak.upgrade() else { return };
        let mut state = crate::sync::lock(&shared.state);
        if state.generation != generation {
            return;
        }
        let (Some(due), Some(board)) = (state.next_check, state.board.clone()) else {
            state.timer = false;
            return;
        };
        let wait = due.duration_since(board.now()).unwrap_or_default();
        if wait.is_zero() {
            drop(state);
            tick(&shared);
            continue;
        }
        let waited = shared.tick.wait_timeout(state, wait);
        drop(waited);
    }
}

/// Watch the session folders, each by itself so a change names its path.
fn watch(shared: &Arc<Shared>) -> Vec<desk_sys::fs::Watch> {
    let folders = [
        shared.claude_home.join("projects"),
        shared.codex_home.join("sessions"),
    ];
    folders
        .iter()
        .filter(|f| f.is_dir())
        .filter_map(|folder| {
            let weak = Arc::downgrade(shared);
            let on_change = move |path: PathBuf| {
                if let Some(shared) = weak.upgrade() {
                    changed(&shared, &path);
                }
            };
            desk_sys::fs::watch(folder, on_change).ok()
        })
        .collect()
}

/// Milliseconds since 1970.
pub(crate) fn millis(time: SystemTime) -> i64 {
    let since = time.duration_since(UNIX_EPOCH).unwrap_or_default();
    i64::try_from(since.as_millis()).unwrap_or(i64::MAX)
}
