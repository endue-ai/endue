//! The wire (ADR 0030): one compact JSON document per `\n`-terminated UTF-8 line, no handshake and no
//! wrapper. A line that is not JSON ends the connection after its answer: whatever sent it speaks
//! another protocol. A request line is a `BridgeRequest`, an answer line a `BridgeResponse`, an event line a
//! `BridgeEvent`; a reader tells the last two apart by `id` versus `event`. One request is the
//! socket's own, not the bridge's: [`AGENT_METHOD`] makes the connection call as an agent (ADR 0086).

use std::io;

use desk_bridge::{
    BridgeError, BridgeEvent, BridgeFailure, BridgeRequest, BridgeResponse, ErrorCode, False,
    RequestId,
};
use serde_json::{Value, json};

use crate::AGENT_METHOD;

/// What one request line asks for.
pub(crate) enum Asked {
    Bridge(Box<BridgeRequest>),
    /// [`AGENT_METHOD`]: call as this agent id from now on.
    Agent {
        id: RequestId,
        agent: String,
    },
    /// The `invalid_params` answer for a line that is not a request.
    Invalid(BridgeResponse),
    /// The `invalid_params` answer for a line that is not JSON at all: the connection speaks
    /// something else (an HTTP request, a shell's text), so it ends after this answer.
    Foreign(BridgeResponse),
}

/// The request on one line, or the `invalid_params` answer for a line that is not one (with the
/// line's `id` when it can be read, `0` otherwise). `None` for an empty line, which gets no answer.
pub(crate) fn request(line: &[u8]) -> Option<Asked> {
    let line = line.trim_ascii();
    if line.is_empty() {
        return None;
    }
    let value: Value = match serde_json::from_slice(line) {
        Ok(value) => value,
        Err(why) => {
            let invalid = invalid(0, format!("not a JSON line: {why}"));
            return Some(Asked::Foreign(invalid));
        }
    };
    let id = value.get("id").and_then(Value::as_u64).unwrap_or(0);
    let method = value.get("method").and_then(Value::as_str);
    if method == Some(AGENT_METHOD) {
        return Some(match value["params"]["agent"].as_str() {
            Some(agent) => Asked::Agent {
                id,
                agent: agent.to_owned(),
            },
            None => Asked::Invalid(invalid(id, format!("{AGENT_METHOD} needs params.agent"))),
        });
    }
    let message = match method {
        Some(method) => format!("not a bridge request: no method {method} with these params"),
        None => "not a bridge request: it needs an id, a method and params".to_owned(),
    };
    Some(match serde_json::from_value(value) {
        Ok(request) => Asked::Bridge(Box::new(request)),
        Err(_) => Asked::Invalid(invalid(id, message)),
    })
}

/// An [`AGENT_METHOD`] request as one line, `\n` included.
pub(crate) fn agent_line(id: RequestId, agent: &str) -> String {
    let line = json!({ "id": id, "method": AGENT_METHOD, "params": { "agent": agent } });
    terminated(line.to_string())
}

pub(crate) fn invalid(id: RequestId, message: String) -> BridgeResponse {
    BridgeResponse::BridgeFailure(BridgeFailure {
        id,
        ok: False,
        error: BridgeError {
            code: ErrorCode::InvalidParams,
            message,
            permission: None,
        },
    })
}

/// An answer as one line, `\n` included.
pub(crate) fn answer_line(answer: &BridgeResponse) -> Option<String> {
    serde_json::to_string(answer).ok().map(terminated)
}

/// An event as one line, `\n` included.
pub(crate) fn event_line(event: &BridgeEvent) -> Option<String> {
    serde_json::to_string(event).ok().map(terminated)
}

/// A request as one line, `\n` included.
pub(crate) fn request_line(request: &BridgeRequest) -> io::Result<String> {
    serde_json::to_string(request)
        .map(terminated)
        .map_err(|why| io::Error::new(io::ErrorKind::InvalidInput, why.to_string()))
}

fn terminated(mut line: String) -> String {
    line.push('\n');
    line
}

/// One line the desk sent, with the line itself (without its `\n`) for callers that print it.
pub(crate) enum Incoming {
    Answer(BridgeResponse, String),
    /// Boxed: some events (a whole agent run) are far larger than an answer.
    Event(Box<BridgeEvent>, String),
    /// An event this build does not know (a newer desk), or an empty line.
    Skipped,
}

pub(crate) fn incoming(mut line: String) -> io::Result<Incoming> {
    while line.ends_with(['\n', '\r']) {
        line.pop();
    }
    if line.trim().is_empty() {
        return Ok(Incoming::Skipped);
    }
    let value: Value = serde_json::from_str(&line).map_err(bad_line)?;
    if value.get("event").is_some() {
        return Ok(match serde_json::from_value(value) {
            Ok(event) => Incoming::Event(Box::new(event), line),
            Err(_) => Incoming::Skipped,
        });
    }
    let answer = serde_json::from_value(value).map_err(bad_line)?;
    Ok(Incoming::Answer(answer, line))
}

pub(crate) fn request_id(request: &BridgeRequest) -> RequestId {
    serde_json::to_value(request)
        .ok()
        .and_then(|value| value.get("id").and_then(Value::as_u64))
        .unwrap_or(0)
}

pub(crate) fn answer_id(answer: &BridgeResponse) -> RequestId {
    match answer {
        BridgeResponse::BridgeSuccess(ok) => ok.id,
        BridgeResponse::BridgeFailure(failure) => failure.id,
    }
}

fn bad_line(why: serde_json::Error) -> io::Error {
    io::Error::new(
        io::ErrorKind::InvalidData,
        format!("the desk sent a line that is not a bridge answer or event: {why}"),
    )
}
