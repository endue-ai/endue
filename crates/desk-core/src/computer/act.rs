//! The pipeline of every act (ADR 0123). It finds the app the act reaches, checks the caller's
//! `computer:control` and the scope's apps against it, and works out whose act it is (`acting`). An
//! agent's act is said in words with the control it is aimed at (`aim`, `act_words`), held for the
//! person's approval (`hold`, ADR 0078; "Allow for this task" covers the same app until the turn
//! ends, and a step of a plan the person approved needs none, ADR 0885), and run (`running`).

use std::sync::Arc;

use desk_bridge::{
    ApprovalAction, BridgeError, ComputerControlPermission, ComputerCosts, ComputerDone,
    ComputerSeen, Permission,
};
use desk_computer::{Action, Done, Point};

use super::act_words::{Said, Where};
use super::aim::Aim;
use super::behind::{Takes, is_behind};
use super::hold::Held;
use super::label;
use super::reach::reach;
use super::running::Running;
use super::runs::Ended;
use crate::handler::{Answer, Core, json};

/// How to find the app an act reaches.
pub(crate) enum Reach {
    /// The app under the pointer at this point (the mouse).
    Point(Point),
    /// A drag: the app it starts on, and the one it ends on.
    Drag(Point, Point),
    /// The frontmost app (the keyboard, and a scroll where the pointer is).
    Frontmost,
    /// The frontmost window at the live pointer (a scroll without coordinates).
    Pointer,
    /// A running app by pid.
    Pid(i32),
    /// An app by bundle id, running or not.
    Bundle(String),
    /// An app by bundle id and the name to show while it is not running (opening a document).
    Named(String, String),
    /// No app known before the act (launching by path).
    Unknown,
}

/// One act asked for over the bridge: its method, what it does (a keys call is several chords),
/// the app it reaches, the scope it carries and the invocation it serves.
pub(crate) struct Act {
    pub(crate) method: ApprovalAction,
    pub(crate) actions: Vec<Action>,
    pub(crate) reach: Reach,
    pub(crate) scope: ComputerControlPermission,
    pub(crate) invocation: Option<String>,
    /// The control the caller saw where it acts (ADR 0897): another one there now is refused.
    pub(crate) seen: Option<ComputerSeen>,
    /// What the caller says it may cost, where no word on the screen does (ADR 0896).
    pub(crate) costs: Option<ComputerCosts>,
    /// Whether its text goes in by a paste (ADR 0899).
    pub(crate) paste: bool,
}

impl Act {
    pub(crate) fn new(
        method: ApprovalAction,
        actions: Vec<Action>,
        reach: Reach,
        scope: ComputerControlPermission,
        invocation: Option<String>,
    ) -> Self {
        Self {
            method,
            actions,
            reach,
            scope,
            invocation,
            seen: None,
            costs: None,
            paste: false,
        }
    }
}

impl Core {
    pub(crate) fn computer_act(&self, caller: &str, act: Act) -> Answer {
        json(self.act_through(caller, act)?.0)
    }

    /// Run `act` through the pipeline: what it did, and the last action's own answer.
    pub(crate) fn act_through(
        &self,
        caller: &str,
        act: Act,
    ) -> Result<(ComputerDone, Option<Done>), BridgeError> {
        let control = self.computer.control()?;
        let computer = Arc::clone(control.computer());
        let (app, end) = reach(computer.as_ref(), &act.reach)?;
        let behind = is_behind(computer.as_ref(), &act.reach, app.as_ref());
        let bundle = app.as_ref().and_then(|a| a.bundle_id.as_deref());
        let scope = Permission::ComputerControl(act.scope.clone());
        self.may_act(caller, &scope, bundle)?;
        let ends_on = end.as_ref().map(Option::as_ref);
        let end_bundle = ends_on.map(|app| app.and_then(|app| app.bundle_id.as_deref()));
        if let Some(end_bundle) = end_bundle {
            self.may_act(caller, &scope, end_bundle)?;
        }
        let invocation = act.invocation.as_deref();
        let acting = self.acting(caller, act.method, invocation, bundle, end_bundle)?;
        self.not_the_desk(acting.as_ref(), &act, app.as_ref(), ends_on.flatten())?;
        let spans = end_bundle.is_some_and(|end| end.is_none() || end != bundle);
        let mut named = label(app.as_ref());
        if spans {
            named = format!("{named} to {}", label(ends_on.flatten()));
        }
        let at = Where {
            app: app.as_ref(),
            end: ends_on
                .filter(|_| spans)
                .map(|app| app.map_or("the screen", |app| app.name.as_str())),
        };
        let words = |aim: &Aim| Said::of(self.eris_language(), &act.actions, aim, &at);
        let takes = self.takes(&control, acting.as_ref(), &act.actions);
        // An agent's act: what it is aimed at, the person's answer, and that both still stand.
        let (aim, said, planned) = match &acting {
            None => (Aim::default(), words(&Aim::default()), None),
            Some(acting) => {
                let held = Held {
                    caller,
                    act: &act,
                    acting,
                    scope: &scope,
                    app: app.as_ref(),
                    end: ends_on,
                    spans,
                    label: &named,
                };
                let aim = match held.aim(self, &control) {
                    Ok(aim) => aim,
                    Err(refused) => {
                        let said = words(&Aim::default());
                        self.act_ended(acting, &Ended::of(&said.summary, &named), Err(&refused));
                        self.went(app.as_ref(), Err(&refused));
                        return Err(refused);
                    }
                };
                let said = words(&aim);
                let planned = self.hold_act(&control, &held, (&aim, takes), &said)?;
                (aim, said, planned)
            }
        };
        // What only the pointer does has it now: lent by the person, or left by nobody there.
        let lent = (takes == Takes::Pointer).then(|| control.with_pointer());
        self.run_act(
            lent.as_ref().unwrap_or(&control),
            Running {
                caller,
                act,
                acting,
                app,
                end,
                label: named,
                aim,
                said,
                behind,
                planned,
                takes,
            },
        )
    }
}
