//! The calls a run could not make without the person (ADR 0500): held, never carded while they were
//! away, answered when they are back, or lapsed a day after they were held.

use std::time::SystemTime;

use desk_bridge::{RoutineAnswer, RoutineHeld, RoutineHeldState};
use serde_json::{Map, Value};

use super::LAPSE_AFTER;
use super::book::{Book, stamp, time};
use crate::time::parse_rfc3339;

impl Book {
    /// Hold a call of run `run` for the person: it waits a day.
    pub fn hold(
        &mut self,
        run: &str,
        command: &str,
        title: &str,
        args: Map<String, Value>,
        now: SystemTime,
    ) -> Option<RoutineHeld> {
        let routine = self.going.get(run)?.routine.clone();
        let held = RoutineHeld {
            held_id: self.next_id("h"),
            routine_id: routine,
            run_id: run.to_owned(),
            command: command.to_owned(),
            title: title.to_owned(),
            args,
            held_at: stamp(now),
            lapses_at: stamp(now + LAPSE_AFTER),
            state: RoutineHeldState::Waiting,
            ok: None,
        };
        if let Some(record) = self.runs.iter_mut().rev().find(|r| r.run_id == run) {
            record.waits.push(held.held_id.clone());
        }
        self.held.push(held.clone());
        self.save();
        Some(held)
    }

    /// The person's answer to a waiting call; refused once it was answered or lapsed.
    pub fn answer(
        &mut self,
        held: &str,
        answer: RoutineAnswer,
        now: SystemTime,
    ) -> Result<RoutineHeld, String> {
        self.lapse(now);
        let found = self.held.iter_mut().find(|h| h.held_id == held);
        let found = found.ok_or_else(|| format!("no held call {held}"))?;
        if found.state != RoutineHeldState::Waiting {
            return Err(format!("held call {held} is no longer waiting"));
        }
        found.state = match answer {
            RoutineAnswer::Approve => RoutineHeldState::Approved,
            RoutineAnswer::Deny => RoutineHeldState::Denied,
        };
        let answered = found.clone();
        self.save();
        Ok(answered)
    }

    /// An approved call ran, and whether it succeeded.
    pub fn held_ran(&mut self, held: &str, ok: bool) -> Option<RoutineHeld> {
        let found = self.held.iter_mut().find(|h| h.held_id == held)?;
        found.ok = Some(ok);
        let ran = found.clone();
        self.save();
        Some(ran)
    }

    /// The waiting calls a day old at `now` lapse; those that just did.
    pub fn lapse(&mut self, now: SystemTime) -> Vec<RoutineHeld> {
        let mut lapsed = Vec::new();
        for held in self.held.iter_mut() {
            let due = parse_rfc3339(&held.lapses_at).and_then(|s| u64::try_from(s).ok());
            if held.state == RoutineHeldState::Waiting && due.is_some_and(|d| time(d) <= now) {
                held.state = RoutineHeldState::Lapsed;
                lapsed.push(held.clone());
            }
        }
        if !lapsed.is_empty() {
            self.save();
        }
        lapsed
    }

    /// The calls waiting for the person, oldest first.
    pub fn waiting(&self) -> Vec<RoutineHeld> {
        let waiting = self
            .held
            .iter()
            .filter(|h| h.state == RoutineHeldState::Waiting);
        waiting.cloned().collect()
    }

    pub fn held(&self, id: &str) -> Option<&RoutineHeld> {
        self.held.iter().find(|h| h.held_id == id)
    }
}
