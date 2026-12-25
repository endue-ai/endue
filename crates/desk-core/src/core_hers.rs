//! What Eris does for a line before her brain hears it: a press (ADR 0977), and the small acts of
//! everyday words that are done by hand in another app (ADR 0985). They are her acts, not the
//! person's: what sends, pays or deletes asks them as it does when her brain does it, and "stop" ends
//! it. One that comes to nothing is her brain's turn, which is told what was tried and what the window
//! shows, so that it goes on from there and need not look first.

use std::time::Instant;

use desk_bridge::BrainTurnKind;
use desk_computer::apps::App;
use desk_intent::Reason;
use serde_json::{Map, Value, json};

use crate::agent_tools::invoke;
use crate::conversation_tools::{call_step, result_step};
use crate::core_doing::{Doing, Ran, Went};
use crate::core_quick_run::failure_line;
use crate::eris_front::{desk_pid, in_front};
use crate::handler::Core;

/// Whose act it is, and the app whose commands make it.
const ERIS: &str = "agent:eris";
const COMPUTER: &str = "endue.computer";

/// An act to make for a line: a row of the catalogue by its key, and the command that makes it.
pub(crate) struct Act<'a> {
    pub(crate) key: &'a str,
    pub(crate) command: &'a str,
    pub(crate) args: Map<String, Value>,
}

/// An act that is over, for what she says of it.
pub(crate) struct Over<'a> {
    /// The person said no to it.
    pub(crate) refused: bool,
    /// What it was made on, by the name it has.
    pub(crate) name: Option<&'a str>,
    /// What its command answered.
    pub(crate) answer: &'a Value,
}

impl Over<'_> {
    /// What the desk saw come of it: `changed`, `same` or `unsure`, where it looked.
    pub(crate) fn outcome(&self) -> Option<&str> {
        self.answer["outcome"].as_str()
    }
}

/// What came of an act.
enum Came {
    Made,
    /// The person said no to it.
    Refused,
    /// The person stopped the turn, which is over.
    Stopped,
    Nothing,
}

impl Core {
    /// The app an act of hers goes to: the running one the line names, by the name it runs under, or
    /// else the one in front. None where that is the desk, whose own windows her brain knows and no
    /// agent presses in, or an app the person keeps to themselves.
    pub(crate) fn reached(&self, named: Option<&str>) -> Option<App> {
        let computer = self.computer.computer().ok()?;
        let reached: Vec<App> = match named {
            Some(name) => {
                let running = computer.apps().unwrap_or_default().into_iter();
                running.filter(|app| app.name == name).collect()
            }
            None => {
                let front = in_front(computer.as_ref()).filter(|(_, behind)| !behind);
                front.into_iter().map(|(app, _)| app).collect()
            }
        };
        let may = |app: &App| app.pid != desk_pid() && self.may_look_into(ERIS, Some(app)).is_ok();
        // Of two of one name, neither may be one she is kept out of, and the one in front is meant.
        let all = reached.iter().all(may).then_some(reached)?;
        all.into_iter()
            .min_by_key(|app| (!app.active, !app.regular))
    }

    /// Make `act` for the line of `doing`: what `says` tells of it, or why the line is her brain's.
    pub(crate) fn act_for(
        &self,
        doing: &mut Doing<'_>,
        act: Act<'_>,
        says: impl FnOnce(&Over<'_>) -> Went,
    ) -> Result<Went, Reason> {
        let info = self
            .command(act.command)
            .filter(|info| self.trusted_builtin(&info.provider, COMPUTER))
            .ok_or(Reason::Missing("command"))?;
        doing.starts();
        let turn = doing.turn;
        let started = Instant::now();
        let (answer, failed) = match invoke(act.command, act.args.clone()) {
            Ok(request) => self.invoke_for(turn, ERIS, request),
            Err(why) => (json!({ "error": why }), true),
        };
        let part = act.key.strip_prefix("computer.").unwrap_or(act.key);
        self.log_timed(turn, part, started.elapsed());
        let refused = match self.came_of(turn, &answer, failed) {
            Came::Made => false,
            Came::Refused => true,
            Came::Stopped => return Ok(Went::Stopped),
            // It shows no step: her brain's own follow.
            Came::Nothing => {
                // What the window shows goes with a line only where the person lets it (ADR 0615).
                if self.tells_context() {
                    let command = act.command.to_owned();
                    let args = act.args;
                    doing.begun.tried = Some((Ran { command, args }, answer));
                }
                return Err(Reason::Tried);
            }
        };
        let shown = self.answers_shown.take(turn);
        let name = shown.gist.clone();
        let title = self.step_name(&info, Some(&act.args));
        let step = call_step(doing.step_id(act.key), info.id, info.provider, Some(title));
        doing.sink.step(BrainTurnKind::Tool, step.clone());
        let why = refused.then(|| failure_line(&answer)).flatten();
        doing.sink.step(
            BrainTurnKind::ToolResult,
            result_step(step, refused, why, shown),
        );
        Ok(says(&Over {
            refused,
            name: name.as_deref(),
            answer: &answer,
        }))
    }

    fn came_of(&self, turn: &str, answer: &Value, failed: bool) -> Came {
        let made = match &answer["done"] {
            // The steps that were taken, up to the last of them, or whether a verb was done.
            Value::Array(done) => !done.is_empty() && answer["stopped"].is_null(),
            Value::Bool(done) => *done,
            _ => !failed,
        };
        if self.turn_stops.stopped(turn) {
            Came::Stopped
        } else if made {
            Came::Made
        } else if self.refused_in(turn) {
            Came::Refused
        } else {
            Came::Nothing
        }
    }
}
