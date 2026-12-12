//! The desk as the core answers it (ADR 0645). The page's server is part of the desk, so it calls the
//! core as the person (`desk`, the runtime's caller), and only for this fixed list: `brain.say`,
//! `brain.stop`, `perm.pending`, `routines.list` and the desk's language; a line offered to the
//! runtime first goes out as the `phone.line` event (ADR 0646). A phone never names a bridge method
//! itself. Each of its requests is logged in `perm` as `phone:<deviceId>`.

use std::sync::Arc;
use std::sync::mpsc::{self, Receiver};
use std::thread;

use desk_bridge::{BridgeEvent, BridgeRequest, BridgeResponse, LogLevel};
use desk_core::Core;
use serde_json::{Map, Value, json};

use crate::desk::{Desk, DeskEvent, Logged, TurnStep, Waiting};

/// The caller the phone's requests run as: the person.
const PERSON: &str = "desk";

pub struct CoreDesk {
    core: Arc<Core>,
}

impl CoreDesk {
    pub fn new(core: Arc<Core>) -> Self {
        Self { core }
    }

    fn call(&self, method: &str, params: Value) -> Result<Value, String> {
        let request = json!({ "id": 1, "method": method, "params": params });
        let request: BridgeRequest =
            serde_json::from_value(request).map_err(|why| why.to_string())?;
        match self.core.handle(PERSON, request) {
            BridgeResponse::BridgeSuccess(ok) => Ok(ok.result),
            BridgeResponse::BridgeFailure(failed) => Err(failed.error.message),
        }
    }
}

impl Desk for CoreDesk {
    fn say(&self, text: &str) -> Result<String, String> {
        let params = json!({ "text": text, "scope": { "permission": "brain:converse" } });
        let said = self.call("brain.say", params)?;
        said["turnId"]
            .as_str()
            .map(str::to_owned)
            .ok_or_else(|| "brain.say named no turn".to_owned())
    }

    fn stop(&self, turn: &str) {
        let params = json!({ "turnId": turn, "scope": { "permission": "brain:converse" } });
        let _ = self.call("brain.stop", params);
    }

    fn waiting(&self) -> Vec<Waiting> {
        let mut items = Vec::new();
        let pending = self.call(
            "perm.pending",
            json!({ "scope": { "permission": "perm:manage" } }),
        );
        if let Ok(pending) = pending {
            items.extend(list(&pending["prompts"]).filter_map(prompt));
            items.extend(list(&pending["approvals"]).filter_map(approval));
        }
        if let Ok(routines) = self.call("routines.list", json!({})) {
            items.extend(list(&routines["held"]).filter_map(held));
        }
        items
    }

    fn offer(&self, device: &str, line_id: &str, text: &str) {
        self.core.phone_line(device, line_id, text);
    }

    fn language(&self) -> Option<String> {
        let chosen = self
            .call("settings.get", json!({ "key": "language" }))
            .ok()?;
        chosen["value"].as_str().map(str::to_owned)
    }

    fn log(&self, entry: Logged) {
        let decision = if entry.allowed { "allowed" } else { "refused" };
        let mut message = format!("{} {decision} phone {}", entry.caller, entry.target);
        let mut fields = Map::new();
        fields.insert("caller".to_owned(), json!(entry.caller));
        fields.insert("permission".to_owned(), json!("phone"));
        fields.insert("decision".to_owned(), json!(decision));
        fields.insert("target".to_owned(), json!(entry.target));
        if let Some(reason) = entry.reason {
            message.push_str(&format!(" ({reason})"));
            fields.insert("reason".to_owned(), json!(reason));
        }
        let level = if entry.allowed {
            LogLevel::Info
        } else {
            LogLevel::Warn
        };
        self.core.log_from("perm", level, message, fields, None);
    }

    fn changed(&self, paired: Option<String>) {
        self.core.phone_changed(paired);
    }

    fn subscribe(&self) -> Receiver<DeskEvent> {
        // A plain subscriber: the phone never counts as a router that answers prompts.
        let heard = self.core.events().subscribe_to(followed);
        let (tell, events) = mpsc::channel();
        let _ = thread::Builder::new()
            .name("desk-phone-events".to_owned())
            .spawn(move || {
                for event in heard {
                    let Some(event) = desk_event(&event) else {
                        continue;
                    };
                    if tell.send(event).is_err() {
                        break;
                    }
                }
            });
        events
    }
}

/// Whether the page's server follows `event`; the rest are not copied for it.
fn followed(event: &BridgeEvent) -> bool {
    matches!(
        event,
        BridgeEvent::BrainTurn(_)
            | BridgeEvent::PermPrompt(_)
            | BridgeEvent::PermApproval(_)
            | BridgeEvent::PermSettled(_)
            | BridgeEvent::RoutinesChanged(_)
    )
}

/// The desk's event as the page's server hears it, if it is one it follows.
fn desk_event(event: &BridgeEvent) -> Option<DeskEvent> {
    match event {
        BridgeEvent::BrainTurn(turn) => {
            let data = &turn.data;
            let kind = json!(data.kind).as_str().unwrap_or_default().to_owned();
            let step = data.tool.as_ref().map(|tool| {
                tool.title
                    .clone()
                    .unwrap_or_else(|| tool.command.to_string())
            });
            Some(DeskEvent::Turn(TurnStep {
                turn: data.turn_id.clone(),
                kind,
                text: data.text.clone().or(step),
            }))
        }
        BridgeEvent::PermPrompt(_)
        | BridgeEvent::PermApproval(_)
        | BridgeEvent::PermSettled(_)
        | BridgeEvent::RoutinesChanged(_) => Some(DeskEvent::Waiting),
        _ => None,
    }
}

fn list(value: &Value) -> impl Iterator<Item = &Value> {
    value.as_array().into_iter().flatten()
}

fn text(value: &Value) -> Option<String> {
    value.as_str().map(str::to_owned)
}

fn prompt(p: &Value) -> Option<Waiting> {
    Some(Waiting {
        id: format!("prompt:{}", p["promptId"].as_str()?),
        kind: "prompt",
        who: text(&p["caller"])?,
        what: text(&p["permission"]["permission"])?,
        target: target_of(&p["permission"]),
    })
}

fn approval(a: &Value) -> Option<Waiting> {
    Some(Waiting {
        id: format!("approval:{}", a["approvalId"].as_str()?),
        kind: "approval",
        who: text(&a["caller"])?,
        what: text(&a["action"])?,
        target: text(&a["target"]),
    })
}

fn held(h: &Value) -> Option<Waiting> {
    Some(Waiting {
        id: format!("held:{}", h["heldId"].as_str()?),
        kind: "held",
        who: text(&h["routineId"])?,
        what: text(&h["title"])?,
        target: None,
    })
}

/// The first path, host, command or id a permission names.
fn target_of(permission: &Value) -> Option<String> {
    ["paths", "hosts", "commands", "ids", "keys", "names"]
        .iter()
        .find_map(|field| permission[field].as_array()?.first()?.as_str())
        .map(str::to_owned)
}
