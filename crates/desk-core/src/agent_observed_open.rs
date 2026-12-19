//! Where an observed run's program is shown (#869): its process is the one in the OS process table
//! (`desk_sys::proc::table`) that runs the agent's program in the session's folder; when it, or a
//! process above it, is one the desk started in a pseudo-terminal for an app (a terminal tab), the
//! run's `open` names that app and the tab's process as proc.spawn named it. With no such process,
//! or several, the run has no `open`. The process id stays in the core. The same table says whether
//! a run's program still works in its folder, and open runs of sessions no longer at work stop.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use desk_bridge::{
    AgentChangedData, AgentChangedEvent, BridgeEvent, Item, ItemQuery, LocalAgentId, RunItem,
    RunOpen, RunState,
};
use desk_index::DataReadScope;
use desk_sys::proc::ProcessInfo;
use serde_json::json;

use crate::agent_observed_runs::OBSERVED;
use crate::agent_run_fields::ended;
use crate::agent_runs::Run;
use crate::core_perm::perm_manage;
use crate::handler::Core;
use crate::local_agents::agent_name;
use crate::local_agents::observe::Shown;

/// How far up the process tree a tab is looked for.
const DEPTH: usize = 64;

impl Core {
    /// The app and tab process that hold `run`'s program, when one does.
    pub(crate) fn open_of(
        &self,
        run: &Shown,
        table: &dyn Fn() -> Option<Arc<Vec<ProcessInfo>>>,
    ) -> Option<RunOpen> {
        let folder = canonical(run.cwd.as_deref()?);
        let tabs = self.tabs();
        if tabs.is_empty() {
            return None;
        }
        let table = table()?;
        let program = agent_name(run.agent);
        let mut found = table.iter().filter(|p| {
            p.runs(program) && p.cwd.as_deref().map(canonical_path).as_ref() == Some(&folder)
        });
        let (Some(process), None) = (found.next(), found.next()) else {
            return None;
        };
        let parents: HashMap<u32, Option<u32>> = table.iter().map(|p| (p.pid, p.parent)).collect();
        let mut at = Some(process.pid);
        for _ in 0..DEPTH {
            let pid = at?;
            if let Some((app, process)) = tabs.get(&pid) {
                return Some(RunOpen {
                    app: app.clone(),
                    process: process.clone(),
                });
            }
            at = parents.get(&pid).copied().flatten();
        }
        None
    }

    /// Stop every open observed run whose session is not one of `kept`: it ends, cancelled, when
    /// it was last active, and waits for nothing.
    pub(crate) fn observed_stop_others(&self, kept: &[String]) {
        let mut open: HashMap<String, RunItem> = HashMap::new();
        if let Some(index) = &self.index {
            let query = json!({ "sources": [format!("{OBSERVED}/default")], "limit": 500,
                "where": [{ "field": "state", "op": "in", "value": ["running", "waiting"] }] });
            let page = serde_json::from_value::<ItemQuery>(query)
                .ok()
                .and_then(|q| index.query(&q, &DataReadScope::all()).ok());
            for item in page.map(|p| p.items).unwrap_or_default() {
                if let Item::Run(run) = item {
                    open.insert(run.id.clone(), run);
                }
            }
        }
        for run in self.runs().by_key.values() {
            if run.item.source.connector == OBSERVED && !ended(run.item.state) {
                open.insert(run.item.id.clone(), run.item.clone());
            }
        }
        let now = self.now_text();
        for (_, mut item) in open {
            let session = item.session.clone().unwrap_or_default();
            if kept.contains(&session) || ended(item.state) {
                continue;
            }
            let at = item
                .active_at
                .clone()
                .unwrap_or_else(|| item.updated_at.clone());
            item.state = RunState::Cancelled;
            item.ended_at = Some(at);
            item.waiting_for = None;
            item.question = None;
            item.updated_at = now.clone();
            self.keep_run(Run {
                item,
                invocation: None,
            });
        }
    }

    /// The processes the desk started in a pseudo-terminal, by OS process id: their app and id.
    fn tabs(&self) -> HashMap<u32, (String, String)> {
        let processes = crate::core_proc::lock(&self.processes);
        processes
            .entries
            .iter()
            .filter_map(|(id, entry)| {
                let process = entry.process.as_ref()?;
                let pid = process.pid().filter(|_| process.has_pty())?;
                Some((pid, (entry.caller.clone(), id.clone())))
            })
            .collect()
    }

    /// A run left the board: tell the perm:manage holders as a change of it.
    pub(crate) fn forgotten_run(&self, item: &RunItem) {
        let holders = self.holders(&perm_manage());
        if holders.is_empty() {
            return;
        }
        let data = AgentChangedData {
            agent: item.agent.clone(),
            run_id: item.id.clone(),
        };
        let event = BridgeEvent::AgentChanged(AgentChangedEvent {
            event: Default::default(),
            data,
        });
        self.events().route(holders, event);
    }
}

/// Whether a process of `agent`'s program works in `cwd`, by `table`; none when it cannot tell (no
/// folder, or a process of the program whose folder the table does not know).
pub(crate) fn works_in(
    table: &[ProcessInfo],
    agent: LocalAgentId,
    cwd: Option<&str>,
) -> Option<bool> {
    let folder = canonical(cwd?);
    let program = agent_name(agent);
    let mut unknown = false;
    for process in table.iter().filter(|p| p.runs(program)) {
        match process.cwd.as_deref() {
            Some(at) if canonical_path(at) == folder => return Some(true),
            Some(_) => {}
            None => unknown = true,
        }
    }
    (!unknown).then_some(false)
}

fn canonical(path: &str) -> PathBuf {
    canonical_path(Path::new(path))
}

fn canonical_path(path: &Path) -> PathBuf {
    path.canonicalize().unwrap_or_else(|_| path.to_path_buf())
}

#[cfg(test)]
mod tests {
    use std::path::PathBuf;

    use desk_bridge::LocalAgentId;
    use desk_sys::proc::ProcessInfo;

    use super::works_in;

    fn process(pid: u32, name: &str, cwd: Option<&str>) -> ProcessInfo {
        ProcessInfo {
            pid,
            executable: Some(PathBuf::from(format!("/opt/bin/{name}"))),
            cwd: cwd.map(PathBuf::from),
            ..ProcessInfo::default()
        }
    }

    #[test]
    fn a_program_works_in_a_folder_only_where_the_table_says_so() {
        let claude = LocalAgentId::Claude;
        let api = Some("/work/api");
        let here = [process(1, "claude", Some("/work/api"))];
        assert_eq!(works_in(&here, claude, api), Some(true));
        let elsewhere = [
            process(1, "claude", Some("/work/web")),
            process(2, "codex", api),
        ];
        assert_eq!(works_in(&elsewhere, claude, api), Some(false));
        assert_eq!(works_in(&elsewhere, LocalAgentId::Codex, api), Some(true));
        assert_eq!(works_in(&[], claude, api), Some(false));
        // A process of the program whose folder the table does not know: it cannot tell.
        let unknown = [
            process(1, "claude", None),
            process(2, "claude", Some("/work/web")),
        ];
        assert_eq!(works_in(&unknown, claude, api), None);
        let found = [process(1, "claude", None), process(2, "claude", api)];
        assert_eq!(works_in(&found, claude, api), Some(true));
        // A run that never said its folder cannot be told apart.
        assert_eq!(works_in(&here, claude, None), None);
        // Another program of a name that only starts like it is not it.
        let lookalike = [process(1, "claude-helper", api)];
        assert_eq!(works_in(&lookalike, claude, api), Some(false));
    }
}
