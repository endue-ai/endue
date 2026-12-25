//! How an agent's act waits (ADR 0078, ADR 0896): what stays the person's is refused before anyone
//! is asked; then the act is held on a card that names the control it reaches, unless a plan the
//! person approved holds it (ADR 0885), it is harmless, or it is small and Eris's (`small`, ADR
//! 0974); and once they answered, the app, the
//! window and the control it was for must still be there (ADR 0897), or nothing is sent.

use desk_bridge::{ApprovalAction, BridgeError, ErrorCode, Permission};
use desk_computer::apps::{App, AppOp};
use desk_computer::{Action, Computer, Control};

use super::act::Act;
use super::act_words::Said;
use super::acting::Acting;
use super::aim::Aim;
use super::asker::Asker;
use super::behind::{BORROW, Takes};
use super::reach::{identity, reach};
use super::runs::Ended;
use super::small::{closes, drops};
use super::{doors, phone, risk};
use crate::approvals::{Action as Approval, Asks};
use crate::handler::{Core, error};

/// An act on its way: what the pipeline found of it.
pub(super) struct Held<'a> {
    pub(super) caller: &'a str,
    pub(super) act: &'a Act,
    pub(super) acting: &'a Acting,
    pub(super) scope: &'a Permission,
    pub(super) app: Option<&'a App>,
    /// The app a drag ends on, if any app is there.
    pub(super) end: Option<Option<&'a App>>,
    /// Whether it starts in one app and ends in another.
    pub(super) spans: bool,
    pub(super) label: &'a str,
}

/// A hide is undone by showing the app again (ADR 0662), and a move and a scroll change nothing: no
/// card.
fn harmless(act: &Act) -> bool {
    let hide = |action: &Action| {
        matches!(
            action,
            Action::App {
                op: AppOp::Hide,
                ..
            }
        )
    };
    (!act.actions.is_empty() && act.actions.iter().all(hide))
        || matches!(
            act.method,
            ApprovalAction::ComputerInputMove | ApprovalAction::ComputerInputScroll
        )
}

impl Held<'_> {
    fn pid(&self) -> Option<i32> {
        self.app.map(|app| app.pid)
    }

    /// What the act is aimed at as the screen is now.
    fn look(&self, computer: &dyn Computer) -> Result<Aim, BridgeError> {
        Aim::of(computer, &self.act.reach, &self.act.actions, self.pid())
    }

    /// `aim` with what stands round its control, for what the act costs.
    fn asking(&self, computer: &dyn Computer, aim: Aim) -> Aim {
        aim.asking(computer, self.act.actions.first(), self.pid())
    }

    /// What the act is aimed at, or why no one is asked for it: the stop, what stays the person's
    /// (`doors`), an act that did nothing before (`tries`), a place, a window or a field that is
    /// not what the agent saw (`as_seen`), an element that changed, or another control where the
    /// caller saw its own.
    pub(super) fn aim(&self, core: &Core, control: &Control) -> Result<Aim, BridgeError> {
        let computer = control.computer().as_ref();
        if core.computer_stopped() {
            let stopped = "computer use is stopped".to_owned();
            return Err(error(ErrorCode::Cancelled, stopped));
        }
        core.goes_on(self.acting)?;
        core.only_act(computer, self.act)?;
        let apps = [self.app, self.end.flatten()];
        let (reach, actions) = (&self.act.reach, &self.act.actions);
        let why = doors::closed(computer, reach, apps, actions)
            .or_else(|| phone::closed(computer, reach, apps, actions));
        if let Some(why) = why {
            return Err(error(ErrorCode::PermissionDenied, why.to_owned()));
        }
        let now = core.clock.now();
        core.computer
            .tries
            .may(self.acting, &self.act.actions, now)?;
        core.as_seen(control, &Asker::of(self.acting), self.act)?;
        let aim = self.look(computer)?;
        if let Some(seen) = &self.act.seen {
            aim.seen(seen)?;
        }
        Ok(self.asking(computer, aim))
    }

    /// Whether the app, the window and the control are still those the person answered for, and,
    /// when they were `asked`, whether the screen still shows what the agent saw: the card may
    /// have waited long.
    fn still(
        &self,
        core: &Core,
        control: &Control,
        (aim, asked): (&Aim, bool),
        epoch: u64,
    ) -> Result<(), BridgeError> {
        let computer = control.computer().as_ref();
        if let Some(invocation) = &self.act.invocation {
            core.cmd_agent(self.caller, invocation, None)?;
        }
        let (now, to) = reach(computer, &self.act.reach)?;
        let ends = |to: Option<Option<&App>>| to.map(|app| identity(app).map(owned));
        if epoch != core.approvals().apps.generation()
            || identity(now.as_ref()) != identity(self.app)
            || ends(to.as_ref().map(Option::as_ref)) != ends(self.end)
        {
            let changed = "the app or computer approval changed before input".to_owned();
            return Err(error(ErrorCode::Cancelled, changed));
        }
        core.only_act(computer, self.act)?;
        let now = self.look(computer)?;
        aim.still(&now)?;
        if asked {
            aim.asks_still(&self.asking(computer, now))?;
            core.as_seen(control, &Asker::of(self.acting), self.act)?;
        }
        Ok(())
    }
}

impl Core {
    /// Hold the act for the person and look again once they answered: the request of the plan it is
    /// steps of, if it is, which ends when the act fails. The run ends with a refusal.
    pub(super) fn hold_act(
        &self,
        control: &Control,
        held: &Held<'_>,
        (aim, takes): (&Aim, Takes),
        said: &Said,
    ) -> Result<Option<String>, BridgeError> {
        let Held {
            act, acting, app, ..
        } = *held;
        let epoch = self.approvals().apps.generation();
        let harmless = harmless(act);
        let cost = risk::of_act(act, app, aim);
        let small = self.small(acting, &act.actions, app, aim, cost)
            && held.end.is_none_or(|end| !held.spans || !drops(end));
        // While the person works, their hands are theirs: an act that would take them borrows them on
        // a card of its own, whatever the task allows (ADR 0830).
        let borrows = self.borrows(control, &acting.agent, takes, small);
        let planned = if borrows || harmless || held.spans {
            None
        } else {
            self.planned(acting, app, &act.actions, cost)
        };
        let asked = (borrows || !harmless) && planned.is_none();
        if asked {
            let borrowing = format!("{BORROW}: {}", said.card);
            let approval = Approval::Computer {
                method: act.method,
                app: app
                    .and_then(|app| app.bundle_id.as_deref())
                    .filter(|_| !held.spans),
                name: app.map(|app| app.name.as_str()),
                label: held.label,
                summary: if borrows { &borrowing } else { &said.card },
                detail: said.detail.as_deref(),
                risk: cost.map(risk::bridge),
                // What may cost, and closing a window: asked every time, as quit is.
                asks: match borrows || cost.is_some() || act.actions.iter().any(|a| closes(a, aim))
                {
                    _ if small && !borrows => Asks::Small,
                    true => Asks::Each,
                    false => Asks::App,
                },
            };
            self.approve_act(acting, held.scope, approval)?;
            if borrows {
                self.lend_to(&acting.agent);
            }
        }
        if let Err(changed) = held.still(self, control, (aim, asked), epoch) {
            self.broken(acting, planned.as_deref());
            let ended = Ended::of(&said.summary, held.label);
            self.act_ended(acting, &ended, Err(&changed));
            self.went(app, Err(&changed));
            return Err(changed);
        }
        Ok(planned)
    }
}

fn owned((pid, bundle): (i32, Option<&str>)) -> (i32, Option<String>) {
    (pid, bundle.map(str::to_owned))
}
