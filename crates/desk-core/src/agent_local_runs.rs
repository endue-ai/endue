//! Every run of agents.ask as a run item (#868), under the source `desk.agents.local` with the run's
//! own `runId`, so every view draws it beside the core's other runs: its program is its agent, its
//! title the prompt's first line, and it says where it works (`cwd`, the work tree's `project` and
//! `branch`, `session`, `access`), why it waits (`answer`, with the question its agent asked, until
//! its next step; `limit` on a run that failed on its limit, with when it resets) and its last step.
//! The core watches a run only once it is shared (`Core::route_tools`, as the app's boot does): the
//! watch holds the core weakly. `agent.cancel` stops one as agents.stop does. A run's session is
//! not observed as a session the person started (`agent_observed_runs`).

use std::path::Path;
use std::sync::Arc;

use desk_bridge::{
    LocalAgentAccess, LocalAgentId, LocalAgentRun, LocalAgentRunState, RunAccess, RunState,
    RunWaitingFor,
};

use crate::agent_run_fields::{ended, run_item, work_tree};
use crate::agent_runs::{RESULT_MAX, Run, clip, key, source};
use crate::handler::Core;
use crate::local_agents::{RunWatch, Seen, about, agent_name};

/// The source of the runs of agents.ask.
pub(crate) const LOCAL_RUNS: &str = "desk.agents.local";
/// The longest question a run keeps, as the item spec allows.
const QUESTION_MAX: usize = 500;
/// The longest title a run's prompt gives.
const TITLE_MAX: usize = 200;

/// The name the registry gives a program's agent: Claude Code, Codex.
pub(crate) fn local_name(agent: &str) -> &'static str {
    let id = [LocalAgentId::Claude, LocalAgentId::Codex]
        .into_iter()
        .find(|id| agent_name(*id) == agent);
    id.map_or("Local agent", |id| about(id).0)
}

impl Core {
    /// What keeps a run of agents.ask as an item: nothing while the core is not shared.
    pub(crate) fn local_run_watch(&self) -> Option<RunWatch> {
        let me = self.me.get()?.clone();
        Some(Arc::new(move |run: &LocalAgentRun, seen: Seen<'_>| {
            if let Some(core) = me.upgrade() {
                core.local_run_seen(run, seen);
            }
        }))
    }

    /// Stop a local agent's run as agents.stop does: whether it was going on.
    pub(crate) fn stop_local_run(&self, run: &str) -> bool {
        let Some(agents) = &self.local_agents else {
            return false;
        };
        crate::local_agents::stop_run(&agents.runs, run).is_some()
    }

    fn local_run_seen(&self, run: &LocalAgentRun, seen: Seen<'_>) {
        let id = run.run_id.as_str();
        match seen {
            Seen::Started => {
                self.local_run_started(run);
                self.claim_session(run);
            }
            Seen::Step => {
                let named = self.runs().by_key.get(&key(LOCAL_RUNS, id)).cloned();
                let named = named.is_some_and(|r| r.item.session == run.session_id);
                self.step_run(LOCAL_RUNS, id, |item| {
                    item.session.clone_from(&run.session_id);
                    if item.waiting_for == Some(RunWaitingFor::Answer) {
                        item.state = RunState::Running;
                        item.waiting_for = None;
                        item.question = None;
                    }
                });
                if !named {
                    self.claim_session(run);
                }
            }
            Seen::Asked(question) => {
                let open = self.runs().by_key.get(&key(LOCAL_RUNS, id)).cloned();
                if open.is_none_or(|r| ended(r.item.state)) {
                    return;
                }
                let now = self.now_text();
                self.change_run(LOCAL_RUNS, id, |item| {
                    item.state = RunState::Waiting;
                    item.waiting_for = Some(RunWaitingFor::Answer);
                    item.question = Some(clip(question, QUESTION_MAX));
                    item.session.clone_from(&run.session_id);
                    item.active_at = Some(now);
                });
            }
            Seen::Ended => self.local_run_ended(run),
        }
    }

    /// The run's session is the desk's own: the watch of sessions people start leaves it (#869).
    fn claim_session(&self, run: &LocalAgentRun) {
        if let Some(session) = &run.session_id {
            self.observed_claimed(session);
        }
    }

    fn local_run_started(&self, run: &LocalAgentRun) {
        let now = self.now_text();
        let first = run.prompt.lines().find(|l| !l.trim().is_empty());
        let title = clip(first.unwrap_or("").trim(), TITLE_MAX);
        let mut item = run_item(
            run.run_id.clone(),
            source(LOCAL_RUNS),
            title,
            agent_name(run.agent).to_owned(),
            RunState::Running,
            now.clone(),
            now.clone(),
        );
        item.cwd = Some(run.cwd.clone());
        if let Some((project, branch)) = work_tree(Path::new(&run.cwd)) {
            item.project = Some(project);
            item.branch = branch;
        }
        item.session.clone_from(&run.session_id);
        item.access = Some(match run.access {
            LocalAgentAccess::ReadOnly => RunAccess::ReadOnly,
            LocalAgentAccess::Agent => RunAccess::Agent,
        });
        item.active_at = Some(now);
        self.keep_run(Run {
            item,
            invocation: None,
        });
    }

    /// The run's end: done with its answer, cancelled when stopped, failed with why; one that failed
    /// on its limit waits for the reset when the reset is known.
    fn local_run_ended(&self, run: &LocalAgentRun) {
        let id = run.run_id.as_str();
        let open = self.runs().by_key.get(&key(LOCAL_RUNS, id)).cloned();
        if open.is_none_or(|r| ended(r.item.state)) {
            return;
        }
        let (state, result) = match run.state {
            LocalAgentRunState::Running => return,
            LocalAgentRunState::Done => (RunState::Done, Some(run.text.clone())),
            LocalAgentRunState::Stopped => (RunState::Cancelled, None),
            LocalAgentRunState::Failed => (RunState::Failed, run.error.clone()),
        };
        let result = result.filter(|r| !r.is_empty());
        let resets = run.limit.as_ref().and_then(|l| l.resets_at.clone());
        let resets = resets.filter(|_| state == RunState::Failed);
        let now = self.now_text();
        self.change_run(LOCAL_RUNS, id, |item| {
            item.state = state;
            item.ended_at = Some(now.clone());
            item.active_at = Some(now);
            item.result = result.map(|r| clip(&r, RESULT_MAX));
            item.session.clone_from(&run.session_id);
            item.question = None;
            item.waiting_for = resets.is_some().then_some(RunWaitingFor::Limit);
            item.resumes_at = resets;
        });
    }
}
