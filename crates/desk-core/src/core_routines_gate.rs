//! What a routine's run may do (ADR 0500). Its calls are capped by the routine's own list and its
//! calls limit. Nobody approves for a person who is not there: while the person is away, a call
//! that would wait for their approval is held instead of carded, even one their approval level or
//! an always grant would let through; the run goes on and its answer says what waits. With the
//! person there, the call waits on a card as in any turn. Adding or changing a routine, and resuming
//! one the person paused, is standing configuration: an agent's call of it always waits for the
//! person (ADR 0664).

use desk_bridge::{BridgeError, BridgeRequest, ErrorCode};
use serde_json::{Value, json};

use crate::approvals::{Action, current_task};
use crate::core_routines_run::APPROVED;
use crate::handler::{Core, error};

/// The commands that change routines: an agent's call of one always waits for the person.
const STANDING: [&str; 2] = ["desk.routines.add", "desk.routines.change"];

/// The command that pauses a routine, or with `paused` anything but `true` lets it run again.
const PAUSE: &str = "desk.routines.pause";

impl Core {
    /// When `turn` is a routine's run: why its call `request` may not run, as the tool's output.
    pub(crate) fn routine_gate(
        &self,
        turn: &str,
        request: &BridgeRequest,
    ) -> Option<(Value, bool)> {
        let (run, allow) = {
            let turns = self.routines.turns();
            let active = turns.get(turn)?;
            (active.run.clone(), active.routine.allow.clone())
        };
        let id = match request {
            BridgeRequest::CmdTools(_) => return None,
            BridgeRequest::CmdInvoke(invoke) => invoke.params.id.clone(),
            _ => {
                let only = "a routine's run calls only commands";
                return Some(refused(ErrorCode::PermissionDenied, only.to_owned()));
            }
        };
        if !allowed(&allow, &id) {
            let why = format!("{id} is not on this routine's list of what it may do");
            return Some(refused(ErrorCode::PermissionDenied, why));
        }
        let call = self.routines.book().call(&run, &id);
        if let Err(limit) = call {
            self.limit_run(&run, limit);
            let why = "this run made all the calls its routine allows".to_owned();
            return Some(refused(ErrorCode::Cancelled, why));
        }
        if let BridgeRequest::CmdInvoke(invoke) = request {
            let args = serde_json::to_value(&invoke.params.args).unwrap_or_default();
            self.mark_turn(turn, &args);
        }
        None
    }

    /// When the call on this thread belongs to a routine's run and the person is away: the call
    /// held for them, refused here. `None` lets the approval go on as in any turn.
    pub(crate) fn routine_hold(&self, action: &Action<'_>) -> Option<Result<(), BridgeError>> {
        if APPROVED.get() {
            return Some(Ok(()));
        }
        let turn = current_task()?;
        let run = self.routines.turns().get(&turn).map(|a| a.run.clone())?;
        let now = self.clock.now();
        if self.routines.present(now) {
            return None;
        }
        let Action::Invoke { id, args } = action else {
            let away = "the person is away, and this cannot wait for them".to_owned();
            return Some(Err(error(ErrorCode::PermissionDenied, away)));
        };
        let title = self
            .command(id)
            .map_or_else(|| (*id).to_owned(), |c| c.title);
        let args = args.cloned().unwrap_or_default();
        let held = self.routines.book().hold(&run, id, &title, args, now);
        let Some(held) = held else {
            return Some(Err(error(
                ErrorCode::Cancelled,
                "the run has ended".to_owned(),
            )));
        };
        self.routines_changed(Some(held.routine_id.clone()), None, Some(held));
        let why = format!(
            "{title} is held for the person: they are away, and it cannot be taken back. Say that it waits for them."
        );
        Some(Err(error(ErrorCode::PermissionDenied, why)))
    }
}

/// Whether `action` changes routines or resumes one, which an agent never does without the person.
pub(crate) fn standing(action: &Action<'_>) -> bool {
    let Action::Invoke { id, args } = action else {
        return false;
    };
    if *id == PAUSE {
        let paused = args.and_then(|a| a.get("paused")).and_then(Value::as_bool);
        return paused != Some(true);
    }
    STANDING.contains(id)
}

/// Whether the routine's `allow` names command `id`: by its id, or by a `prefix.*` above it.
fn allowed(allow: &[String], id: &str) -> bool {
    allow.iter().any(|entry| match entry.strip_suffix(".*") {
        Some(prefix) => id
            .strip_prefix(prefix)
            .is_some_and(|rest| rest.starts_with('.')),
        None => entry == id,
    })
}

fn refused(code: ErrorCode, message: String) -> (Value, bool) {
    (json!({ "error": error(code, message) }), true)
}
