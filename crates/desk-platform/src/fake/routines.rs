//! The fake's routine changes (ADR 0753): a routine turned on or paused, run now (a one-time
//! schedule refused, a run still going refused while `running` holds it), and deleted, as
//! ai-agent-service answers them.

use serde_json::json;

use super::Seen;
use super::routes::{Answer, error, ok};
use super::state::State;

/// The answer to `seen`, when it changes one routine.
pub(super) fn answer(state: &mut State, seen: &Seen, parts: &[&str]) -> Option<Answer> {
    let ["api", "v1", "ai", "routines", id, rest @ ..] = parts else {
        return None;
    };
    let at = state
        .routines
        .iter()
        .position(|r| r["id"] == *id && r["status"] != "cancelled");
    let Some(at) = at else {
        return Some(error(404, "NOT_FOUND", "routine not found"));
    };
    let envelope = |data: serde_json::Value| ok(json!({ "success": true, "data": data }));
    Some(match (seen.method.as_str(), rest) {
        ("PATCH", []) => {
            let status = seen.body["status"].as_str().unwrap_or_default();
            if !["active", "paused"].contains(&status) {
                return Some(error(400, "BAD_REQUEST", "status must be active or paused"));
            }
            state.routines[at]["status"] = json!(status);
            envelope(state.routines[at].clone())
        }
        ("DELETE", []) => {
            state.routines[at]["status"] = json!("cancelled");
            envelope(json!({ "id": id }))
        }
        ("POST", ["run"]) => {
            if state.routines[at]["schedule"] == "one_time" {
                return Some(error(
                    409,
                    "CONFLICT",
                    "a one-time schedule cannot be run early",
                ));
            }
            if !state.running.insert((*id).to_owned()) {
                return Some(error(
                    409,
                    "CONFLICT",
                    "the previous run of this schedule is still going",
                ));
            }
            let started = state.tick();
            (
                202,
                Some(json!({ "success": true, "data": { "started_at": started } })),
            )
        }
        _ => return None,
    })
}
