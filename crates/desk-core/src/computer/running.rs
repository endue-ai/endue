//! An act the pipeline let through, run (ADR 0123): the banner's activity, the replay's picture before it
//! (ADR 0831), taken while its app is read, her light (ADR 0925), which nothing waits for (ADR 0978), the
//! look at the app, the window and the control just before its input and after every wait for the person's
//! hands (ADR 0784, ADR 0897), what it changed, how long it took (ADR 0900) and, for an agent's act, its
//! step on the runs board and on the turn's trail. The pictures after it are taken once it is answered
//! (`after`, ADR 0979).

use std::cell::RefCell;

use desk_bridge::{
    BridgeError, ComputerActivityData, ComputerActivityState, ComputerDone, ErrorCode,
};
use desk_computer::apps::App;
use desk_computer::{Action, Computer, Control, Done, HandsState, Point};

use super::act::Act;
use super::act_words::{Said, Where};
use super::acting::Acting;
use super::aim::Aim;
use super::asker::Asker;
use super::behind::{Takes, clicks};
use super::outcome::{Outcome, Watch, show};
use super::pointer::Home;
use super::reach::still;
use super::replay::Pending;
use super::runs::{Ended, method_name, told};
use super::shown::Face;
use super::times::Timer;
use super::{light, map, risk, run, trail};
use crate::agents::agent_of;
use crate::handler::{Core, error};

/// An act about to run: what the pipeline found of it, and what the person was told of it.
pub(super) struct Running<'a> {
    pub(super) caller: &'a str,
    pub(super) act: Act,
    /// Whose it is, when it is an agent's.
    pub(super) acting: Option<Acting>,
    pub(super) app: Option<App>,
    /// The app a drag ends on, if any app is there.
    pub(super) end: Option<Option<App>>,
    /// How the log names the app or the two apps.
    pub(super) label: String,
    pub(super) aim: Aim,
    pub(super) said: Said,
    /// Whether its app is not the one in front.
    pub(super) behind: bool,
    /// The request of the plan it is steps of (ADR 0885).
    pub(super) planned: Option<String>,
    /// What it takes from the person (ADR 1015).
    pub(super) takes: Takes,
}

/// Whether what `action` types may move the keys to another field, or send and clear this one.
fn moves_on(action: &Action) -> bool {
    matches!(action, Action::Text(text) if text.contains(['\n', '\r', '\t']))
}

impl Running<'_> {
    fn pid(&self) -> Option<i32> {
        self.app.as_ref().map(|app| app.pid).filter(|pid| *pid > 0)
    }

    fn name(&self) -> Option<&str> {
        self.app.as_ref().map(|app| app.name.as_str())
    }

    /// What `action` is aimed at as the screen is now, once its app is still the one allowed. An act
    /// that is no agent's is held to its app alone.
    fn look(&self, computer: &dyn Computer, action: &Action) -> Result<Aim, BridgeError> {
        still(computer, &self.act.reach, (&self.app, &self.end))?;
        if self.acting.is_none() {
            return Ok(Aim::default());
        }
        let one = std::slice::from_ref(action);
        Aim::of(computer, &self.act.reach, one, self.pid())
    }

    /// Where an agent's `action`, aimed at `aim`, has its light (ADR 0925).
    fn place(&self, control: &Control, action: Option<&Action>, aim: &Aim) -> Option<Point> {
        let computer = control.computer().as_ref();
        let was = control.place().hand;
        action.and_then(|action| light::place(computer, action, (aim, self.pid()), was))
    }

    /// An agent's `action` goes to `aim`: its light sets off there (ADR 0953).
    fn sets_off(&self, control: &Control, action: Option<&Action>, aim: &Aim) {
        if self.acting.is_some() {
            let presses = action.is_some_and(light::presses);
            control.begins_at(self.place(control, action, aim), presses);
        }
    }

    /// What `action` is aimed at is at `aim` now, and its light with it.
    fn lights(&self, control: &Control, action: &Action, aim: &Aim) {
        if self.acting.is_some() {
            control.goes_to(self.place(control, Some(action), aim));
        }
    }

    /// What `action`, the act's `n`th, must still find when it is sent: what the person was shown
    /// for the first; for a later one what is there as it begins, which the ones before it made.
    fn before(&self, control: &Control, n: usize, action: &Action) -> Result<Aim, BridgeError> {
        let computer = control.computer().as_ref();
        let now = self.look(computer, action)?;
        if n == 0 {
            self.aim.still(&now)?;
            self.lights(control, action, &now);
        } else if self.acting.is_some() {
            self.told(computer, action, &now)?;
            self.sets_off(control, Some(action), &now);
        }
        Ok(if moves_on(action) {
            now.window_only()
        } else {
            now
        })
    }

    /// `cancelled` when `action`, which the ones before it led to `now`, costs more there than the
    /// person was told of the whole act: a Tab and then Return press a button no card named.
    fn told(&self, computer: &dyn Computer, action: &Action, now: &Aim) -> Result<(), BridgeError> {
        let app = self.app.as_ref();
        let told = risk::of_act(&self.act, app, &self.aim);
        let now = now.clone().asking(computer, Some(action), self.pid());
        match risk::of(std::slice::from_ref(action), app, &now) {
            Some(risk) if told.is_none_or(|told| risk < told) => {
                let at = Where { app, end: None };
                let what = Said::of(None, std::slice::from_ref(action), &now, &at).summary;
                let why = format!(
                    "{what} may {}, and the person was not asked: it and what follows were not \
                     sent; ask for it in a call of its own",
                    risk.name()
                );
                Err(error(ErrorCode::Cancelled, why))
            }
            _ => Ok(()),
        }
    }
}

impl Core {
    /// What there is before the act: the picture of the window it reaches, for the errand's replay
    /// (ADR 0831), and what its app shows. Both take the system a while, so at the same time.
    fn before_act(
        &self,
        computer: &dyn Computer,
        running: &Running<'_>,
        acting: &Acting,
    ) -> (Option<Pending>, Option<Watch>) {
        let (actions, pid) = (&running.act.actions, running.pid());
        let picture = || {
            let id = acting.turn.as_deref().or(acting.run.as_deref())?;
            let who = (id, agent_of(&acting.agent)?);
            self.replay_before(computer, who, &running.act.reach, pid)
        };
        std::thread::scope(|scope| {
            let pictures = scope.spawn(|| {
                let replay = picture();
                let taken = replay.as_ref().and_then(Pending::pictured);
                let face = pid.filter(|_| show(actions));
                let face = face.and_then(|pid| Face::of(computer, pid, taken));
                (replay, face)
            });
            let watched = Watch::begin(computer, actions, &running.aim, pid);
            let (replay, face) = pictures.join().unwrap_or_default();
            (replay, watched.map(|watched| watched.seen(face)))
        })
    }

    pub(super) fn run_act(
        &self,
        control: &Control,
        running: Running<'_>,
    ) -> Result<(ComputerDone, Option<Done>), BridgeError> {
        let computer = control.computer().as_ref();
        let acting = running.acting.as_ref();
        let agent = acting.and_then(|a| agent_of(&a.agent));
        let run_id = acting.and_then(|a| a.run.clone());
        let summary = running.said.summary.as_str();
        let tell = |state| {
            self.activity(ComputerActivityData {
                agent: agent.map(str::to_owned),
                action: Some(running.said.banner.clone()),
                app: running.name().map(str::to_owned),
                run_id: run_id.clone(),
                behind: running.behind.then_some(true),
                ..told(state, running.caller)
            });
        };
        let actions = &running.act.actions;
        running.sets_off(control, actions.first(), &running.aim);
        tell(ComputerActivityState::Acting);
        let trail = trail::Pending::of(acting, actions, &running.aim);
        let (mut replay, watched) = acting.map_or((None, None), |acting| {
            self.before_act(computer, &running, acting)
        });
        let takes = acting.filter(|_| running.takes != Takes::Nothing);
        let home = takes.and_then(|_| Home::of(control, actions));
        // What the act before this one left is still looked at (ADR 0979).
        self.computer.after.goes(acting.is_some());
        let timer = RefCell::new(Timer::start());
        // The person may have stopped her while the act waited (ADR 0976).
        let goes_on = || acting.map_or(Ok(()), |acting| self.goes_on(acting));
        let sent = control.sent_so_far();
        let mut events = 0;
        let mut unsure = false;
        let mut last: Option<Done> = None;
        for (n, action) in actions.iter().enumerate() {
            let aim = RefCell::new(Aim::default());
            // While the person's hands are on the computer its next input waits; it goes on only
            // into the app, the window and the control it was allowed for (ADR 0784, ADR 0897).
            let watch = |hands| {
                match hands {
                    HandsState::Waiting => timer.borrow_mut().pause(),
                    HandsState::Back => {
                        let now = goes_on().and_then(|()| running.look(computer, action));
                        // Before its first input the screen is still to be what the agent saw.
                        let seen = || match acting.filter(|_| control.sent_so_far() == sent) {
                            Some(acting) => self.as_seen(control, &Asker::of(acting), &running.act),
                            None => Ok(()),
                        };
                        // The person may have moved the window meanwhile.
                        now.inspect(|now| running.lights(control, action, now))
                            .and_then(|now| aim.borrow().still(&now))
                            .and_then(|()| seen())
                            .map_err(|e| desk_computer::Error::new(e.code, e.message))?;
                        timer.borrow_mut().resume();
                    }
                }
                tell(match hands {
                    HandsState::Waiting => ComputerActivityState::Waiting,
                    HandsState::Back => ComputerActivityState::Acting,
                });
                Ok(())
            };
            // Each step reaches the approved app or none runs: the person, or a step before, may
            // have brought another app to the front while the card waited.
            let before = goes_on().and_then(|()| running.before(control, n, action));
            let moved = before.and_then(|now| {
                *aim.borrow_mut() = now;
                match action {
                    Action::Text(text) if running.act.paste => {
                        self.paste_text(control, action.clone(), text, &watch)
                    }
                    _ => run(control, action.clone(), &watch),
                }
            });
            match moved {
                Ok(done) => {
                    events += u64::from(done.events);
                    unsure |= done.unsure;
                    last = Some(done);
                }
                Err(failed) => {
                    tell(ComputerActivityState::Failed);
                    let ended = Ended::of(summary, &running.label);
                    if let Some(pending) = replay.take() {
                        let said = (running.said.card.as_str(), running.name());
                        self.replay_after(pending, said, None, (&ended, Err(&failed)));
                    }
                    if let Some(acting) = acting {
                        self.broken(acting, running.planned.as_deref());
                        self.act_ended(acting, &ended, Err(&failed));
                        self.went(running.app.as_ref(), Err(&failed));
                    }
                    return Err(failed);
                }
            }
        }
        if acting.is_some() {
            // What it moved or opened takes the light along (ADR 0970).
            let travel = &self.computer.travel;
            travel.holds(control, actions.last(), last.as_ref());
        }
        tell(ComputerActivityState::Done);
        if let Some(home) = home {
            home.put_back(control);
        }
        let mut outcome = watched.and_then(|watched| watched.end(computer, unsure));
        if control.leaves_pointer() && clicks(actions) {
            outcome = outcome.map(Outcome::of_window);
        }
        let ms = timer.borrow().ms();
        self.computer.times.add(method_name(running.act.method), ms);
        let ended = Ended {
            outcome: outcome.as_ref(),
            ms: Some(ms),
            ..Ended::of(summary, &running.label)
        };
        if let Some(pending) = replay {
            let element = last.as_ref().and_then(|d| d.element.as_ref()?.frame);
            let said = (running.said.card.as_str(), running.name());
            self.replay_after(pending, said, element, (&ended, Ok(())));
        }
        if let Some(acting) = acting {
            let reached = last.as_ref().and_then(|done| done.app.as_ref());
            self.acted(acting, control, actions, reached.or(running.app.as_ref()));
            if let Some(outcome) = &outcome {
                let tries = &self.computer.tries;
                tries.came_to(acting, actions, outcome.seen, self.clock.now());
            }
            self.act_ended(acting, &ended, Ok(()));
            self.went(running.app.as_ref(), Ok(outcome.as_ref()));
            self.trail_act(trail, running.app.as_ref(), last.as_ref());
            if running.takes != Takes::Nothing && self.lent(&acting.agent) {
                self.lend_to(&acting.agent);
            }
            if let (true, Some(agent), Some(app)) = (running.behind, agent, &running.app) {
                self.tell_behind(agent, app);
            }
        }
        let (element, reached) = last.as_ref().map_or((None, None), |done| {
            (done.element.clone(), done.app.clone())
        });
        let done = ComputerDone {
            summary: running.said.summary,
            events,
            app: reached.or(running.app).map(map::app),
            element: element.map(|e| map::element(e, None)),
            run_id,
            outcome: outcome.as_ref().map(|outcome| outcome.seen),
            note: outcome.and_then(|outcome| outcome.note),
        };
        Ok((done, last))
    }
}
