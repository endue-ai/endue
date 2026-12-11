//! Where an observed run's program is shown (#869): its process is the one in the OS process table
//! (`desk_sys::proc::table`) that runs the agent's program in the session's folder; when it, or a
//! process above it, is one the desk started in a pseudo-terminal for an app (a terminal tab), the
//! run's `open` names that app and the tab's process as proc.spawn named it. With no such process,
//! or several, the run has no `open`. The process id stays in the core.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use desk_bridge::{AgentChangedData, AgentChangedEvent, BridgeEvent, RunItem, RunOpen};
use desk_sys::proc::ProcessInfo;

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
            if let Some((plugin, process)) = tabs.get(&pid) {
                return Some(RunOpen {
                    plugin: plugin.clone(),
                    process: process.clone(),
                });
            }
            at = parents.get(&pid).copied().flatten();
        }
        None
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

fn canonical(path: &str) -> PathBuf {
    canonical_path(Path::new(path))
}

fn canonical_path(path: &Path) -> PathBuf {
    path.canonicalize().unwrap_or_else(|_| path.to_path_buf())
}
