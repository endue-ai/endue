//! The programs that run, as the person sees and ends them: `work.run` as one starts, prints and
//! ends, the list `work.get` answers, `work.stop`, and their end with the folder, with everything
//! that is stopped at once, and with the desk.

use std::collections::BTreeSet;
use std::sync::Arc;
use std::time::Duration;

use desk_brain::WorkProgram;
use desk_bridge::{
    BridgeEvent, WorkRun, WorkRunData, WorkRunEvent, WorkRunKind, WorkStopParams, WorkStopResult,
};

use super::folder::RUNTIME;
use super::program::Program;
use super::programs::Left;
use super::{ERIS, store, wants, work_scope};
use crate::handler::{Answer, Core, json};

/// How long the one who tells the runtime waits before it looks whether the desk is still there.
const LOOKS: Duration = Duration::from_secs(2);
/// The most refusals one `work.run` names.
const REFUSED: usize = 16;
/// The most characters of a line a brain is told of.
const COMMAND: usize = 200;

fn described(program: &Program) -> WorkRun {
    let new = &program.new;
    WorkRun {
        run_id: new.id.clone(),
        command: new.line.clone(),
        folder: new.folder.clone(),
        turn_id: Some(new.turn.clone()),
        started_at: desk_app_host::rfc3339(program.at),
    }
}

/// What a `work.run` says of `program`, with nothing yet of what its kind carries.
fn said_of(program: &Program, kind: WorkRunKind) -> WorkRunData {
    WorkRunData {
        run_id: program.new.id.clone(),
        kind,
        turn_id: Some(program.new.turn.clone()),
        run: None,
        text: None,
        code: None,
        stopped: None,
        refused: None,
    }
}

impl Core {
    /// Tell the runtime of `program` from its start to its end, on a thread of its own.
    pub(super) fn follow(&self, program: &Arc<Program>) {
        self.tell_run(WorkRunData {
            run: Some(described(program)),
            ..said_of(program, WorkRunKind::Started)
        });
        let (core, known) = (self.me.get().cloned(), Arc::downgrade(program));
        let follow = move || {
            while let Some(program) = known.upgrade() {
                let (text, over) = program.untold(LOOKS);
                let Some(core) = core.as_ref().and_then(|core| core.upgrade()) else {
                    return;
                };
                if !text.is_empty() {
                    core.tell_run(WorkRunData {
                        text: Some(text),
                        ..said_of(&program, WorkRunKind::Output)
                    });
                }
                if over {
                    core.tell_run(core.ended(&program));
                    return;
                }
            }
        };
        let name = "desk-work-run".to_owned();
        let _ = std::thread::Builder::new().name(name).spawn(follow);
    }

    fn ended(&self, program: &Program) -> WorkRunData {
        let now = program.now();
        let mut refused = wants::kept_from(&now.refused, self.home());
        refused.truncate(REFUSED);
        WorkRunData {
            code: (now.ended).and_then(|ended| ended.exit.code).map(i64::from),
            stopped: now.stopped.then_some(true),
            refused: (!refused.is_empty()).then_some(refused),
            ..said_of(program, WorkRunKind::Ended)
        }
    }

    fn tell_run(&self, data: WorkRunData) {
        let event = WorkRunEvent {
            event: Default::default(),
            data,
        };
        (self.events()).publish_to(vec![RUNTIME.to_owned()], BridgeEvent::WorkRun(event));
    }

    /// Every program Eris runs, in whichever conversation, as `work.get` answers them: none runs
    /// where the person does not see it.
    pub(super) fn work_runs(&self) -> Vec<WorkRun> {
        let running = self.work.programs.running(None);
        running.iter().map(|program| described(program)).collect()
    }

    /// Those of conversation `id` for a turn that begins, whose brain may read on in them or end
    /// them.
    pub(super) fn programs_of(&self, id: &str) -> Option<Vec<WorkProgram>> {
        let running = self.work.programs.running(Some(id));
        let told = |program: &Arc<Program>| WorkProgram {
            id: program.new.id.clone(),
            command: desk_text::line(&program.new.line, COMMAND),
            minutes: program.long().as_secs() / 60,
        };
        (!running.is_empty()).then(|| running.iter().map(told).collect())
    }

    /// `work.stop`: the person ends a program. It has its time to end in, which nobody waits for.
    pub(crate) fn eris_work_stop(&self, caller: &str, params: WorkStopParams) -> Answer {
        self.at_the_desk(caller, params.scope)?;
        let program = self.work.programs.named(&params.run_id);
        let running = program.filter(|program| program.runs());
        let stopped = running.is_some();
        if let Some(program) = running {
            std::thread::spawn(move || program.stop());
        }
        json(WorkStopResult { stopped })
    }

    /// Conversation `id` works in its folder no more: its programs end, and what it let them do.
    pub(super) fn leave_programs(&self, id: &str) {
        self.work.forget_passes(id);
        end_beside(self.work.programs.leave(Some(id)));
    }

    /// The person took back what `caller` was granted: programs in a folder that is no longer hers
    /// end.
    pub(crate) fn prune_work(&self, caller: &str) {
        if caller != ERIS {
            return;
        }
        let running = self.work.programs.running(None);
        let of: BTreeSet<&str> = (running.iter())
            .map(|program| program.new.conversation.as_str())
            .collect();
        for id in of {
            let work = store(&self.conversations).work_of(id).cloned();
            let scope = work.map(|work| work_scope(&work.folder, work.access));
            if !scope.is_some_and(|scope| self.lasting_grant(ERIS, &scope).is_some()) {
                self.leave_programs(id);
            }
        }
    }

    /// End every program Eris runs, and let none start that waits for the person (`brain.halt`).
    pub(crate) fn stop_work(&self) {
        self.stop_lines(None);
        let running = self.work.programs.running(None);
        if !running.is_empty() {
            std::thread::spawn(move || super::programs::stop_all(&running));
        }
    }

    /// The desk quits: no program outlives it. Waits until they ended, a few seconds at most.
    pub fn quit_work(&self) {
        self.stop_lines(None);
        self.work.programs.leave(None).end();
    }
}

fn end_beside(left: Left) {
    if !left.is_empty() {
        std::thread::spawn(move || left.end());
    }
}
