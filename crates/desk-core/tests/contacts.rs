//! Acceptance tests of #1106: the built-in connector `desk.contacts` (ADR 0482) on desk-sys's
//! `FakeContacts`, never this computer's. The OS is asked only on connect; contacts become `person`
//! items whose note, birthday and photo come only when the person turned each on; reading them
//! needs `data:read` for the source; Eris's `desk.contacts.find` answers the few best matches; and
//! a turn that looked people up keeps no answer in its episode.

mod common;
mod layer;

use std::sync::{Arc, Mutex};
use std::time::Duration;

use common::Echo;
use desk_brain::{
    Brain, BrainFailure, CreateSessionRequest, Lease, LeaseAcquireRequest, LeaseRenewRequest,
    Session, ToolResultRequest, TurnEvent, TurnRequest,
};
use desk_brain_endue::HttpBrain;
use desk_bridge::ErrorCode;
use desk_core::{BrainOptions, RefuseAll};
use desk_sys::contacts::fake::FakeContacts;
use desk_sys::contacts::{Authorization, Contact, ContactsSource};
use layer::Desk;
use layer::fixtures::by_id;
use serde_json::{Value, json};

const ERIS: &str = "agent:eris";
const FIND: &str = "desk.contacts.find";

fn contact(id: &str, name: &str, email: &str, phone: &str, org: Option<&str>) -> Contact {
    Contact {
        id: id.to_owned(),
        name: name.to_owned(),
        emails: vec![email.to_owned()],
        phones: vec![phone.to_owned()],
        org: org.map(str::to_owned),
        note: Some(format!("{name} notes")),
        birthday: Some("--03-14".to_owned()),
        photo: Some(vec![0x89, b'P', b'N', b'G', 1, 2, 3]),
    }
}

/// The person's book: an accountant, a few Kims and a plumber.
fn book() -> Vec<Contact> {
    vec![
        contact(
            "c-mina",
            "Mina Seo",
            "mina@ledger.example",
            "+82 10-1234-5678",
            Some("Ledger & Co"),
        ),
        contact("c-ada", "Ada Kim", "ada@example.com", "010-2222-3333", None),
        contact("c-bo", "Bo Kim", "bo@example.com", "010-4444-5555", None),
        contact("c-cy", "Cy Kim", "cy@example.com", "010-6666-7777", None),
        contact("c-kim", "Kim", "kim@example.com", "010-8888-9999", None),
        contact(
            "c-dan",
            "Dan Kimball",
            "dan@example.com",
            "010-1111-0000",
            None,
        ),
        contact(
            "c-eve",
            "Eve Akim",
            "eve@example.com",
            "010-1212-3434",
            None,
        ),
        contact(
            "c-pip",
            "Pip Lee",
            "pip@pipes.example",
            "02-555-0101",
            Some("Pipes"),
        ),
    ]
}

fn source(answer: Authorization) -> Arc<FakeContacts> {
    let fake = FakeContacts::new()
        .with_authorization(Authorization::NotDetermined)
        .with_answer(answer)
        .with_contacts(book());
    Arc::new(fake)
}

/// A desk over `contacts` whose person refuses every prompt, so a call that needs one fails.
fn desk_over(tag: &str, contacts: &Arc<FakeContacts>) -> Desk {
    let shared: Arc<dyn ContactsSource> = contacts.clone();
    Desk::built(tag, |core, _| {
        core.with_contacts(shared).with_prompter(RefuseAll)
    })
}

fn people(desk: &Desk) -> Vec<Value> {
    desk.items(json!({ "kinds": ["person"] }))
}

/// Connect, then sync once.
fn connected(tag: &str, settings: Value) -> (Desk, Arc<FakeContacts>) {
    let contacts = source(Authorization::Authorized);
    let desk = desk_over(tag, &contacts);
    desk.connect(json!({ "connector": "desk.contacts", "settings": settings }))
        .unwrap();
    desk.tick();
    (desk, contacts)
}

/// cmd.invoke as Eris, then the cmd.answered that follows: its data.
fn find(desk: &Desk, args: Value) -> Value {
    let scope = json!({ "permission": "cmd:invoke", "ids": [FIND] });
    let params = json!({ "id": FIND, "args": args, "scope": scope });
    desk.ok(ERIS, "cmd.invoke", params);
    loop {
        let delivery = desk.seen.recv_timeout(Duration::from_secs(10));
        let event = serde_json::to_value(delivery.expect("no cmd.answered within 10 s").event);
        let event = event.unwrap();
        assert_ne!(
            event["event"], "perm.approval",
            "the find waits for no card"
        );
        if event["event"] == "cmd.answered" {
            assert_eq!(event["data"]["ok"], true, "{event}");
            return event["data"]["result"].clone();
        }
    }
}

fn names(found: &Value) -> Vec<String> {
    let people = found["people"].as_array().unwrap();
    people
        .iter()
        .map(|p| p["name"].as_str().unwrap().to_owned())
        .collect()
}

#[test]
fn connecting_desk_contacts_asks_the_os_and_brings_people_in() {
    let contacts = source(Authorization::Authorized);
    let desk = desk_over("contacts-connect", &contacts);
    // Listed before it is connected, with its three settings, all off.
    let listed = desk.connectors();
    let settings = &by_id(&listed, "desk.contacts")["instanceSettings"];
    for key in ["notes", "birthdays", "photos"] {
        assert_eq!(settings[key]["kind"], "boolean", "{settings}");
        assert_eq!(settings[key]["default"], false, "{settings}");
    }
    assert_eq!(contacts.asked(), 0, "nothing asks the OS before connect");

    desk.connect(json!({ "connector": "desk.contacts" }))
        .unwrap();
    assert_eq!(contacts.asked(), 1);
    desk.tick();
    let items = people(&desk);
    assert_eq!(items.len(), book().len(), "{items:?}");
    let mina = by_id(&items, "c-mina");
    assert_eq!(mina["kind"], "person");
    assert_eq!(mina["title"], "Mina Seo");
    assert_eq!(mina["emails"], json!(["mina@ledger.example"]));
    assert_eq!(mina["phones"], json!(["+82 10-1234-5678"]));
    assert_eq!(mina["org"], "Ledger & Co");
    assert_eq!(
        mina["source"],
        json!({ "connector": "desk.contacts", "instance": "default" })
    );
    for absent in ["body", "raw"] {
        assert!(mina[absent].is_null(), "{absent} came in: {mina}");
    }
    // A later sync does not ask again.
    desk.clock.advance(1_000);
    desk.tick();
    assert_eq!(contacts.asked(), 1);
}

#[test]
fn a_refusal_leaves_the_instance_in_error() {
    let contacts = source(Authorization::Denied);
    let desk = desk_over("contacts-refused", &contacts);
    let refused = desk
        .connect(json!({ "connector": "desk.contacts" }))
        .unwrap_err();
    assert_eq!(refused.code, ErrorCode::PermissionDenied);
    assert!(refused.message.contains("Contacts"), "{}", refused.message);
    let instances = desk.instances("desk.contacts");
    assert_eq!(instances[0]["status"]["state"], "error", "{instances:?}");
    desk.tick();
    assert!(people(&desk).is_empty());
    assert_eq!(contacts.reads(), 0);
}

#[test]
fn each_extra_field_is_the_persons_choice() {
    let all = json!({ "notes": true, "birthdays": true, "photos": true });
    let (desk, _) = connected("contacts-fields", all);
    let items = people(&desk);
    let mina = by_id(&items, "c-mina");
    assert_eq!(mina["body"], "Mina Seo notes");
    assert_eq!(mina["raw"]["birthday"], "--03-14");
    let photo = mina["raw"]["photo"].as_str().unwrap();
    assert!(photo.starts_with("data:image/png;base64,"), "{photo}");

    // Only the birthday.
    let (desk, _) = connected("contacts-birthday", json!({ "birthdays": true }));
    let items = people(&desk);
    let mina = by_id(&items, "c-mina");
    assert_eq!(mina["raw"], json!({ "birthday": "--03-14" }));
    assert!(mina["body"].is_null());

    // Anything else is refused.
    let contacts = source(Authorization::Authorized);
    let desk = desk_over("contacts-bad-setting", &contacts);
    let bad = desk.connect(json!({ "connector": "desk.contacts", "settings": { "notes": "yes" } }));
    assert_eq!(bad.unwrap_err().code, ErrorCode::InvalidParams);
    let bad = desk.connect(json!({ "connector": "desk.contacts", "settings": { "spouse": true } }));
    assert_eq!(bad.unwrap_err().code, ErrorCode::InvalidParams);
    assert_eq!(contacts.asked(), 0);
}

#[test]
fn reading_needs_data_read_for_the_source() {
    let (desk, _) = connected("contacts-read", json!({}));
    let calendar = json!({ "permission": "data:read", "sources": ["desk.calendar"] });
    let contacts =
        json!({ "permission": "data:read", "kinds": ["person"], "sources": ["desk.contacts"] });
    let query = |caller: &str, scope: &Value| {
        let params = json!({ "query": { "kinds": ["person"] }, "scope": scope });
        desk.call(caller, "data.query", params)
    };
    // No grant: refused.
    let refused = query("example.mailer", &contacts).unwrap_err();
    assert_eq!(refused.code, ErrorCode::PermissionDenied);
    // A grant for another source reads no person.
    desk.grant("example.other", calendar.clone());
    let other = query("example.other", &calendar).unwrap();
    assert_eq!(other["items"], json!([]), "{other}");
    assert!(query("example.other", &contacts).is_err());
    // For desk.contacts, the people.
    desk.grant("example.mailer", contacts.clone());
    let read = query("example.mailer", &contacts).unwrap();
    assert_eq!(read["items"].as_array().unwrap().len(), book().len());
}

#[test]
fn find_answers_the_few_best_matches() {
    let (desk, _) = connected("contacts-find", json!({}));
    // Listed among Eris's tools while connected: read only.
    let tools = desk.ok(ERIS, "cmd.tools", json!({}));
    let tools = tools["tools"].as_array().unwrap();
    let tool = tools
        .iter()
        .find(|t| t["command"] == FIND)
        .expect("find is a tool");
    assert_eq!(tool["readOnly"], true, "{tool}");

    // By name: the exact one first, then name starts, then word starts, then the rest.
    let kims = find(&desk, json!({ "text": "kim" }));
    assert_eq!(
        names(&kims),
        ["Kim", "Ada Kim", "Bo Kim", "Cy Kim", "Dan Kimball"]
    );
    assert_eq!(kims["more"], 1, "Eve Akim matched past the limit");
    assert_eq!(kims["from"], "contacts");
    let three = find(&desk, json!({ "text": "kim", "limit": 3 }));
    assert_eq!((names(&three).len(), three["more"].clone()), (3, json!(3)));

    // By organisation, address and a number written another way.
    assert_eq!(
        names(&find(&desk, json!({ "text": "ledger" }))),
        ["Mina Seo"]
    );
    assert_eq!(
        names(&find(&desk, json!({ "text": "pipes.example" }))),
        ["Pip Lee"]
    );
    let number = find(&desk, json!({ "text": "010 1234 5678" }));
    assert_eq!(names(&number), ["Mina Seo"]);
    assert_eq!(
        number["people"][0]["emails"],
        json!(["mina@ledger.example"])
    );
    assert!(number["people"][0]["photo"].is_null());

    // Never more than ten, however asked; nothing for no words.
    let scope = json!({ "permission": "cmd:invoke", "ids": [FIND] });
    let many = json!({ "id": FIND, "args": { "text": "kim", "limit": 50 }, "scope": scope });
    let refused = desk.call(ERIS, "cmd.invoke", many).unwrap_err();
    assert_eq!(refused.code, ErrorCode::InvalidParams);
    let empty = json!({ "id": FIND, "args": { "text": "" }, "scope": scope });
    let refused = desk.call(ERIS, "cmd.invoke", empty).unwrap_err();
    assert_eq!(refused.code, ErrorCode::InvalidParams);

    // Gone with the instance.
    let scope = json!({ "permission": "connector:manage" });
    let params = json!({ "connector": "desk.contacts", "instance": "default", "scope": scope });
    desk.ok("desk", "connector.disconnect", params);
    let tools = desk.ok(ERIS, "cmd.tools", json!({}));
    assert!(
        !tools["tools"]
            .as_array()
            .unwrap()
            .iter()
            .any(|t| t["command"] == FIND)
    );
}

/// brain-echo, except that "who is X" runs desk.contacts.find for X through desk-run, then says
/// what came back.
struct LooksUp {
    inner: HttpBrain,
    results: Mutex<Vec<Value>>,
}

fn event(value: Value) -> TurnEvent {
    serde_json::from_value(value).unwrap()
}

impl Brain for LooksUp {
    fn create_session(&self, r: &CreateSessionRequest) -> Result<Session, BrainFailure> {
        self.inner.create_session(r)
    }
    fn get_session(&self, s: &str) -> Result<Session, BrainFailure> {
        self.inner.get_session(s)
    }
    fn get_lease(&self, s: &str) -> Result<Lease, BrainFailure> {
        self.inner.get_lease(s)
    }
    fn acquire_lease(&self, s: &str, r: &LeaseAcquireRequest) -> Result<Lease, BrainFailure> {
        self.inner.acquire_lease(s, r)
    }
    fn renew_lease(&self, s: &str, l: &str, r: &LeaseRenewRequest) -> Result<Lease, BrainFailure> {
        self.inner.renew_lease(s, l, r)
    }
    fn release_lease(&self, s: &str, l: &str) -> Result<(), BrainFailure> {
        self.inner.release_lease(s, l)
    }
    fn create_turn(
        &self,
        _: &str,
        request: &TurnRequest,
        on: &mut dyn FnMut(TurnEvent),
    ) -> Result<(), BrainFailure> {
        let text = request.message.content[0].text.clone();
        let who = text.strip_prefix("who is ").unwrap_or(&text);
        on(event(json!({ "type": "turn.started", "turnId": "turn1" })));
        on(event(
            json!({ "type": "tool.call", "turnId": "turn1", "call": {
            "callId": "c1", "name": "desk-run",
            "arguments": { "command": FIND, "args": { "text": who } } } }),
        ));
        on(event(
            json!({ "type": "turn.completed", "turnId": "turn1", "stopReason": "tool_call" }),
        ));
        Ok(())
    }
    fn submit_tool_result(
        &self,
        _: &str,
        turn: &str,
        request: &ToolResultRequest,
        on: &mut dyn FnMut(TurnEvent),
    ) -> Result<(), BrainFailure> {
        self.results.lock().unwrap().push(request.output.clone());
        let output = serde_json::to_string(&request.output).unwrap();
        let said = format!("Here: {output}");
        on(event(
            json!({ "type": "text.delta", "turnId": turn, "text": said }),
        ));
        on(event(
            json!({ "type": "turn.completed", "turnId": turn, "stopReason": "end_turn" }),
        ));
        Ok(())
    }
}

#[test]
fn a_turn_that_looked_people_up_keeps_no_answer_in_its_episode() {
    let echo = Echo::start();
    let brain = Arc::new(LooksUp {
        inner: HttpBrain::new(echo.url()).unwrap(),
        results: Mutex::default(),
    });
    let contacts = source(Authorization::Authorized);
    let shared: Arc<dyn ContactsSource> = contacts.clone();
    let looks_up: Arc<dyn Brain> = brain.clone();
    let desk = Desk::built("contacts-episode", |core, data| {
        let options = BrainOptions {
            retry: Duration::from_millis(50),
            ..BrainOptions::default()
        };
        core.with_contacts(shared)
            .with_prompter(RefuseAll)
            .with_memory_dir(data.join("memory"))
            .with_brain(looks_up, options)
    });
    desk.core.route_tools();
    desk.connect(json!({ "connector": "desk.contacts" }))
        .unwrap();
    desk.tick();
    for permission in ["brain:converse", "memory:read"] {
        desk.grant("desk", json!({ "permission": permission }));
    }

    let params = json!({ "text": "who is mina", "scope": { "permission": "brain:converse" } });
    let turn = desk.ok("desk", "brain.say", params)["turnId"].clone();
    loop {
        let (_, data) = desk.wait_for("brain.turn");
        let ended = ["completed", "error"].contains(&data["kind"].as_str().unwrap_or_default());
        if data["turnId"] == turn && ended {
            assert_eq!(data["kind"], "completed", "{data}");
            break;
        }
    }
    // The brain had the answer, marked as from the contacts.
    let results = brain.results.lock().unwrap().clone();
    let said = serde_json::to_string(&results).unwrap();
    assert!(said.contains("mina@ledger.example"), "{said}");
    assert!(said.contains(r#""from":"contacts""#), "{said}");

    let params = json!({ "kind": "episode", "scope": { "permission": "memory:read" } });
    let episodes = desk.ok("desk", "memory.list", params)["entries"].clone();
    assert_eq!(episodes.as_array().unwrap().len(), 1, "{episodes}");
    let episode = &episodes[0];
    assert_eq!(episode["asked"], "who is mina");
    assert_eq!(episode["answered"], "(answered from the contacts)");
    assert_eq!(episode["steps"][0]["command"], FIND, "{episode}");
    assert!(!episode.to_string().contains("ledger"), "{episode}");
}
