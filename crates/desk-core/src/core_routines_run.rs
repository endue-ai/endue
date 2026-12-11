//! A routine's run (ADR 0500): its line goes to the brain as Eris, in the routine's own session,
//! and the core follows the turn's brain.turn events to its end: what she said becomes the run's
//! answer, the calls held for the person are named in it, and a note is kept where the routine
//! says so. Stop and a limit end the turn as brain.stop does.

use std::fs::{self, OpenOptions};
use std::io::Write as _;
use std::sync::atomic::Ordering;
use std::sync::mpsc::{Receiver, RecvTimeoutError};
use std::sync::{Arc, Weak};
use std::thread;
use std::time::Duration;

use desk_bridge::{
    BrainTurnKind, BrainTurnReason, BridgeEvent, BridgeRequest, RoutineHeld, RoutineLimit,
    RoutineOutput, RoutineRunState,
};
use serde_json::json;

use crate::conversation_sink::Sink;
use crate::core_routines::Active;
use crate::core_turn_stop::STOPPED_LINE;
use crate::handler::Core;
use crate::routines::Start;

/// How long a run waits on its turn without a word before it looks again whether the core is gone.
const LOOK: Duration = Duration::from_secs(1);

thread_local! {
    /// Set while the core runs a held call the person approved: that call passes, once.
    pub(crate) static APPROVED: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}

impl Core {
    /// Run `start`'s line as Eris in its routine's session, and end the run when the turn ends.
    pub(crate) fn start_routine(&self, start: Start) {
        let Start {
            routine,
            run,
            events: brought,
        } = start;
        self.routines_changed(Some(routine.id.clone()), Some(run.clone()), None);
        let me = self.routines.me.get().cloned();
        let Some((conversation, me)) = self.routine_session(&routine.id).zip(me) else {
            let why = "No brain answers for this desk, so the routine could not run.".to_owned();
            self.end_routine(&run.run_id, RoutineRunState::Failed, Some(why), None);
            return;
        };
        let events = self
            .events()
            .subscribe_to(|e| matches!(e, BridgeEvent::BrainTurn(_)));
        let line = compose(&routine, &brought);
        let run_id = run.run_id.clone();
        let turn = conversation.say_first(&line, |turn| {
            let active = Active {
                run: run_id.clone(),
                routine: routine.clone(),
                limit: None,
            };
            self.routines.turns().insert(turn.to_owned(), active);
        });
        let spawned = thread::Builder::new()
            .name("desk-routine-run".to_owned())
            .spawn(move || follow(&me, &events, &turn, &run_id));
        if spawned.is_err() {
            self.end_routine(&run.run_id, RoutineRunState::Failed, None, None);
        }
    }

    /// The conversation routine `id` runs in, made on its first run.
    fn routine_session(&self, id: &str) -> Option<Arc<crate::conversation::Conversation>> {
        let mut sessions = self.routines.sessions();
        if let Some(session) = sessions.get(id) {
            return Some(Arc::clone(session));
        }
        let main = self.talking()?.conversation;
        let file = self
            .routines
            .dir()
            .map(|dir| dir.join(format!("{id}.session.json")));
        let session = main.sibling(file);
        sessions.insert(id.to_owned(), Arc::clone(&session));
        Some(session)
    }

    /// Stop run `run`'s turn, as brain.stop does; false when it was not going on.
    pub(crate) fn stop_run(&self, run: &str) -> bool {
        let turn = self
            .routines
            .turns()
            .iter()
            .find(|(_, a)| a.run == run)
            .map(|(t, _)| t.clone());
        let Some(turn) = turn else { return false };
        if self.turn_stops.flag(&turn).swap(true, Ordering::SeqCst) {
            return false;
        }
        let reason = Some(BrainTurnReason::Stopped);
        Sink::new(self.events(), &turn).publish_why(
            BrainTurnKind::Error,
            Some(STOPPED_LINE),
            reason,
        );
        true
    }

    /// End run `run` because it reached `limit`.
    pub(crate) fn limit_run(&self, run: &str, limit: RoutineLimit) {
        for active in self.routines.turns().values_mut().filter(|a| a.run == run) {
            active.limit.get_or_insert(limit);
        }
        self.stop_run(run);
    }

    /// The run ended: kept in the book, its note written, and the runtime told.
    fn end_routine(
        &self,
        run: &str,
        state: RoutineRunState,
        answer: Option<String>,
        limit: Option<RoutineLimit>,
    ) {
        let now = self.clock.now();
        let ended = self.routines.book().end(run, state, answer, limit, now);
        let Some(ended) = ended else { return };
        let output = self
            .routines
            .book()
            .routine(&ended.routine_id)
            .map(|r| r.output);
        if output == Some(RoutineOutput::Note)
            && let (Some(dir), Some(answer)) = (self.routines.dir(), ended.answer.as_deref())
        {
            note(
                &dir.join("notes"),
                &ended.routine_id,
                &ended.started_at,
                answer,
            );
        }
        self.routines_changed(Some(ended.routine_id.clone()), Some(ended), None);
    }

    /// The turn `turn` of run `run` ended with `kind`: end the run as it says.
    fn turn_ended(
        &self,
        turn: &str,
        run: &str,
        kind: BrainTurnKind,
        reason: Option<BrainTurnReason>,
        said: String,
    ) {
        let active = self.routines.turns().remove(turn);
        let limit = active.as_ref().and_then(|a| a.limit);
        let state = match (kind, reason, limit) {
            (_, _, Some(_)) => RoutineRunState::Limited,
            (BrainTurnKind::Completed, _, _) => RoutineRunState::Done,
            (_, Some(BrainTurnReason::Stopped), _) => RoutineRunState::Stopped,
            _ => RoutineRunState::Failed,
        };
        let waiting: Vec<RoutineHeld> = {
            let book = self.routines.book();
            let waits = book
                .runs(None, None, usize::MAX)
                .into_iter()
                .find(|r| r.run_id == run);
            let ids = waits.map(|r| r.waits).unwrap_or_default();
            ids.iter().filter_map(|id| book.held(id).cloned()).collect()
        };
        let mut answer = said.trim().to_owned();
        if !waiting.is_empty() {
            let titles: Vec<&str> = waiting.iter().map(|h| h.title.as_str()).collect();
            let calls = if titles.len() == 1 {
                "1 call is"
            } else {
                "calls are"
            };
            answer.push_str(&format!("\n\n{calls} held for you: {}.", titles.join(", ")));
        }
        let answer = (!answer.trim().is_empty()).then(|| answer.trim().to_owned());
        self.end_routine(run, state, answer, limit);
    }

    /// Run the call the person approved, as Eris, once: whether it succeeded.
    pub(crate) fn run_held(&self, held: &RoutineHeld) -> bool {
        let scope = json!({ "permission": "cmd:invoke", "ids": [held.command] });
        let request = json!({ "id": 0, "method": "cmd.invoke",
            "params": { "id": held.command, "args": held.args, "scope": scope } });
        let Ok(request) = serde_json::from_value::<BridgeRequest>(request) else {
            return false;
        };
        let task = format!("held-{}", held.held_id);
        APPROVED.set(true);
        let (_, failed) = self.invoke_for(&task, "agent:eris", request);
        APPROVED.set(false);
        !failed
    }
}

/// Follow turn `turn` until it ends, then end run `run`.
fn follow(me: &Weak<Core>, events: &Receiver<BridgeEvent>, turn: &str, run: &str) {
    let mut said = String::new();
    loop {
        match events.recv_timeout(LOOK) {
            Ok(BridgeEvent::BrainTurn(event)) if event.data.turn_id == turn => {
                let data = event.data;
                match data.kind {
                    BrainTurnKind::Delta => said.push_str(data.text.as_deref().unwrap_or_default()),
                    BrainTurnKind::Completed | BrainTurnKind::Error => {
                        if let Some(core) = me.upgrade() {
                            core.turn_ended(turn, run, data.kind, data.reason, said);
                        }
                        return;
                    }
                    _ => {}
                }
            }
            Ok(_) | Err(RecvTimeoutError::Timeout) => {
                if me.strong_count() == 0 {
                    return;
                }
            }
            Err(RecvTimeoutError::Disconnected) => return,
        }
    }
}

/// What the brain is told: that the person is not watching, then the routine's line, then what
/// the events brought, as data from others (ADR 0501).
fn compose(routine: &desk_bridge::Routine, events: &[String]) -> String {
    let draft = if routine.output == RoutineOutput::MailDraft {
        " Leave the answer as a mail draft; never send it."
    } else {
        ""
    };
    format!(
        "[Routine \"{}\" runs by itself; the person is not watching. Do only what the line asks. \
         A call that cannot be taken back waits for the person.{draft}]\n{}{}",
        routine.name,
        routine.line,
        crate::routines::brought(events)
    )
}

/// Add the run's answer to the routine's note, `<id>.md`.
fn note(dir: &std::path::Path, id: &str, at: &str, answer: &str) {
    let _ = fs::create_dir_all(dir);
    let file = OpenOptions::new()
        .create(true)
        .append(true)
        .open(dir.join(format!("{id}.md")));
    if let Ok(mut file) = file {
        let _ = writeln!(file, "## {at}\n\n{answer}\n");
    }
}
