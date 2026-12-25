//! Runs of agents.ask: the program runs once without a shell, in its non-interactive mode, with the
//! arguments apps/local-agents/ui/catalog.js gives it (read-only access is Claude Code's plan
//! mode and Codex's read-only sandbox; no flag that widens a program's permissions is passed). What
//! it writes goes to a file of the run's own (`run_files`), read line by line (`follow`) into
//! agents.run steps for the callers named at the start, in order: each step is published while the
//! runs are locked, and told to its watch (`watch`). The last 50 runs are kept. A run names its
//! program's OS process id while it is running; one that ends or is stopped drops it.
//!
//! A run outlives the desk (ADR 0580): the desk ending does not end its program, and a desk that
//! starts again over the same data folder joins each run whose program is still the one it started
//! (`program`), under the same id, read again from its files, and never starts it again. A joined
//! run has no callers and no watch: it is read from agents.runs. Only agents.stop ends a program.
//!
//! A run may be confined (ADR 0590): its program then starts under the system sandbox, and the run
//! holds its confinement until it ends (`run_confine`), across a desk that ends too.

use std::collections::VecDeque;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use desk_bridge::{
    LocalAgentAccess, LocalAgentId, LocalAgentRun, LocalAgentRunKind, LocalAgentRunState,
};
use desk_confine::Confine;

use super::follow::{self, Tail};
use super::program::{self, Launch, Program, Signal};
use super::run_confine::Held;
use super::run_files::{Folder, Record, number};
use super::run_steps::{self, publish, step};
use super::watch::{RunWatch, Seen};
use super::{clip, limits::RunLimit};
use crate::events::EventBus;
use crate::sync::lock;
use crate::time::rfc3339_now;

/// How many runs are kept.
const KEEP: usize = 50;
/// How long a stopped program has to end before it is killed.
const GRACE: Duration = Duration::from_secs(3);

/// What a confined run that failed does: offer to run its program unconfined.
pub(crate) type Failed = Box<dyn FnOnce() + Send>;

/// What one ask runs.
pub(crate) struct AskPlan {
    pub(crate) agent: LocalAgentId,
    pub(crate) program: PathBuf,
    pub(crate) args: Vec<String>,
    pub(crate) cwd: PathBuf,
    pub(crate) path: Option<String>,
    pub(crate) prompt: String,
    pub(crate) session_id: Option<String>,
    pub(crate) fork: bool,
    pub(crate) images: super::Images,
    pub(crate) access: LocalAgentAccess,
    pub(crate) caller: String,
    /// Who hears the run's steps.
    pub(crate) to: Vec<String>,
    /// Whether a failure is the program's limit, and which window.
    pub(crate) limit: RunLimit,
    /// Who keeps the run as an item, when anyone does.
    pub(crate) watch: Option<RunWatch>,
    /// Confined to this, with the variables its program gets besides (ADR 0590).
    pub(crate) confine: Option<(Confine, Vec<(String, String)>)>,
    /// What it does when it ran confined and failed.
    pub(crate) failed: Option<Failed>,
    /// It starts with none of the desk's variables but PATH and its confinement's (ADR 0952).
    pub(crate) clean: bool,
}

pub(crate) struct Entry {
    pub(super) run: LocalAgentRun,
    /// The last running snapshot while a stop receipt is pending process exit.
    pub(super) stopping: Option<Box<LocalAgentRun>>,
    /// The program, until it ended.
    pub(super) program: Option<Program>,
    /// Where its steps are published: the core's, or none for a joined run.
    pub(super) events: EventBus,
    pub(super) to: Vec<String>,
    pub(super) pending: Vec<u8>,
    pub(super) stderr: String,
    pub(super) images: super::Images,
    pub(super) answer: Option<String>,
    pub(super) fatal: Option<String>,
    pub(super) limit: RunLimit,
    pub(super) watch: Option<RunWatch>,
    /// Its confinement, until it ended.
    pub(super) confinement: Option<Held>,
    pub(super) failed: Option<Failed>,
}

impl Entry {
    // A poll can follow a stop before the follower's next pass. Use the same process identity
    // check as rejoin. Without a start time only the follower can confirm exit.
    fn listed(&self) -> &LocalAgentRun {
        if let Some(running) = &self.stopping
            && self.program.is_some_and(|p| p.start.is_none() || p.alive())
        {
            return running;
        }
        &self.run
    }

    pub(super) fn seen(&self, seen: Seen<'_>) {
        if let Some(watch) = &self.watch {
            watch(&self.run, seen);
        }
    }
}

pub(crate) struct Runs {
    next: u64,
    entries: VecDeque<Entry>,
    pub(super) folder: Folder,
}

impl Runs {
    pub(crate) fn new(folder: Folder) -> Self {
        Self {
            next: 0,
            entries: VecDeque::new(),
            folder,
        }
    }

    /// Every run kept, the newest first.
    pub(crate) fn all(&self) -> impl Iterator<Item = &LocalAgentRun> {
        self.entries.iter().rev().map(Entry::listed)
    }

    pub(super) fn entry(&mut self, id: &str) -> Option<&mut Entry> {
        self.entries.iter_mut().find(|e| e.run.run_id == id)
    }

    /// Room for one more: the oldest run that ended goes once more than `KEEP` are kept.
    fn make_room(&mut self) {
        while self.entries.len() >= KEEP {
            let ended = self.entries.iter().position(|e| e.program.is_none());
            match ended {
                Some(at) => {
                    self.entries.remove(at);
                }
                None => return,
            }
        }
    }
}

impl Drop for Runs {
    /// A desk that keeps no files for its runs cannot join them again: they end with it. One that
    /// keeps them leaves the temporary folders of its confined runs, for the next to join.
    fn drop(&mut self) {
        if self.folder.keeps() {
            for held in self
                .entries
                .iter_mut()
                .filter_map(|e| e.confinement.as_mut())
            {
                held.persist();
            }
            return;
        }
        for program in self.entries.iter().filter_map(|e| e.program) {
            program.signal(Signal::Kill);
        }
    }
}

/// Start `plan`: the run as it starts, or why its program could not start.
pub(crate) fn start(
    runs: &Arc<Mutex<Runs>>,
    events: EventBus,
    mut plan: AskPlan,
) -> Result<LocalAgentRun, desk_sys::Error> {
    let confined = match plan.confine.take() {
        Some((confine, env)) => {
            let confinement = confine
                .start(&plan.program)
                .map_err(|e| desk_sys::Error::io(&e, "confine the program"))?;
            Some((confinement, env))
        }
        None => None,
    };
    let mut table = lock(runs);
    if !plan.fork
        && plan.agent == LocalAgentId::Codex
        && let Some(id) = &plan.session_id
        && table.entries.iter().any(|e| {
            e.run.agent == plan.agent
                && e.run.session_id.as_ref() == Some(id)
                && e.listed().state == LocalAgentRunState::Running
        })
    {
        return Err(desk_sys::Error::new(
            desk_bridge::ErrorCode::AlreadyExists,
            "Codex is already working in this session",
        ));
    }
    table.make_room();
    table.next += 1;
    let run_id = format!("run-{}", table.next);
    let mut run = LocalAgentRun {
        run_id: run_id.clone(),
        agent: plan.agent,
        caller: plan.caller.clone(),
        prompt: clip(&plan.prompt, 500).0,
        cwd: plan.cwd.display().to_string(),
        session_id: if plan.fork {
            None
        } else {
            plan.session_id.clone()
        },
        access: plan.access,
        state: LocalAgentRunState::Running,
        started_at: rfc3339_now(),
        ended_at: None,
        text: String::new(),
        tools: 0,
        error: None,
        pid: None,
        session_busy: None,
        limit: None,
    };
    let (out, err) = table
        .folder
        .create(&run_id)
        .map_err(|e| desk_sys::Error::io(&e, "the run's output file"))?;
    let (path, args, env) = match &confined {
        Some((confinement, env)) => {
            let (sandbox, args) = confinement.command(&plan.program, &plan.args);
            let mut all = confinement.env();
            all.extend(env.iter().cloned());
            (sandbox, args, all)
        }
        None => (plan.program.clone(), plan.args.clone(), Vec::new()),
    };
    let launch = Launch {
        program: &path,
        args: &args,
        cwd: &plan.cwd,
        path: plan.path.as_deref(),
        env: &env,
        clear: plan.clean,
        out,
        err,
    };
    let (child, program) = match program::spawn(launch) {
        Ok(started) => started,
        Err(e) => {
            table.folder.remove(&run_id);
            return Err(desk_sys::Error::io(&e, plan.program.display()));
        }
    };
    run.pid = Some(u64::from(program.pid));
    let files = (
        Tail::new(table.folder.out(&run_id)),
        Tail::new(table.folder.err(&run_id)),
    );
    // The follower waits for the table, so it finds the entry once it is in.
    if let Err(e) = follow::start(&run_id, Arc::downgrade(runs), Some(child), program, files) {
        program.signal(Signal::Kill);
        table.folder.remove(&run_id);
        return Err(desk_sys::Error::io(&e, "the run's follower"));
    }
    let held = confined.map(|(confinement, _)| Held::Started(confinement));
    table.folder.keep(&Record {
        run: run.clone(),
        program,
        confined: held.as_ref().map(Held::kept),
    });
    table.entries.push_back(Entry {
        stopping: None,
        run: run.clone(),
        program: Some(program),
        events: events.clone(),
        to: plan.to.clone(),
        pending: Vec::new(),
        stderr: String::new(),
        images: plan.images,
        answer: None,
        fatal: None,
        limit: plan.limit,
        watch: plan.watch,
        confinement: held,
        failed: plan.failed,
    });
    if let Some(entry) = table.entries.back() {
        entry.seen(Seen::Started);
    }
    publish(
        &events,
        &plan.to,
        step(&run, LocalAgentRunKind::Started, Some(run.clone())),
    );
    Ok(run)
}

/// Join the runs a desk before this one left going (ADR 0580): each whose program is still the one
/// it started is `running` again under its id, with what its files hold so far read before it is
/// listed; the files of the others go, and a program a stop had not yet ended is ended. Ids go on
/// after the highest.
pub(crate) fn join(runs: &Arc<Mutex<Runs>>, limit: impl Fn(LocalAgentId) -> RunLimit) {
    let mut table = lock(runs);
    let mut records = table.folder.records();
    records.sort_by_key(|r| number(&r.run.run_id));
    let mut joined = Vec::new();
    for record in records {
        let id = record.run.run_id.clone();
        table.next = table.next.max(number(&id).unwrap_or(0));
        if record.run.state != LocalAgentRunState::Running {
            record.program.signal(Signal::Kill);
        }
        if record.run.state != LocalAgentRunState::Running || !record.program.alive() {
            table.folder.remove(&id);
            record.confined.iter().for_each(|kept| kept.remove());
            continue;
        }
        let agent = record.run.agent;
        let mut run = record.run;
        run.text.clear();
        run.tools = 0;
        run.pid = Some(u64::from(record.program.pid));
        let mut files = (
            Tail::new(table.folder.out(&id)),
            Tail::new(table.folder.err(&id)),
        );
        let mut entry = Entry {
            stopping: None,
            limit: limit(run.agent),
            run,
            program: Some(record.program),
            events: EventBus::new(),
            to: Vec::new(),
            pending: Vec::new(),
            stderr: String::new(),
            images: super::Images::default(),
            answer: None,
            fatal: None,
            watch: None,
            confinement: record.confined.map(|kept| Held::join(kept, agent)),
            failed: None,
        };
        run_steps::output(&mut entry, &files.0.read(true));
        run_steps::errors(&mut entry, &files.1.read(true));
        table.entries.push_back(entry);
        joined.push((id, record.program, files));
    }
    drop(table);
    for (id, program, files) in joined {
        // A run no thread follows stays as it was read; agents.stop still ends it.
        let _ = follow::start(&id, Arc::downgrade(runs), None, program, files);
    }
}

/// Stop a run that is going on; None when it ended or is not kept.
pub(crate) fn stop(runs: &Arc<Mutex<Runs>>, id: &str) -> Option<LocalAgentRun> {
    let mut table = lock(runs);
    let entry = table.entry(id)?;
    if entry.run.state != LocalAgentRunState::Running {
        return None;
    }
    // Return and persist the stop receipt immediately. A poll must not release a replacement
    // while this program still holds its session, even when it takes the full grace to exit.
    entry.stopping = Some(Box::new(entry.run.clone()));
    entry.run.state = LocalAgentRunState::Stopped;
    entry.run.ended_at = Some(rfc3339_now());
    entry.run.pid = None;
    let run = entry.run.clone();
    if let Some(program) = &entry.program {
        program.signal(Signal::Term);
    }
    // A desk that starts again before the program ended ends it.
    if let Some(program) = entry.program {
        let record = Record {
            run: run.clone(),
            program,
            confined: entry.confinement.as_ref().map(Held::kept),
        };
        table.folder.keep(&record);
    }
    drop(table);
    let runs = Arc::downgrade(runs);
    let id = id.to_owned();
    std::thread::spawn(move || {
        std::thread::sleep(GRACE);
        if let Some(runs) = runs.upgrade()
            && let Some(entry) = lock(&runs).entry(&id)
            && let Some(program) = &entry.program
        {
            program.signal(Signal::Kill);
        }
    });
    Some(run)
}
