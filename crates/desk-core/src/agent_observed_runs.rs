//! The sessions people start themselves as runs (#869): `local_agents::observe` watches the session
//! files of Claude Code and Codex, and the core keeps each piece of a session's work as a run item
//! under `desk.agents.observed`, id `<session>.<n>`, beside its other runs. Watching starts at the
//! first agents.* call while `desk.agents.watch` is on (the default), never at boot, and stops when
//! the setting turns off. A session a run of agents.ask names is the desk's own and is not observed
//! a second time. The desk does not act on these runs: agent.cancel answers `unsupported`. The core
//! watches only once it is shared (`Core::route_tools`): the board holds it weakly.

use std::path::Path;
use std::sync::{Arc, Mutex, Weak};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use desk_bridge::{
    BridgeError, ErrorCode, Item, ItemQuery, LocalAgentId, LogLevel, RunItem, RunState,
    RunWaitingFor,
};
use desk_index::DataReadScope;
use desk_sys::proc::ProcessInfo;
use serde_json::{Map, Value, json};

use crate::agent_local_runs::LOCAL_RUNS;
use crate::agent_run_fields::{ended, run_item, work_tree};
use crate::agent_runs::{RESULT_MAX, Run, clip, key, source};
use crate::handler::{Core, error};
use crate::local_agents::observe::marks::millis;
use crate::local_agents::observe::{Board, Claim, FOLLOWED_MAX, Shown, Standing, untitled};
use crate::local_agents::{WatchCounts, about, agent_name};

/// The source of the runs of sessions people start themselves.
pub(crate) const OBSERVED: &str = "desk.agents.observed";
/// The setting of owner `desk` that turns the watch on and off.
pub(crate) const WATCH: &str = "agents.watch";
/// How long one read of the process table serves.
const TABLE_FOR: Duration = Duration::from_secs(2);

/// The core as the watch's board, with the process table it last read.
struct Observed {
    core: Weak<Core>,
    table: Mutex<Option<(Instant, Arc<Vec<ProcessInfo>>)>>,
}

impl Observed {
    /// The process table, read again once it is two seconds old; none where it cannot be read.
    fn table(&self) -> Option<Arc<Vec<ProcessInfo>>> {
        let mut kept = crate::sync::lock(&self.table);
        if let Some((at, table)) = kept.as_ref()
            && at.elapsed() < TABLE_FOR
        {
            return Some(table.clone());
        }
        let table = Arc::new(desk_sys::proc::table().ok()?);
        *kept = Some((Instant::now(), table.clone()));
        Some(table)
    }
}

impl Board for Observed {
    fn now(&self) -> SystemTime {
        self.core
            .upgrade()
            .map_or_else(SystemTime::now, |core| core.clock.now())
    }

    fn last_run(&self, session: &str) -> Option<(u32, bool)> {
        self.core.upgrade()?.observed_last_run(session)
    }

    fn claim(&self, session: &str) -> Claim {
        self.core
            .upgrade()
            .map_or(Claim::No, |core| core.observed_claim(session))
    }

    fn show(&self, run: &Shown, new: bool) {
        if let Some(core) = self.core.upgrade() {
            core.observed_show(run, new, &|| self.table());
        }
    }

    fn forget(&self, session: &str, n: u32) {
        if let Some(core) = self.core.upgrade() {
            core.observed_forget(session, n);
        }
    }

    fn left_out(&self, agent: LocalAgentId, session: &str, path: &Path) {
        let Some(core) = self.core.upgrade() else {
            return;
        };
        let message = format!(
            "{} session {session} is not followed: the {FOLLOWED_MAX} more recently active sessions are",
            about(agent).0
        );
        let mut fields = Map::new();
        fields.insert("session".to_owned(), json!(session));
        fields.insert("path".to_owned(), json!(path.display().to_string()));
        core.log(LogLevel::Info, message, Some(fields));
    }

    fn alive(&self, agent: LocalAgentId, cwd: Option<&str>) -> Option<bool> {
        crate::agent_observed_open::works_in(&self.table()?, agent, cwd)
    }

    fn stop_others(&self, kept: &[String]) {
        if let Some(core) = self.core.upgrade() {
            core.observed_stop_others(kept);
        }
    }
}

impl Core {
    /// An agents.* call: start watching the sessions people start, when `desk.agents.watch` lets it.
    pub(crate) fn observe_sessions(&self) {
        let Some(agents) = &self.local_agents else {
            return;
        };
        agents.observer.want();
        if agents.observer.is_on() || !self.watching() {
            return;
        }
        let Some(me) = self.me.get() else {
            return;
        };
        let board = Observed {
            core: me.clone(),
            table: Mutex::default(),
        };
        let limits = [LocalAgentId::Claude, LocalAgentId::Codex]
            .into_iter()
            .map(|agent| (agent, agents.run_limit(agent)))
            .collect();
        agents.observer.start(Arc::new(board), limits);
    }

    /// `desk.agents.watch` changed: off stops the watch; on starts it again once the desk has asked
    /// for its agents.
    pub(crate) fn watch_setting_changed(&self) {
        let Some(agents) = &self.local_agents else {
            return;
        };
        if !self.watching() {
            agents.observer.stop();
        } else if agents.observer.wanted() {
            self.observe_sessions();
        }
    }

    fn watching(&self) -> bool {
        !matches!(
            self.setting_in_force("desk", WATCH),
            Some(Value::Bool(false))
        )
    }

    /// A run of agents.ask works in `session`: the watch leaves it to that run.
    pub(crate) fn observed_claimed(&self, session: &str) {
        if let Some(agents) = &self.local_agents {
            agents.observer.claimed(session);
        }
    }

    /// The watch heard a change at `path` (tests; the file watch calls the same).
    pub fn agents_watch_event(&self, path: &Path) {
        if let Some(agents) = &self.local_agents {
            agents.observer.changed(path);
        }
    }

    /// The watch's timer beat (tests, with `UsageProbe::hand_ticks`).
    pub fn agents_watch_tick(&self) {
        if let Some(agents) = &self.local_agents {
            agents.observer.tick();
        }
    }

    /// How the watch went.
    pub fn agents_watch_counts(&self) -> WatchCounts {
        self.local_agents
            .as_ref()
            .map(|agents| agents.observer.counts())
            .unwrap_or_default()
    }

    /// agent.cancel on an observed run.
    pub(crate) fn observed_cancel() -> BridgeError {
        let why = "the desk does not stop a session the person started: stop it where it runs";
        error(ErrorCode::Unsupported, why.to_owned())
    }

    fn observed_last_run(&self, session: &str) -> Option<(u32, bool)> {
        let mut best: Option<(u32, bool)> = None;
        let mut consider = |item: &RunItem| {
            if item.session.as_deref() != Some(session) {
                return;
            }
            let n = item
                .id
                .strip_prefix(session)
                .and_then(|rest| rest.strip_prefix('.'))
                .and_then(|n| n.parse::<u32>().ok());
            if let Some(n) = n
                && best.is_none_or(|(b, _)| n >= b)
            {
                best = Some((n, !ended(item.state)));
            }
        };
        if let Some(index) = &self.index {
            let query = json!({ "sources": [format!("{OBSERVED}/default")], "limit": 500,
                "where": [{ "field": "session", "op": "eq", "value": session }] });
            let page = serde_json::from_value::<ItemQuery>(query)
                .ok()
                .and_then(|q| index.query(&q, &DataReadScope::all()).ok());
            for item in page.map(|p| p.items).unwrap_or_default() {
                if let Item::Run(run) = item {
                    consider(&run);
                }
            }
        }
        let runs = self.runs();
        for run in runs.by_key.values() {
            if run.item.source.connector == OBSERVED {
                consider(&run.item);
            }
        }
        best
    }

    fn observed_claim(&self, session: &str) -> Claim {
        let runs = self.runs();
        let mine =
            runs.by_key.values().map(|r| &r.item).filter(|i| {
                i.source.connector == LOCAL_RUNS && i.session.as_deref() == Some(session)
            });
        let mut claim = Claim::No;
        for item in mine {
            if !ended(item.state) {
                return Claim::Open;
            }
            let at = item
                .ended_at
                .as_deref()
                .and_then(millis)
                .unwrap_or(i64::MAX);
            claim = match claim {
                Claim::EndedAt(before) => Claim::EndedAt(before.max(at)),
                _ => Claim::EndedAt(at),
            };
        }
        claim
    }

    fn observed_show(
        &self,
        run: &Shown,
        new: bool,
        table: &dyn Fn() -> Option<Arc<Vec<ProcessInfo>>>,
    ) {
        let id = format!("{}.{}", run.session, run.n);
        let named = match run.agent {
            LocalAgentId::Codex if run.title.is_none() => self
                .local_agents
                .as_ref()
                .and_then(|agents| agents.codex_title(&run.session)),
            _ => None,
        };
        let mut item = observed_item(run, named, id.clone(), self.now_text());
        let at = key(OBSERVED, &id);
        let before = self.runs().by_key.get(&at).map(|r| r.item.clone());
        item.open = match &before {
            Some(before) => before.open.clone(),
            None if new || !ended(item.state) => self.open_of(run, table),
            None => None,
        };
        if let Some(before) = &before {
            let same = RunItem {
                updated_at: before.updated_at.clone(),
                awake: before.awake.clone(),
                ..item.clone()
            } == *before;
            if same {
                return;
            }
        }
        self.keep_run(Run {
            item,
            invocation: None,
        });
    }

    fn observed_forget(&self, session: &str, n: u32) {
        let id = format!("{session}.{n}");
        let gone = self.runs().by_key.remove(&key(OBSERVED, &id));
        if let Some(index) = &self.index {
            let _ = index.remove(&source(OBSERVED), std::slice::from_ref(&id));
        }
        if let Some(run) = gone {
            self.forgotten_run(&run.item);
        }
    }
}

/// The run item of `run`, updated `now`; `named` is its session's title where its lines gave none.
fn observed_item(run: &Shown, named: Option<String>, id: String, now: String) -> RunItem {
    let (state, waiting, question, result) = match &run.standing {
        Standing::Running => (RunState::Running, None, None, None),
        Standing::Answer(q) => (
            RunState::Waiting,
            Some(RunWaitingFor::Answer),
            Some(q),
            None,
        ),
        Standing::Approval(what) => (
            RunState::Waiting,
            Some(RunWaitingFor::Approval),
            Some(what),
            None,
        ),
        Standing::Done => (RunState::Done, None, None, run.said.as_ref()),
        Standing::Failed { why, .. } => {
            let limit = run.resets_at.is_some().then_some(RunWaitingFor::Limit);
            (RunState::Failed, limit, None, Some(why))
        }
        Standing::Stopped => (RunState::Cancelled, None, None, run.said.as_ref()),
    };
    let cwd = run.cwd.clone().filter(|c| c.len() <= 4096);
    let tree = cwd.as_deref().and_then(|cwd| work_tree(Path::new(cwd)));
    let folder = cwd
        .as_deref()
        .and_then(|cwd| Path::new(cwd).file_name())
        .map(|name| name.to_string_lossy().into_owned());
    let place = tree.as_ref().map(|(project, _)| project.clone()).or(folder);
    let title = run
        .title
        .clone()
        .or(named)
        .unwrap_or_else(|| untitled(run.agent, place.as_deref()));
    let mut item = run_item(
        id,
        source(OBSERVED),
        clip(&title, 200),
        agent_name(run.agent).to_owned(),
        state,
        time(run.started_at),
        now,
    );
    item.cwd = cwd;
    item.project = tree.as_ref().map(|(project, _)| project.clone());
    item.branch = tree
        .and_then(|(_, branch)| branch)
        .or_else(|| run.branch.clone())
        .map(|b| clip(&b, 255));
    item.session = Some(run.session.clone());
    item.active_at = Some(time(run.active_at));
    item.ended_at = run.ended_at.map(time);
    item.waiting_for = waiting;
    item.question = question.filter(|q| !q.is_empty()).map(|q| clip(q, 500));
    item.resumes_at = run.resets_at.clone().filter(|_| state == RunState::Failed);
    item.result = result
        .filter(|r| !r.is_empty())
        .map(|r| clip(r, RESULT_MAX));
    item
}

/// An RFC 3339 time of milliseconds since 1970.
fn time(ms: i64) -> String {
    let at = UNIX_EPOCH + Duration::from_millis(u64::try_from(ms).unwrap_or(0));
    crate::time::rfc3339_millis(at)
}
