//! computer.verbs and computer.do (ADR 0475): what a spoken line can do in another app, a typed
//! line to Eris can do too. A verb goes down its app's connector ladder as hands-free sends it
//! (desk-handsfree's `climb`), scored in the same lessons; for an agent its tier decides the
//! card: `now` waits for nothing when the app has an allowance or for Eris's own level (ADR 0974),
//! `confirm` and `code` for a card at every call, which says what the verb may cost. The ladder climbs behind a guard of its own, which
//! lets an act through only to the approved app, under the desk's one stop flag; it waits for the
//! person's hands as any act does, and borrows them on a card while they work (ADR 0830, ADR 0899).

use std::sync::Arc;

use desk_bridge::{
    ApprovalAction, BridgeError, ComputerActivityData, ComputerActivityState, ComputerDoParams,
    ComputerDoResult, ComputerVerb, ComputerVerbsParams, ComputerVerbsResult, ErrorCode,
    Permission,
};
use desk_computer::apps::{App, AppOp};
use desk_computer::{Action, Computer, HandsState};
use desk_handsfree::{End, climb};
use desk_spoken::{Resolution, Risk, Tier};

use super::act::Reach;
use super::acting::{OWN, is_desk};
use super::behind::{BORROW, Takes};
use super::ladders::{self, only_to};
use super::outcome::Watch;
use super::runs::{Ended, method_name, told};
use super::times::Timer;
use super::{act_words, doors, frontmost, label, map, risk};
use crate::agents::agent_of;
use crate::approvals::{Action as Approval, Asks};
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

/// What a verb may cost, by its name (ADR 0896): one that asks for the code leaves the computer or
/// cannot be undone, whatever it is called.
fn cost(verb: &str, tier: Tier) -> Option<Risk> {
    let named = Risk::named(&verb.replace(['.', '-', '_'], " "));
    match tier {
        Tier::Now => None,
        Tier::Confirm => named,
        Tier::Code => named.or(Some(Risk::Send)),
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
        self.may_act(caller, &scope, bundle.as_deref())?;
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
        // The person reads it in the desk's language, the agent and the log by the verb's name.
        let (banner, card) =
            act_words::verb(self.eris_language(), verb, params.about.as_deref(), &app);
        if let Some(acting) = &acting {
            // What a ladder does in its app is a press or keys, whichever path works; keys go to a
            // dialog of the system that is up instead.
            let presses = [Action::Text(String::new())];
            let apps = [Some(&app), None];
            let closed = doors::closed(computer.as_ref(), &Reach::Frontmost, apps, &presses);
            let refused = if is_desk(app.pid) {
                Some(error(ErrorCode::PermissionDenied, OWN.to_owned()))
            } else if self.computer_stopped() {
                let stopped = "computer use is stopped".to_owned();
                Some(error(ErrorCode::Cancelled, stopped))
            } else if let Err(elsewhere) = self.only_app(computer.as_ref(), app.pid) {
                Some(elsewhere)
            } else {
                closed.map(|why| error(ErrorCode::PermissionDenied, why.to_owned()))
            };
            if let Some(refused) = refused {
                self.act_ended(acting, &Ended::of(&summary, &label), Err(&refused));
                return Err(refused);
            }
            // A verb that runs at once when said is small when typed (ADR 0974).
            let small = ladder.tier == Tier::Now && self.does_small(acting);
            let borrows = self.borrows(&control, &acting.agent, Takes::Hands, small);
            let borrowing = format!("{BORROW}: {card}");
            let typed = params.about.as_deref().and_then(act_words::whole);
            let approval = Approval::Computer {
                method,
                app: bundle.as_deref(),
                name: Some(app.name.as_str()),
                label: &label,
                summary: if borrows { &borrowing } else { &card },
                detail: typed.as_deref(),
                risk: cost(verb, ladder.tier).map(risk::bridge),
                asks: match borrows || ladder.tier != Tier::Now {
                    _ if small => Asks::Small,
                    true => Asks::Each,
                    false => Asks::App,
                },
            };
            self.approve_act(acting, &scope, approval)?;
            if borrows {
                self.lend_to(&acting.agent);
            }
        }
        let agent = acting.as_ref().and_then(|a| agent_of(&a.agent));
        let run_id = acting.as_ref().and_then(|a| a.run.clone());
        let tell = |state| {
            let (action, name) = (Some(banner.as_str()), Some(app.name.as_str()));
            self.activity(ComputerActivityData {
                agent: agent.map(str::to_owned),
                action: action.map(str::to_owned),
                app: name.map(str::to_owned),
                run_id: run_id.clone(),
                ..told(state, caller)
            });
        };
        if acting.is_some() {
            // Which of its paths works is not known yet (ADR 0925): the light goes to the app's
            // window, and nothing waits for it (ADR 0970).
            control.begins_at(None, false);
            self.computer.travel.follows(&control, None, app.pid);
        }
        tell(ComputerActivityState::Acting);
        self.computer.after.goes(acting.is_some());
        let climbing = control.guarded(only_to(Arc::clone(&computer), app.pid));
        // Bringing the app forward takes the keys from the person: that waits for their hands too.
        let watch = |hands| {
            tell(match hands {
                HandsState::Waiting => ComputerActivityState::Waiting,
                HandsState::Back => ComputerActivityState::Acting,
            });
            Ok(())
        };
        let ready = climbing.wait_for_hands(&summary, &watch);
        let timer = Timer::start();
        let forward = ready.and_then(|()| {
            if app.active {
                return Ok(());
            }
            let activate = Action::App {
                pid: app.pid,
                op: AppOp::Activate,
            };
            climbing.act(activate).map(drop)
        });
        // Coming forward is not what the verb did.
        let watched = acting
            .as_ref()
            .filter(|_| forward.is_ok())
            .map(|_| Watch::app(computer.as_ref(), app.pid, verb == "save"));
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
            Err(failed) if failed.code == ErrorCode::Cancelled => (End::Stopped, None),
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
        let came_to = watched
            .filter(|_| matches!(outcome, Ok(true)))
            .and_then(|watched| watched.end(computer.as_ref(), false));
        let ms = timer.ms();
        self.computer.times.add(method_name(method), ms);
        if let Some(acting) = &acting {
            self.acted(acting, &control, &[], Some(&app));
            let ended = match &outcome {
                Ok(true) => Ok(()),
                Ok(false) => Err(error(ErrorCode::Internal, "no path worked".to_owned())),
                Err(failed) => Err(failed.clone()),
            };
            let told = Ended {
                outcome: came_to.as_ref(),
                ms: Some(ms),
                ..Ended::of(&summary, &label)
            };
            self.act_ended(acting, &told, ended.as_ref().map(drop));
            self.went(Some(&app), ended.as_ref().map(|()| came_to.as_ref()));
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
            outcome: came_to.as_ref().map(|came_to| came_to.seen),
            note: came_to.and_then(|came_to| came_to.note),
        })
    }
}
