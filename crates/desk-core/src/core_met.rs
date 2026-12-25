//! Her loop's end check, asked of the decision model first (ADR 0801). A turn of the person's line
//! that changed something and answered without checking is asked once more to check (ADR 0671): a
//! whole turn of the brain. Before that, one question to the decision model, with the commands the
//! turn ran and her answer, says whether all the line asked was done; a sure yes (`MET_SURE`)
//! spares the brain's check and her words go as she said them. Only where the quick path would ask
//! the model (core_quick.rs), and only on endue AI's brain: while another brain answers, her answer
//! and the commands she ran stay on this computer (ADR 0805). The desk's log keeps how sure it
//! was, never the line or the answer.

use std::sync::Arc;
use std::time::Instant;

use desk_bridge::{LogLevel, MemoryStep};
use desk_intent::{Asked, Decide, MET_SURE, ask_within, met, met_request};
use serde_json::{Map, json};

use crate::core_attention::RUNTIME;
use crate::core_quick::DEADLINE;
use crate::handler::Core;

impl Core {
    /// The decision model's client, where it is asked whether turn `turn` did what the person's `line`
    /// asked.
    pub(crate) fn judge(&self, turn: &str, line: &str) -> Option<Arc<dyn Decide>> {
        // The person's own lines only: a line from the runtime, as brain.say takes it.
        if self.turn_stops.caller_of(turn).as_deref() != Some(RUNTIME) {
            return None;
        }
        // Another brain's turn: what she did and said is not sent to endue AI (ADR 0805).
        if !self.facts().endue_brain {
            return None;
        }
        self.quick_asker(line, self.line_language(line)).ok()
    }

    /// Whether the decision model is sure turn `turn` did all the person's `line` asked, with the
    /// commands it ran (`steps`) and her `answer`: then the brain is not asked to check.
    pub(crate) fn met(&self, turn: &str, line: &str, steps: &[MemoryStep], answer: &str) -> bool {
        let Some(decide) = self.judge(turn, line) else {
            return false;
        };
        let ran: Vec<(&str, bool)> = steps.iter().map(|s| (s.command.as_str(), s.ok)).collect();
        let started = Instant::now();
        // Her words wait at most the quick path's deadline; the call goes on past it.
        let asked = ask_within(&decide, met_request(line, &ran, answer), DEADLINE);
        let decision = match asked {
            Asked::Came(Ok(decision)) => Some(decision),
            Asked::Came(Err(_)) | Asked::Late => None,
        };
        if let Some(decision) = &decision {
            self.heard(decision);
        }
        let likely = decision.and_then(|decision| met(&decision));
        let sure = likely.is_some_and(|likely| likely >= MET_SURE);
        let mut fields = Map::new();
        fields.insert("quickTurn".to_owned(), json!(turn));
        fields.insert("met".to_owned(), json!(likely));
        let took = u64::try_from(started.elapsed().as_millis()).unwrap_or(u64::MAX);
        fields.insert("ms".to_owned(), json!(took));
        let message = if sure {
            "the decision model saw the request met: no check asked"
        } else {
            "the decision model was not sure the request was met"
        };
        self.append("brain", LogLevel::Debug, message.to_owned(), Some(fields));
        sure
    }
}
