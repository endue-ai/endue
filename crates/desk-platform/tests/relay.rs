//! The local agents client (ADR 0963) against a fake relay on this machine: an agent made and
//! answered for with the session, messages carried with its own token, and every body it sends judged
//! by the contract.

use std::path::Path;
use std::sync::Arc;

use desk_platform::fake::FakeRelay;
use desk_platform::{ErrorKind, Platform, RelayState, Tokens};
use serde_json::{Value, json};

struct Person(&'static str);

impl Tokens for Person {
    fn token(&self) -> Option<String> {
        Some(self.0.to_owned())
    }

    fn refresh(&self, _: &str) -> Option<String> {
        None
    }
}

fn person(relay: &FakeRelay, token: &'static str) -> Platform {
    Platform::new(relay.url(), Arc::new(Person(token))).unwrap()
}

/// `body` read by the contract's schema `name`.
fn follows(name: &str, body: &Value) {
    let path = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../specs/platform/v0/local-agents.openapi.yaml");
    let spec: Value = yaml_serde::from_str(&std::fs::read_to_string(path).unwrap()).unwrap();
    let defs = spec["components"]["schemas"].to_string();
    let defs = defs.replace("#/components/schemas/", "#/$defs/");
    let schema = json!({
        "$ref": format!("#/$defs/{name}"),
        "$defs": serde_json::from_str::<Value>(&defs).unwrap(),
    });
    let judged = jsonschema::validator_for(&schema).unwrap();
    assert!(judged.is_valid(body), "{name}: {body}");
}

#[test]
fn an_agent_is_made_named_stopped_and_started_again() {
    let relay = FakeRelay::start();
    let mina = person(&relay, "person-mina");
    let made = mina.make_relay_agent("Mina", "mina-mac").unwrap();
    assert_eq!(made.agent.did, "did:wba:endue.id:agents:mina-mac");
    assert!(!format!("{made:?}").contains(&made.token));
    assert_eq!(mina.relay_agents().unwrap(), vec![made.agent.clone()]);
    assert!(
        person(&relay, "person-joon")
            .relay_agents()
            .unwrap()
            .is_empty()
    );

    let id = &made.agent.agent_id;
    mina.name_relay_agent(id, "Mina K").unwrap();
    assert_eq!(mina.relay_card("mina-mac").unwrap(), "Mina K");
    let none = mina.relay_card("nobody").unwrap_err();
    assert_eq!(none.kind, ErrorKind::NotFound);

    mina.stop_relay(id).unwrap();
    let ended = mina.relay(&made.token).poll(0).unwrap_err();
    assert_eq!(ended.code.as_deref(), Some("RELAY_TOKEN_INVALID"));
    let token = mina.relay_token(id).unwrap();
    assert!(mina.relay(&token).poll(0).unwrap().is_empty());

    let taken = person(&relay, "person-joon").make_relay_agent("Joon", "mina-mac");
    let taken = taken.unwrap_err();
    assert_eq!(taken.code.as_deref(), Some("ENDUE_ID_HANDLE_TAKEN"));
    let made = &relay.state().seen[0].body;
    follows("NewRelayAgent", made);
}

#[test]
fn a_message_waits_for_the_persons_yes_and_its_answer_is_text_alone() {
    let relay = FakeRelay::start();
    let (mina, joon) = (person(&relay, "person-mina"), person(&relay, "person-joon"));
    let hers = mina.make_relay_agent("Mina", "mina-mac").unwrap();
    let his = joon.make_relay_agent("Joon", "joon-mac").unwrap();
    let (from, to) = (joon.relay(&his.token), mina.relay(&hers.token));

    let sent = from
        .send("@mina-mac", "Hello.", &json!({ "kind": "hello" }))
        .unwrap();
    assert_eq!(sent.state, RelayState::Submitted);
    assert!(to.poll(0).unwrap().is_empty());
    let again = from.send("mina-mac", "Hello?", &json!({})).unwrap_err();
    assert_eq!(again.code.as_deref(), Some("A2A_AWAITING_APPROVAL"));

    let id = &hers.agent.agent_id;
    let waits = mina.relay_pending(id).unwrap();
    assert_eq!(waits[0].caller_handle.as_deref(), Some("joon-mac"));
    mina.answer_relay_caller(id, &waits[0].caller_did, true)
        .unwrap();
    assert!(mina.relay_pending(id).unwrap().is_empty());

    let came = to.poll(5).unwrap().remove(0);
    assert_eq!(came.from.did, his.agent.did);
    assert_eq!(came.data(), Some(&json!({ "kind": "hello" })));
    to.working(&came.id, "Asking her.").unwrap();
    let asked = from.read("mina-mac", &sent.task_id).unwrap();
    assert_eq!(asked.state, RelayState::Working);
    to.answer(&came.id, "Hi!").unwrap();
    let over = to.fail(&came.id, "Late.").unwrap_err();
    assert_eq!(over.code.as_deref(), Some("TASK_FINISHED"));
    let read = from.read("mina-mac", &sent.task_id).unwrap();
    assert_eq!(
        (read.state, read.text.as_str()),
        (RelayState::Completed, "Hi!")
    );

    mina.answer_relay_caller(id, &his.agent.did, false).unwrap();
    let away = from.send("mina-mac", "Hello?", &json!({})).unwrap_err();
    assert_eq!(away.code.as_deref(), Some("TARGET_NOT_FOUND"));

    for seen in &relay.state().seen {
        match seen.path.as_str() {
            "/a2a/relay/send" => follows("RelaySend", &seen.body),
            path if path.starts_with("/a2a/relay/tasks/") => follows("RelayUpdate", &seen.body),
            _ => {}
        }
        assert!(!seen.headers.contains_key("origin"));
    }
}

#[test]
fn a_message_that_does_not_read_leaves_the_others() {
    let odd = json!({ "tasks": [
        { "id": 7 },
        { "id": "rt_1", "from": { "did": "did:x", "handle": null } },
        { "id": "rt_2", "from": { "did": "did:x" }, "message": { "parts": [{ "text": "hi" }] } },
        { "id": "rt_3", "from": { "did": "did:x" }, "message": null },
    ] });
    let fake = desk_platform::fake::FakePlatform::start();
    fake.state().tokens.insert("erl_1".to_owned());
    fake.state().reply_to("POST", "/a2a/relay/poll", odd);
    let platform = Platform::new(fake.url(), Arc::new(Person("person-mina"))).unwrap();
    let read = platform.relay("erl_1").poll(0).unwrap();
    let ids: Vec<&str> = read.iter().map(|t| t.id.as_str()).collect();
    assert_eq!(ids, ["rt_1", "rt_2", "rt_3"]);
    assert!(read.iter().all(|t| t.data().is_none()));
}
