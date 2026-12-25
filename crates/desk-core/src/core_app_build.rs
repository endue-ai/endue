//! app.build, app.build.read and app.build.drop (ADR 0952): an app Eris hands to Codex or Claude
//! Code, built in a folder of its own beside the apps folder (`folder.rs`), by the program confined
//! to that folder whatever the confinement setting says, with a minimal environment and without the
//! person's MCP servers, hooks and extensions (`program.rs`). One build runs at a time, and one that
//! reaches its time limit is stopped. Nothing in a build's folder is installed here: the caller
//! reads it, checks it, and saves what passes with app.save. A build's folder and record go seven
//! days after it ended, or when it is dropped.

pub(crate) mod approval;
mod folder;
mod program;

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, Weak};
use std::time::{Duration, SystemTime};

use desk_bridge::{
    AppBuildDropParams, AppBuildDropResult, AppBuildParams, AppBuildReadParams, AppBuildReadResult,
    AppBuildResult, AppBuildState, BridgeError, ErrorCode, LocalAgentAccess, LocalAgentRun,
    LocalAgentRunState, Permission,
};
use desk_confine::{Availability, availability};

use crate::handler::{Answer, Core, error, io_error, json};
use crate::local_agents::{AskPlan, Runs, about, program_for};
use crate::perm::Target;
use crate::sync::lock;
use folder::Record;

/// How long a build may run unless a desk says otherwise.
const LIMIT: Duration = Duration::from_secs(30 * 60);
/// Who a build's refusals are logged for.
const HOLDER: &str = "desk.eris";
/// One start of a build at a time.
static STARTING: Mutex<()> = Mutex::new(());

/// A desk's builds: how long one may run.
pub(crate) struct Builds {
    limit: Duration,
}

impl Default for Builds {
    fn default() -> Self {
        Self { limit: LIMIT }
    }
}

impl Core {
    /// Let a build run `limit` before the desk stops it (tests).
    #[must_use]
    pub fn with_build_limit(mut self, limit: Duration) -> Self {
        self.builds.limit = limit;
        self
    }

    fn builds_root(&self) -> Result<PathBuf, BridgeError> {
        Ok(folder::root(&self.market_dir()?))
    }

    /// Keep `png` as `app`'s trial picture beside the builds folder (ADR 0958): it goes with the
    /// app's build, or seven days after its last trial when the app has none.
    pub(crate) fn keep_trial_picture(&self, app: &str, png: &[u8]) -> std::io::Result<PathBuf> {
        let root = self
            .builds_root()
            .map_err(|e| std::io::Error::other(e.message))?;
        folder::save_picture(&root, app, png)
    }

    /// Where `app`'s trial picture is kept, when the desk keeps one.
    pub(crate) fn trial_picture(&self, app: &str) -> Option<PathBuf> {
        let path = folder::picture_path(&self.builds_root().ok()?, app);
        path.is_file().then_some(path)
    }

    pub(crate) fn app_build(&self, caller: &str, params: AppBuildParams) -> Answer {
        self.check(caller, &Permission::AppManage(params.scope), &Target::None)?;
        let invalid = |why: String| Err(error(ErrorCode::InvalidParams, why));
        let app = params.app;
        if !app.starts_with("local.") || !is_app_id(&app) {
            return invalid(format!("a build makes an app inside local., not {app}"));
        }
        if params.prompt.trim().is_empty() {
            return invalid("a build needs a prompt".to_owned());
        }
        let again = params.again == Some(true);
        if again && params.seed.is_some() {
            return invalid("a build that goes on from its folder takes no seed".to_owned());
        }
        if self.app(&app).is_some() && self.local_folder_of(&app).is_none() {
            return invalid(format!(
                "{app} is installed from elsewhere; build it under another id"
            ));
        }
        let agents = self.local_agents.as_ref().ok_or_else(|| {
            error(
                ErrorCode::Unsupported,
                "this desk looks for no agent programs".into(),
            )
        })?;
        let agent = params.agent;
        let Some(program) = program_for(agents, agent) else {
            let (name, _) = about(agent);
            let why = format!("{name} is not installed anywhere the desk looks");
            return Err(error(ErrorCode::Unsupported, why));
        };
        if availability() == Availability::None {
            let why = "this computer cannot keep a coding agent to one folder, so no build starts";
            return Err(error(ErrorCode::Unsupported, why.to_owned()));
        }
        let root = self.builds_root()?;
        let _starting = lock(&STARTING);
        if let Some(busy) = running(&root, &agents.runs) {
            let why = format!("a build of {busy} is running; one runs at a time");
            return Err(error(ErrorCode::AlreadyExists, why));
        }
        let folder = if again {
            folder::kept(&root, &app).ok_or_else(|| {
                error(
                    ErrorCode::NotFound,
                    format!("no earlier build of {app} to go on from"),
                )
            })?
        } else {
            folder::fresh(&root, &app).map_err(io_error)?
        };
        if let Some(seed) = &params.seed
            && let Err(why) = folder::write_seed(&folder, seed)
        {
            folder::remove(&root, &app);
            return invalid(why);
        }
        let folder = folder.canonicalize().map_err(io_error)?;
        let tmp = folder::tmp(&folder).map_err(io_error)?;
        let mut args = program::args(agent, &params.prompt);
        let confined = self.local_build_confinement(HOLDER, agent, &program, &folder, &mut args);
        let mut env = program::env(
            agent,
            self.home(),
            &tmp,
            program::names(agent).filter_map(read_var),
        );
        env.extend(confined.1);
        let plan = AskPlan {
            agent,
            program,
            args,
            cwd: folder.clone(),
            path: crate::local_agents::run_path(agents),
            prompt: params.prompt,
            session_id: None,
            fork: false,
            images: crate::local_agents::Images::default(),
            access: LocalAgentAccess::Agent,
            caller: caller.to_owned(),
            to: {
                let mut to = self.holders(&crate::core_agents::manage());
                to.push(caller.to_owned());
                to
            },
            limit: agents.run_limit(agent),
            watch: self.local_run_watch(),
            confine: Some((confined.0, env)),
            failed: None,
            clean: true,
        };
        let run = crate::local_agents::start_run(&agents.runs, self.events().clone(), plan)
            .map_err(crate::handler::sys_error)?;
        let deadline = folder::now_secs() + self.builds.limit.as_secs().max(1);
        let record = Record {
            app: app.clone(),
            agent,
            run_id: run.run_id.clone(),
            started_at: run.started_at.clone(),
            deadline,
            timed_out: false,
            state: None,
            ended_at: None,
            error: None,
            ended: None,
        };
        if let Err(e) = folder::save(&root, &record) {
            crate::local_agents::stop_run(&agents.runs, &run.run_id);
            return Err(io_error(e));
        }
        watch_limit(&root, record, Arc::downgrade(&agents.runs));
        json(AppBuildResult {
            run,
            folder: folder.display().to_string(),
        })
    }

    pub(crate) fn app_build_read(&self, caller: &str, params: AppBuildReadParams) -> Answer {
        self.check(caller, &Permission::AppManage(params.scope), &Target::None)?;
        let root = self.builds_root()?;
        let app = params.app;
        let missing = || error(ErrorCode::NotFound, format!("there is no build of {app}"));
        let mut record = folder::load(&root, &app).ok_or_else(missing)?;
        let run = self.build_run(&record.run_id);
        let (state, ended_at, why) = state_of(&record, run.as_ref());
        // What an ended run said is kept, for when its run is no longer listed.
        if state != AppBuildState::Running && record.state.is_none() && run.is_some() {
            record.state = Some(state);
            record.ended_at.clone_from(&ended_at);
            record.error.clone_from(&why);
            record.ended = Some(folder::now_secs());
            let _ = folder::save(&root, &record);
        }
        let folder = root.join(&app);
        let (files, skipped) = folder::read(&folder);
        json(AppBuildReadResult {
            app: app.clone(),
            agent: record.agent,
            folder: folder.display().to_string(),
            run_id: record.run_id,
            state,
            started_at: record.started_at,
            ended_at,
            error: why,
            files,
            skipped,
        })
    }

    pub(crate) fn app_build_drop(&self, caller: &str, params: AppBuildDropParams) -> Answer {
        self.check(caller, &Permission::AppManage(params.scope), &Target::None)?;
        let root = self.builds_root()?;
        if let Some(record) = folder::load(&root, &params.app) {
            self.stop_local_run(&record.run_id);
        }
        json(AppBuildDropResult {
            dropped: folder::remove(&root, &params.app),
        })
    }

    /// At the start: builds whose seven days are over go with their folders, a folder no record
    /// names goes once it is seven days old, and the time limit of a build still running counts
    /// again (a desk that was closed past it stops it now).
    pub fn sweep_builds(&self) {
        let Ok(root) = self.builds_root() else { return };
        let now = folder::now_secs();
        let records = folder::records(&root);
        let names: Vec<String> = records.iter().map(|r| r.app.clone()).collect();
        for path in folder::strays(&root, &names, SystemTime::now()) {
            folder::remove_stray(&path);
        }
        for path in folder::stray_pictures(&root, &names, SystemTime::now()) {
            folder::remove_stray(&path);
        }
        for record in records {
            let ended = record.ended.unwrap_or(record.deadline);
            if now.saturating_sub(ended) > folder::KEPT_FOR.as_secs() {
                folder::remove(&root, &record.app);
            } else if record.state.is_none()
                && let Some(agents) = &self.local_agents
                && listed_running(&agents.runs, &record.run_id)
            {
                watch_limit(&root, record, Arc::downgrade(&agents.runs));
            }
        }
    }

    fn build_run(&self, id: &str) -> Option<LocalAgentRun> {
        let agents = self.local_agents.as_ref()?;
        lock(&agents.runs).all().find(|r| r.run_id == id).cloned()
    }
}

/// The app of the build that is running, if one is.
fn running(root: &Path, runs: &Arc<Mutex<Runs>>) -> Option<String> {
    folder::records(root)
        .into_iter()
        .find(|r| r.state.is_none() && listed_running(runs, &r.run_id))
        .map(|r| r.app)
}

fn listed_running(runs: &Arc<Mutex<Runs>>, id: &str) -> bool {
    lock(runs)
        .all()
        .any(|r| r.run_id == id && r.state == LocalAgentRunState::Running)
}

/// Where a build is, when it ended and its error, from its record and its run as it is listed.
fn state_of(
    record: &Record,
    run: Option<&LocalAgentRun>,
) -> (AppBuildState, Option<String>, Option<String>) {
    if let Some(state) = record.state {
        return (state, record.ended_at.clone(), record.error.clone());
    }
    let Some(run) = run else {
        let state = if record.timed_out {
            AppBuildState::TimedOut
        } else {
            AppBuildState::Gone
        };
        return (state, None, None);
    };
    let state = match run.state {
        LocalAgentRunState::Running => AppBuildState::Running,
        LocalAgentRunState::Done => AppBuildState::Done,
        LocalAgentRunState::Failed => AppBuildState::Failed,
        LocalAgentRunState::Stopped if record.timed_out => AppBuildState::TimedOut,
        LocalAgentRunState::Stopped => AppBuildState::Stopped,
    };
    (state, run.ended_at.clone(), run.error.clone())
}

/// Stop `record`'s run at its deadline, marked as timed out, when it is still running then.
fn watch_limit(root: &Path, record: Record, runs: Weak<Mutex<Runs>>) {
    let root = root.to_path_buf();
    let spawned = std::thread::Builder::new()
        .name("desk-app-build-limit".to_owned())
        .spawn(move || {
            loop {
                let left = record.deadline.saturating_sub(folder::now_secs());
                if left == 0 {
                    break;
                }
                std::thread::sleep(Duration::from_secs(left.min(1)));
                let Some(runs) = runs.upgrade() else { return };
                if !listed_running(&runs, &record.run_id) {
                    return;
                }
            }
            let Some(runs) = runs.upgrade() else { return };
            // Only the build it watches, while it runs: a later build of the app has its own.
            let still = folder::load(&root, &record.app).filter(|r| r.run_id == record.run_id);
            if let Some(mut kept) = still
                && listed_running(&runs, &record.run_id)
            {
                kept.timed_out = true;
                let _ = folder::save(&root, &kept);
                crate::local_agents::stop_run(&runs, &record.run_id);
            }
        });
    drop(spawned);
}

/// One of the person's variables by name, as text: none when it is unset or not UTF-8.
fn read_var(name: &'static str) -> Option<(String, String)> {
    let value = desk_env::named(name)?.into_string().ok()?;
    Some((name.to_owned(), value))
}

pub(crate) fn is_app_id(id: &str) -> bool {
    id.len() <= 128
        && id.split('.').count() >= 2
        && id.split('.').all(|part| {
            part.starts_with(|c: char| c.is_ascii_lowercase())
                && part
                    .chars()
                    .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
        })
}
