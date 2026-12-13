//! The fake's answers for what an agent reaches (ADR 0745): the person's connections, one bound to
//! an agent, turned on or off or taken off; the endue OS devices attached to an agent, one made the
//! default of its kind or detached. A body a test set for the device list's path
//! (`State::answer_at`) is answered as it is, as the board reads it.

use serde_json::{Value, json};

use super::Seen;
use super::routes::{Answer, error, ok};
use super::state::State;

impl State {
    /// Seed one of the person's connections: its id, type and name, active.
    pub fn add_connection(&mut self, id: &str, kind: &str, name: &str) {
        self.connections.push(json!({
            "id": id, "connection_type_id": kind, "display_name": name, "status": "active"
        }));
    }

    /// Seed an endue OS device attached to `agent`: its id, kind (workspace, chrome, android) and
    /// alias, not the default.
    pub fn attach_device(&mut self, agent: &str, id: &str, kind: &str, alias: &str) {
        self.os_devices.push(json!({
            "agent_id": agent, "device_id": id, "station_id": "stn_fake", "kind": kind,
            "os_kind": "mac", "device_type": "actual", "alias": alias, "is_default": false,
            "workspace_id": null
        }));
    }
}

/// The answer to `seen`, when it is one of these routes.
pub(super) fn answer(state: &mut State, seen: &Seen, parts: &[&str]) -> Option<Answer> {
    let method = seen.method.as_str();
    if let ("GET", ["api", "v1", "connections"]) = (method, parts) {
        let items = state.connections.clone();
        return Some(ok(json!({ "items": items, "total": items.len() })));
    }
    let ["api", "v1", "agents", agent, rest @ ..] = parts else {
        return None;
    };
    let agent = (*agent).to_owned();
    let known = matches!(
        (method, rest),
        ("POST", ["connectors"])
            | ("PATCH" | "DELETE", ["connectors", _])
            | ("GET", ["os-devices"])
            | ("PUT" | "DELETE", ["os-devices", _])
    );
    if !known {
        return None;
    }
    match state.agent(&agent) {
        None => return Some(error(404, "NOT_FOUND", "Agent not found")),
        Some(found) if found.foreign => return Some(error(403, "FORBIDDEN", "Access denied")),
        Some(_) => {}
    }
    Some(match (method, rest) {
        ("POST", ["connectors"]) => bind(state, &agent, &seen.body),
        ("PATCH", ["connectors", binding]) => {
            let Some(enabled) = seen.body["enabled"].as_bool() else {
                return Some(error(400, "VALIDATION_ERROR", "enabled is required"));
            };
            let Some(found) = state
                .agent_mut(&agent)
                .and_then(|a| a.connectors.iter_mut().find(|b| b["id"] == *binding))
            else {
                return Some(error(404, "NOT_FOUND", "binding not found"));
            };
            found["enabled"] = json!(enabled);
            ok(found.clone())
        }
        ("DELETE", ["connectors", binding]) => {
            let Some(a) = state.agent_mut(&agent) else {
                return Some(error(404, "NOT_FOUND", "Agent not found"));
            };
            let before = a.connectors.len();
            a.connectors.retain(|b| b["id"] != *binding);
            if a.connectors.len() == before {
                error(404, "NOT_FOUND", "binding not found")
            } else {
                (204, None)
            }
        }
        ("GET", ["os-devices"]) => match state.answers.get(&seen.path) {
            Some(body) => ok(body.clone()),
            None => {
                let devices: Vec<Value> = state
                    .os_devices
                    .iter()
                    .filter(|d| d["agent_id"] == agent.as_str())
                    .cloned()
                    .collect();
                ok(json!({ "devices": devices }))
            }
        },
        ("PUT", ["os-devices", device]) => {
            let kind = state
                .os_devices
                .iter()
                .find(|d| d["agent_id"] == agent.as_str() && d["device_id"] == *device)
                .map(|d| d["kind"].clone());
            let Some(kind) = kind else {
                return Some(error(404, "NOT_FOUND", "device not attached"));
            };
            let default = seen.body["is_default"].as_bool() == Some(true);
            for d in state
                .os_devices
                .iter_mut()
                .filter(|d| d["agent_id"] == agent.as_str())
            {
                if d["device_id"] == *device {
                    if default {
                        d["is_default"] = json!(true);
                    }
                } else if default && d["kind"] == kind {
                    d["is_default"] = json!(false);
                }
            }
            let device = state
                .os_devices
                .iter()
                .find(|d| d["agent_id"] == agent.as_str() && d["device_id"] == *device)
                .cloned()
                .unwrap_or(Value::Null);
            ok(json!({ "device": device }))
        }
        ("DELETE", ["os-devices", device]) => {
            let before = state.os_devices.len();
            state
                .os_devices
                .retain(|d| !(d["agent_id"] == agent.as_str() && d["device_id"] == *device));
            if state.os_devices.len() == before {
                error(404, "NOT_FOUND", "device not attached")
            } else {
                (204, None)
            }
        }
        _ => error(404, "NOT_FOUND", "No such route"),
    })
}

fn bind(state: &mut State, agent: &str, body: &Value) -> Answer {
    let wanted = body["connection_id"]
        .as_str()
        .unwrap_or_default()
        .to_owned();
    let Some(connection) = state
        .connections
        .iter()
        .find(|c| c["id"] == wanted.as_str())
        .cloned()
    else {
        return error(404, "NOT_FOUND", "connection not found");
    };
    let Some(a) = state.agent_mut(agent) else {
        return error(404, "NOT_FOUND", "Agent not found");
    };
    if a.connectors
        .iter()
        .any(|b| b["connection_id"] == wanted.as_str())
    {
        return error(409, "CONFLICT", "connection already bound");
    }
    let binding = json!({
        "id": format!("cbind_{}", a.connectors.len() + 1), "agent_id": agent,
        "connection_id": wanted, "config": {}, "enabled": true,
        "connection": { "id": connection["id"], "display_name": connection["display_name"],
                        "connection_type_id": connection["connection_type_id"],
                        "status": connection["status"] },
        "connection_type": { "id": connection["connection_type_id"],
                             "name": connection["connection_type_id"], "icon_url": null }
    });
    a.connectors.push(binding.clone());
    (201, Some(binding))
}
