//! Where a run works and why it waits (#868): a blank run item to fill in, the steps that only move
//! `activeAt` (written at most once a second per run), the work tree a folder is in (read from its
//! files; no git program is started), the runs that write in one folder (`shares`, the core's own)
//! and what `agent.report` may say of them.

use std::path::{Path, PathBuf};
use std::time::Duration;

use desk_bridge::{
    AgentReportParams, AgentReportWaitingFor, BridgeError, ErrorCode, ItemSource, RunAccess,
    RunItem, RunState, RunWaitingFor,
};

use crate::agent_runs::key;
use crate::handler::{Core, error};

/// The least time between two writes of a run whose only change is its last step.
const QUIET: Duration = Duration::from_secs(1);

/// A run item with no optional field, started and updated `now`.
pub(crate) fn run_item(
    id: String,
    source: ItemSource,
    title: String,
    agent: String,
    state: RunState,
    started_at: String,
    now: String,
) -> RunItem {
    RunItem {
        id,
        source,
        kind: Default::default(),
        title,
        updated_at: now,
        created_at: None,
        deep_link: None,
        body: None,
        raw: None,
        agent,
        state,
        started_at,
        ended_at: None,
        result: None,
        command: None,
        approval: None,
        awake: None,
        cwd: None,
        project: None,
        branch: None,
        session: None,
        access: None,
        waiting_for: None,
        resumes_at: None,
        active_at: None,
        question: None,
        shares: None,
        open: None,
    }
}

/// Whether a run has ended.
pub(crate) fn ended(state: RunState) -> bool {
    matches!(
        state,
        RunState::Done | RunState::Failed | RunState::Cancelled
    )
}

impl Core {
    /// A step of a run: `change`, and `activeAt` now. A step that changed nothing else is written
    /// only when the run was last written a second or more ago; the next write carries it.
    pub(crate) fn step_run(&self, connector: &str, run: &str, change: impl FnOnce(&mut RunItem)) {
        let now = self.clock.now();
        let at = key(connector, run);
        let changed = {
            let mut runs = self.runs();
            let written = runs.written.get(&at).copied();
            let Some(kept) = runs.by_key.get_mut(&at) else {
                return;
            };
            if ended(kept.item.state) {
                return;
            }
            let before = kept.item.clone();
            change(&mut kept.item);
            kept.item.active_at = Some(self.now_text());
            let only_active = RunItem {
                active_at: before.active_at.clone(),
                ..kept.item.clone()
            } == before;
            let recent = written.is_some_and(|w| now.duration_since(w).unwrap_or_default() < QUIET);
            if only_active && recent {
                return;
            }
            kept.item.updated_at = self.now_text();
            kept.item.clone()
        };
        self.publish_run(&changed);
    }

    /// Name in `shares`, for every run with `access: agent` that is running or waiting, the others
    /// of those in the same folder; publish the runs whose `shares` changed.
    pub(crate) fn share_folders(&self) {
        let changed: Vec<RunItem> = {
            let mut runs = self.runs();
            let writers: Vec<((String, String), PathBuf)> = runs
                .by_key
                .iter()
                .filter(|(_, r)| writes(&r.item))
                .filter_map(|(k, r)| r.item.cwd.as_deref().map(|cwd| (k.clone(), canonical(cwd))))
                .collect();
            let mut changed = Vec::new();
            for (at, kept) in runs.by_key.iter_mut() {
                let mine = writers.iter().find(|(k, _)| k == at).map(|(_, p)| p);
                let others: Vec<String> = mine
                    .map(|folder| {
                        writers
                            .iter()
                            .filter(|(k, p)| k != at && p == folder)
                            .map(|(k, _)| k.1.clone())
                            .collect()
                    })
                    .unwrap_or_default();
                let shares = (!others.is_empty()).then_some(others);
                if kept.item.shares != shares {
                    kept.item.shares = shares;
                    kept.item.updated_at = self.now_text();
                    changed.push(kept.item.clone());
                }
            }
            changed
        };
        for item in &changed {
            self.publish_run(item);
        }
    }
}

/// A run that writes in its folder now: `access: agent`, running or waiting.
fn writes(item: &RunItem) -> bool {
    item.access == Some(RunAccess::Agent) && !ended(item.state)
}

fn canonical(path: &str) -> PathBuf {
    std::fs::canonicalize(path).unwrap_or_else(|_| PathBuf::from(path))
}

/// Where git keeps the work tree `cwd` is in: `.git` at its top, the folder that is or that it names,
/// and for a linked work tree the repository's own.
pub(crate) struct GitFolders {
    pub(crate) dot: PathBuf,
    pub(crate) git: PathBuf,
    pub(crate) common: Option<PathBuf>,
}

impl GitFolders {
    pub(crate) fn of(cwd: &Path) -> Option<Self> {
        let top = cwd.ancestors().find(|dir| dir.join(".git").exists())?;
        let dot = top.join(".git");
        if dot.is_dir() {
            let git = dot.clone();
            return Some(Self {
                dot,
                git,
                common: None,
            });
        }
        let said = std::fs::read_to_string(&dot).ok()?;
        let git = top.join(said.trim().strip_prefix("gitdir:")?.trim());
        // A linked work tree's git folder names the repository's own in `commondir`.
        let common = std::fs::read_to_string(git.join("commondir")).ok();
        let common = common.map(|c| canonical_in(&git, c.trim()));
        Some(Self { dot, git, common })
    }
}

/// The work tree `cwd` is in, read from its files: the project's name (a linked work tree's main
/// repository's folder) and the branch its HEAD names (none when detached).
pub(crate) fn work_tree(cwd: &Path) -> Option<(String, Option<String>)> {
    let GitFolders { dot, git, common } = GitFolders::of(cwd)?;
    let main = common.as_deref().unwrap_or(&dot).parent()?;
    let project = main.file_name()?.to_string_lossy().into_owned();
    let head = std::fs::read_to_string(git.join("HEAD")).ok()?;
    let branch = head
        .trim()
        .strip_prefix("ref: refs/heads/")
        .filter(|b| !b.is_empty())
        .map(str::to_owned);
    Some((project, branch))
}

fn canonical_in(base: &Path, path: &str) -> PathBuf {
    let joined = base.join(path);
    std::fs::canonicalize(&joined).unwrap_or(joined)
}

/// What a report says of where its run works and why it waits, checked against the item spec's
/// lengths, onto `item`. `shares` is the core's own.
pub(crate) fn reported(
    item: &mut RunItem,
    params: &mut AgentReportParams,
) -> Result<(), BridgeError> {
    let long = |field: &str, text: &Option<String>, max: usize| match text {
        Some(t) if t.is_empty() || t.chars().count() > max => Err(error(
            ErrorCode::InvalidParams,
            format!("{field} is 1 to {max} characters"),
        )),
        _ => Ok(()),
    };
    long("cwd", &params.cwd, 4096)?;
    long("project", &params.project, 255)?;
    long("branch", &params.branch, 255)?;
    long("session", &params.session, 128)?;
    long("question", &params.question, 500)?;
    item.cwd = params.cwd.take();
    item.project = params.project.take();
    item.branch = params.branch.take();
    item.session = params.session.take();
    item.access = params.access;
    item.waiting_for = params.waiting_for.map(|w| match w {
        AgentReportWaitingFor::Answer => RunWaitingFor::Answer,
        AgentReportWaitingFor::Limit => RunWaitingFor::Limit,
    });
    item.resumes_at = params.resumes_at.take();
    item.question = params.question.take();
    if let Some(at) = params.active_at.take() {
        item.active_at = Some(at);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tree(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("run-fields-{tag}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn a_folder_names_its_work_tree_and_branch() {
        let root = tree("plain");
        let repo = root.join("api");
        std::fs::create_dir_all(repo.join(".git")).unwrap();
        std::fs::create_dir_all(repo.join("src/deep")).unwrap();
        std::fs::write(repo.join(".git/HEAD"), "ref: refs/heads/feature-x\n").unwrap();
        assert_eq!(
            work_tree(&repo.join("src/deep")),
            Some(("api".to_owned(), Some("feature-x".to_owned())))
        );
        std::fs::write(
            repo.join(".git/HEAD"),
            "0123456789abcdef0123456789abcdef01234567\n",
        )
        .unwrap();
        assert_eq!(work_tree(&repo), Some(("api".to_owned(), None)));
        assert_eq!(work_tree(&root), None);
    }

    #[test]
    fn a_linked_work_tree_is_named_by_its_repository() {
        let root = tree("linked");
        let main = root.join("api");
        let git = main.join(".git/worktrees/api-fix");
        std::fs::create_dir_all(&git).unwrap();
        std::fs::write(git.join("commondir"), "../..\n").unwrap();
        std::fs::write(git.join("HEAD"), "ref: refs/heads/fix\n").unwrap();
        let linked = root.join("api-fix");
        std::fs::create_dir_all(&linked).unwrap();
        std::fs::write(linked.join(".git"), format!("gitdir: {}\n", git.display())).unwrap();
        assert_eq!(
            work_tree(&linked),
            Some(("api".to_owned(), Some("fix".to_owned())))
        );
    }
}
