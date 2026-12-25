//! computer.* (ADR 0120, ADR 0123): the computer served through the desk-computer driver the app
//! injects (`Core::with_computer`). Reads need `computer:see` (`computer/read.rs`); acts need
//! `computer:control` (`computer/asked.rs`) and take one pipeline (`computer/act.rs`): the scope's
//! apps, an agent's allowlist and the person's approval, the banner's activity, the run with its
//! screenshots.
//! `computer.stop` raises the desk's one stop flag: running and queued acts end `cancelled` and new
//! ones are refused until the person resumes. Without a driver every call is `unsupported`.
//! computer.apps.hide asks for no card, as showing the app again undoes it; computer.volumes.* and
//! computer.trash.empty are `computer/volumes.rs` (ADR 0662).

use std::path::PathBuf;
use std::sync::Arc;

use desk_bridge::{
    ApprovalAction, BridgeError, BridgeRequest, ComputerActivityState, ComputerAppParams,
    ComputerStopParams, ComputerStopResult, ErrorCode, Permission, RequestId,
};
use desk_computer::apps::{AppOp, Launch};
use desk_computer::{Action, Computer};

use crate::agents::agent_of;
use crate::computer::map;
use crate::computer::{Act, Reach, told};
use crate::handler::{Answer, Core, error, json};
use crate::paths::glob_match;
use crate::perm::Target;

/// Who the stop key and the app call as.
const CORE: &str = "core";

impl Core {
    /// Serve computer.* through `computer`: the OS driver in the app, the fake in tests.
    pub fn with_computer(self, computer: Arc<dyn Computer>) -> Self {
        self.computer.serve(computer);
        self
    }

    /// Keep a screenshot after every act of an agent in `dir` (ADR 0123).
    pub fn with_computer_shots(self, dir: PathBuf) -> Self {
        self.computer.keep_shots(dir);
        self
    }

    /// `with_computer` and `with_computer_shots` on a shared core, before apps install.
    pub fn serve_computer(&self, computer: Arc<dyn Computer>, shots: Option<PathBuf>) {
        self.computer.serve(computer);
        if let Some(dir) = shots {
            self.computer.keep_shots(dir);
        }
    }

    /// The person's emergency stop (the global stop key): what runs and waits ends `cancelled`, and
    /// nothing acts until they resume. Answers whether it was raised just now.
    pub fn stop_computer(&self) -> bool {
        let flag = self.computer.stop_flag();
        let was = flag.is_raised();
        flag.raise();
        if !was {
            self.clear_computer_approvals();
            self.activity(told(ComputerActivityState::Stopped, CORE));
        }
        !was
    }

    /// The person lets agents use the computer again after a stop (the banner's Resume).
    pub fn resume_computer(&self) {
        let flag = self.computer.stop_flag();
        if flag.is_raised() {
            flag.clear();
            self.activity(told(ComputerActivityState::Resumed, CORE));
        }
    }

    /// Whether the stop is raised.
    pub fn computer_stopped(&self) -> bool {
        self.computer.stop_flag().is_raised()
    }

    /// Every computer.* request: its id and its answer.
    pub(crate) fn computer_call(
        &self,
        caller: &str,
        request: BridgeRequest,
    ) -> (RequestId, Answer) {
        use BridgeRequest as R;
        match request {
            R::ComputerPermissionsStatus(r) => (r.id, self.computer_status(caller, r.params)),
            R::ComputerPermissionsRequest(r) => (r.id, self.computer_request(caller, r.params)),
            R::ComputerPermissionsOpen(r) => (r.id, self.computer_open(caller, r.params)),
            R::ComputerScreenshot(r) => (r.id, self.computer_screenshot(caller, r.params)),
            R::ComputerWindows(r) => (r.id, self.computer_windows(caller, r.params)),
            R::ComputerAppsList(r) => (r.id, self.computer_apps(caller, r.params)),
            R::ComputerAppsUsage(r) => (r.id, self.computer_usage(caller, r.params)),
            R::ComputerAxTree(r) => (r.id, self.computer_tree(caller, r.params)),
            R::ComputerAxFind(r) => (r.id, self.computer_find(caller, r.params)),
            R::ComputerPoint(r) => (r.id, self.computer_point(caller, r.params)),
            R::ComputerPointClear(r) => (r.id, self.computer_point_clear(caller, r.params)),
            R::ComputerStop(r) => (r.id, self.computer_stop(caller, r.params)),
            R::ComputerScreenText(r) => (r.id, self.computer_screen_text(caller, r.params)),
            R::ComputerPage(r) => (r.id, self.computer_page(caller, r.params)),
            R::ComputerAppsInstalled(r) => (r.id, self.computer_installed(caller, r.params)),
            R::ComputerAppsIcons(r) => (r.id, self.computer_icons(caller, r.params)),
            R::ComputerOnly(r) => (r.id, self.computer_only(caller, r.params)),
            R::ComputerCheck(r) => (r.id, self.computer_check(caller, r.params)),
            R::ComputerChoose(r) => (r.id, self.computer_choose(caller, r.params)),
            R::ComputerVerbs(r) => (r.id, self.computer_verbs(caller, r.params)),
            R::ComputerDo(r) => (r.id, self.computer_do(caller, r.params)),
            R::ComputerWindowsAct(r) => (r.id, self.computer_window_act(caller, r.params)),
            R::ComputerPlan(r) => (r.id, self.computer_plan(caller, r.params)),
            R::ComputerFilesOpen(r) => (r.id, self.computer_files_open(caller, r.params)),
            R::ComputerPagesOpen(r) => (r.id, self.computer_pages_open(caller, r.params)),
            R::ComputerAppsActivate(r) => {
                let p = r.params;
                (r.id, self.app_act(caller, p, AppOp::Activate))
            }
            R::ComputerAppsQuit(r) => (r.id, self.computer_quit(caller, r.params)),
            R::ComputerAppsHide(r) => {
                let p = r.params;
                (r.id, self.app_act(caller, p, AppOp::Hide))
            }
            R::ComputerVolumesList(r) => (r.id, self.computer_volumes(caller, r.params)),
            R::ComputerReplaysList(r) => (r.id, self.replays_list(caller, r.params)),
            R::ComputerReplaysGet(r) => (r.id, self.replays_get(caller, r.params)),
            R::ComputerReplaysFrame(r) => (r.id, self.replays_frame(caller, r.params)),
            R::ComputerReplaysExport(r) => (r.id, self.replays_export(caller, r.params)),
            R::ComputerReplaysForget(r) => (r.id, self.replays_forget(caller, r.params)),
            R::ComputerVolumesEject(r) => (r.id, self.computer_eject(caller, r.params)),
            R::ComputerTrashEmpty(r) => (r.id, self.computer_trash(caller, r.params)),
            other => self.computer_input(caller, other),
        }
    }

    /// ADR 0694: an app computer use starts runs as the person, so it must be one no agent behind
    /// the call could have put in place. Refused when the caller, or the agent whose invocation it
    /// serves, holds `fs:write` reaching the bundle named or the folders launches start apps from.
    pub(crate) fn launch_unwritten(
        &self,
        caller: &str,
        invocation: Option<&str>,
        launch: &Launch,
    ) -> Result<(), BridgeError> {
        let mut probes: Vec<String> = desk_computer::apps::launch_folders(self.home())
            .iter()
            .map(|folder| folder.join("app").to_string_lossy().into_owned())
            .collect();
        if let Launch::Path(path) = launch {
            probes.push(path.trim_end_matches('/').to_owned());
        }
        let mut callers = vec![caller.to_owned()];
        if agent_of(caller).is_none()
            && let Some(id) = invocation
            && let Ok(Some(agent)) = self.cmd_agent(caller, id, None)
        {
            callers.push(agent.caller);
        }
        for who in &callers {
            let grants = self.permissions().grants(who);
            let writable: Vec<String> = grants
                .iter()
                .filter_map(|grant| match &grant.permission {
                    Permission::FsWrite(scope) => Some(self.absolute(&scope.paths)),
                    _ => None,
                })
                .flatten()
                .collect();
            let reached = probes
                .iter()
                .find(|probe| writable.iter().any(|w| glob_match(w, probe)));
            if let Some(reached) = reached {
                return Err(error(
                    ErrorCode::PermissionDenied,
                    format!(
                        "{who} may write {reached}, where the app would come from: computer use \
                         starts only apps no agent behind the call could have put in place"
                    ),
                ));
            }
        }
        Ok(())
    }

    pub(crate) fn app_act(&self, caller: &str, p: ComputerAppParams, op: AppOp) -> Answer {
        let pid = map::pid(p.pid)?;
        // A hide asks for no card (ADR 0662), so it borrows activate's action, its undoing.
        let method = match op {
            AppOp::Activate | AppOp::Hide => ApprovalAction::ComputerAppsActivate,
            AppOp::Quit | AppOp::ForceQuit => ApprovalAction::ComputerAppsQuit,
        };
        let actions = vec![Action::App { pid, op }];
        let act = Act::new(method, actions, Reach::Pid(pid), p.scope, p.invocation_id);
        self.computer_act(caller, act)
    }

    /// computer.stop: raise the stop, or lower it again (`resume`), which an agent may not.
    fn computer_stop(&self, caller: &str, params: ComputerStopParams) -> Answer {
        self.computer.control()?;
        let resume = params.resume == Some(true);
        let scope = Permission::ComputerControl(params.scope);
        self.check(caller, &scope, &Target::None)?;
        let flag = self.computer.stop_flag();
        if resume {
            if agent_of(caller).is_some() {
                let only = "only the person resumes computer use after a stop";
                return Err(crate::handler::denied(crate::perm::Denied {
                    permission: scope,
                    reason: only.to_owned(),
                }));
            }
            if flag.is_raised() {
                flag.clear();
                self.activity(told(ComputerActivityState::Resumed, caller));
            }
        } else if !flag.is_raised() {
            flag.raise();
            self.clear_computer_approvals();
            self.activity(told(ComputerActivityState::Stopped, caller));
        }
        json(ComputerStopResult {
            stopped: flag.is_raised(),
        })
    }
}
