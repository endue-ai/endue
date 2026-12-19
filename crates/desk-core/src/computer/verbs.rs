//! computer.verbs and computer.do (ADR 0475): what a spoken line can do in another app, a typed
//! line to Eris can do too. A verb goes down its app's connector ladder as hands-free sends it
//! (desk-handsfree's `climb`), scored in the same lessons; for an agent its tier decides the
//! card: `now` waits for nothing when the app has an allowance, `confirm` and `code` for a card at
//! every call. The ladder climbs with a control of its own, whose guard lets an act through only
//! to the approved app, under the desk's one stop flag.

use std::sync::Arc;

use desk_bridge::{
    ApprovalAction, BridgeError, ComputerActivityData, ComputerActivityState, ComputerDoParams,
    ComputerDoResult, ComputerVerb, ComputerVerbsParams, ComputerVerbsResult, ErrorCode,
    Permission,
};
use desk_computer::apps::{App, AppOp};
use desk_computer::{Action, Computer, Control};
use desk_handsfree::{End, climb};
use desk_spoken::{Resolution, Tier};

use super::ladders::{self, only_to};
use super::runs::told;
use super::{frontmost, label, map};
use crate::agents::agent_of;
use crate::approvals::Action as Approval;
use crate::handler::{Answer, Core, error, json, sys_error};
use crate::perm::Target;

/// The app a verb is for: the running app with this bundle id, or the app in front.
fn app_for(computer: &dyn Computer, bundle: Option<&str>) -> Result<Option<App>, BridgeError> {
    match bundle {
        Some(id) => {
            let apps = computer.apps().map_err(sys_error)?;
            Ok(apps
                .into_iter()
                .find(|a| a.bundle_id.as_deref() == Some(id)))
        }
        None => frontmost(computer),
    }
}

impl Core {
    pub(crate) fn computer_verbs(&self, caller: &str, params: ComputerVerbsParams) -> Answer {
        let computer = self.computer.computer()?;
        let app = app_for(computer.as_ref(), params.app.as_deref())?;
        let bundle = params
            .app
            .clone()
            .or_else(|| app.as_ref().and_then(|a| a.bundle_id.clone()));
        let scope = Permission::ComputerSee(params.scope);
        self.check(caller, &scope, &Target::App(bundle.as_deref()))?;
        let verbs = self
            .verb_connectors()?
            .verbs(bundle.as_deref())
            .into_iter()
            .map(|(verb, ladder)| ComputerVerb {
                tier: ladders::tier(ladder.tier),
                about: ladders::about(&ladder),
                paths: ladder.paths.iter().map(ladders::kind).collect(),
                verb,
            })
            .collect();
        json(ComputerVerbsResult {
            app: app.map(map::app),
            verbs,
        })
    }

    pub(crate) fn computer_do(&self, caller: &str, params: ComputerDoParams) -> Answer {
        let control = self.computer.control()?;
        let computer = Arc::clone(control.computer());
        let Some(app) = app_for(computer.as_ref(), params.app.as_deref())? else {
            let missing = match &params.app {
                Some(id) => format!("{id} is not running: open it first"),
                None => "no app is in front".to_owned(),
            };
            return Err(error(ErrorCode::NotFound, missing));
        };
        let bundle = app.bundle_id.clone();
        let scope = Permission::ComputerControl(params.scope.clone());
        let target = Target::App(bundle.as_deref());
        if agent_of(caller).is_some() {
            self.check_approval_scope(caller, &scope, &target)?;
        } else {
            self.check(caller, &scope, &target)?;
        }
        let verb = params.verb.as_str();
        let ladder = match self.verb_connectors()?.resolve(bundle.as_deref(), verb) {
            Resolution::Ladder(ladder) => ladder,
            Resolution::Eris => {
                let none = format!(
                    "{} has no verb `{verb}`: endue.computer.verbs lists the ones it has",
                    app.name
                );
                return Err(error(ErrorCode::NotFound, none));
            }
        };
        if params.about.is_none() && ladder.clone().about(None).paths.is_empty() {
            let wants = format!("`{verb}` needs what it is about: give `about`");
            return Err(error(ErrorCode::InvalidParams, wants));
        }
        let invocation = params.invocation_id.as_deref();
        let method = ApprovalAction::ComputerDo;
        let acting = self.acting(caller, method, invocation, bundle.as_deref(), None)?;
        let summary = match &params.about {
            Some(about) => format!("{verb} in {}: {about}", app.name),
            None => format!("{verb} in {}", app.name),
        };
        let label = label(Some(&app));
        if let Some(acting) = &acting {
            // A pid below 0 is no process's, the desk's least of all.
            let refused = if u32::try_from(app.pid).is_ok_and(|pid| pid == std::process::id()) {
                let own = "an agent may not operate the desk itself: its cards and settings are the person's";
                Some(error(ErrorCode::PermissionDenied, own.to_owned()))
            } else if self.computer_stopped() {
                Some(error(
                    ErrorCode::Cancelled,
                    "computer use is stopped".to_owned(),
                ))
            } else {
                None
            };
            if let Some(refused) = refused {
                self.act_ended(acting, &summary, &label, Err(&refused));
                return Err(refused);
            }
            let approval = Approval::Computer {
                method,
                app: bundle.as_deref(),
                name: Some(app.name.as_str()),
                label: &label,
                summary: &summary,
                each: ladder.tier != Tier::Now,
            };
            self.approve_act(acting, &scope, approval)?;
        }
        let agent = acting.as_ref().and_then(|a| agent_of(&a.agent));
        let run_id = acting.as_ref().and_then(|a| a.run.clone());
        let tell = |state| {
            let (action, name) = (Some(summary.as_str()), Some(app.name.as_str()));
            self.activity(ComputerActivityData {
                agent: agent.map(str::to_owned),
                action: action.map(str::to_owned),
                app: name.map(str::to_owned),
                run_id: run_id.clone(),
                ..told(state, caller)
            });
        };
        tell(ComputerActivityState::Acting);
        let climbing = Control::new(
            Arc::clone(&computer),
            only_to(Arc::clone(&computer), app.pid),
        )
        .with_stop(self.computer.stop_flag().clone());
        let forward = if app.active {
            Ok(())
        } else {
            let activate = Action::App {
                pid: app.pid,
                op: AppOp::Activate,
            };
            climbing.act(activate).map(drop).map_err(sys_error)
        };
        let lessons = self.path_lessons();
        let (end, path) = match forward {
            Ok(()) => {
                let about = params.about.as_deref();
                climb(
                    &climbing,
                    lessons.as_ref(),
                    bundle.as_deref(),
                    verb,
                    ladder,
                    about,
                )
            }
            Err(failed) => (End::Failed(failed.message), None),
        };
        let outcome = match end {
            End::Done => Ok(true),
            End::Stopped => Err(error(
                ErrorCode::Cancelled,
                "computer use is stopped".to_owned(),
            )),
            End::Eris | End::NotFound(_) | End::Failed(_) => Ok(false),
        };
        tell(match outcome {
            Ok(true) => ComputerActivityState::Done,
            _ => ComputerActivityState::Failed,
        });
        if let Some(acting) = &acting {
            let ended = match &outcome {
                Ok(true) => Ok(()),
                Ok(false) => Err(error(ErrorCode::NotFound, "no path worked".to_owned())),
                Err(failed) => Err(failed.clone()),
            };
            self.act_ended(acting, &summary, &label, ended.as_ref().map(drop));
        }
        let done = outcome?;
        let summary = if done {
            summary
        } else {
            format!("{summary}: no path worked; look at the app and act on what it shows")
        };
        json(ComputerDoResult {
            done,
            path: path.and_then(ladders::learned),
            summary,
            app: Some(map::app(app)),
            run_id,
        })
    }
}
