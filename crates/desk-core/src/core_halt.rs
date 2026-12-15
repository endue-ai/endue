//! brain.halt (JV-10, ADR 0620): one word stops everything that acts for the person. Every routine
//! run ends `stopped`, every other turn of Eris's in flight ends `stopped` with the local agent runs
//! it started, every other local agent run Eris started stops, hands-free acts stop, the computer
//! stop is raised and every shortcut run and app script ends (ADR 0642, ADR 0761); routine starts,
//! shortcut runs and app scripts are held until the person resumes (`core_routines`,
//! `core_shortcuts`, `core_scripting`).
//! Nothing is undone: a call already sent runs on, and what a run already did stays, marked
//! `stopped` among her acts so the runtime can say what of it can be undone (ADR 0655). The runtime
//! hears `brain.halted` and stops her voice and its queue of delegated tasks. A spoken "stop
//! everything" (`core_voice`) and the shell's shortcut halt through the same [`Core::halt`].

use std::sync::atomic::Ordering;

use desk_bridge::{
    BrainHaltParams, BrainHaltResult, BrainHalted, BrainHaltedData, BrainHaltedEvent,
    BrainTurnKind, BrainTurnReason, BridgeEvent, ErrorCode, LocalAgentRunState,
};

use crate::conversation_sink::Sink;
use crate::core_turn_stop::STOPPED_LINE;
use crate::handler::{Answer, Core, error, json};
use crate::local_agents::{about, stop_run};
use crate::sync::lock;

/// The runtime: the only caller of brain.halt, and the one told.
const RUNTIME: &str = "desk";
/// Whose local agent runs a halt stops: Eris's, in her turns, routines and delegated tasks.
const ERIS: &str = "agent:eris";
/// The most names a halt reports of each kind, as the bridge allows.
const NAMES_MAX: usize = 50;

impl Core {
    /// Stop everything that acts for the person and hold routine starts until [`Core::resume_all`];
    /// what it stopped. Halting while halted stops what started since.
    pub fn halt(&self) -> BrainHalted {
        self.routines.halted.store(true, Ordering::SeqCst);
        let runs: Vec<(String, String, String)> = {
            let turns = self.routines.turns();
            let going = turns.iter();
            going
                .map(|(turn, a)| (turn.clone(), a.run.clone(), a.routine.name.clone()))
                .collect()
        };
        let mut routines = Vec::new();
        for (turn, run, name) in runs {
            // What it already did stays; brain.acts says which of it can be undone (ADR 0655).
            self.acts.stopped(&turn);
            if self.stop_run(&run) {
                routines.push(name);
            }
        }
        let mut agents = Vec::new();
        let turns = self.turn_stops.stop_all();
        for (turn, runs) in &turns {
            self.acts.stopped(turn);
            for run in runs {
                agents.extend(self.stop_named(run));
            }
            let reason = Some(BrainTurnReason::Stopped);
            Sink::new(self.events(), turn).publish_why(
                BrainTurnKind::Error,
                Some(STOPPED_LINE),
                reason,
            );
        }
        for run in self.eris_runs() {
            agents.extend(self.stop_named(&run));
        }
        self.voice_stop_now();
        let computer = self.stop_computer();
        let mut shortcuts = self.stop_shortcuts();
        // The desk's app scripts end too (ADR 0761); they are not named.
        self.stop_scripts();
        routines.truncate(NAMES_MAX);
        agents.truncate(NAMES_MAX);
        shortcuts.truncate(NAMES_MAX);
        let stopped = BrainHalted {
            turns: u64::try_from(turns.len()).unwrap_or(u64::MAX),
            routines,
            agents,
            computer,
            shortcuts: (!shortcuts.is_empty()).then_some(shortcuts),
        };
        self.told_halted(true, Some(stopped.clone()));
        stopped
    }

    /// Let everything go on again: routine starts (a time missed meanwhile follows the routine's
    /// `missed` at the next tick) and the computer. Whether a halt was on.
    pub fn resume_all(&self) -> bool {
        let was = self.routines.halted.swap(false, Ordering::SeqCst);
        self.resume_computer();
        if was {
            self.told_halted(false, None);
        }
        was
    }

    /// Whether everything is halted.
    pub fn halted(&self) -> bool {
        self.routines.halted.load(Ordering::SeqCst)
    }

    pub(crate) fn brain_halt(&self, caller: &str, params: BrainHaltParams) -> Answer {
        if caller != RUNTIME {
            let only = "only the person stops and resumes everything, through the desk".to_owned();
            return Err(error(ErrorCode::PermissionDenied, only));
        }
        if params.resume == Some(true) {
            self.resume_all();
            return json(BrainHaltResult {
                halted: false,
                stopped: None,
            });
        }
        let stopped = self.halt();
        json(BrainHaltResult {
            halted: true,
            stopped: Some(stopped),
        })
    }

    /// The local agent runs Eris started that are still going on.
    fn eris_runs(&self) -> Vec<String> {
        let Some(agents) = &self.local_agents else {
            return Vec::new();
        };
        let runs = lock(&agents.runs);
        let going = runs
            .all()
            .filter(|r| r.state == LocalAgentRunState::Running);
        going
            .filter(|r| r.caller == ERIS)
            .map(|r| r.run_id.clone())
            .collect()
    }

    /// Stop local agent run `run`: its agent's name when it was going on.
    fn stop_named(&self, run: &str) -> Option<String> {
        let agents = self.local_agents.as_ref()?;
        stop_run(&agents.runs, run).map(|stopped| about(stopped.agent).0.to_owned())
    }

    fn told_halted(&self, halted: bool, stopped: Option<BrainHalted>) {
        let event = BrainHaltedEvent {
            event: Default::default(),
            data: BrainHaltedData { halted, stopped },
        };
        self.events()
            .publish_to(vec![RUNTIME.to_owned()], BridgeEvent::BrainHalted(event));
    }
}
