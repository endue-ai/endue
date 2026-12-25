//! messenger.* (ADR 0960): the person's messenger chat, used by the runtime alone through the host
//! the boot attaches (`Core::set_messenger`); messenger.line and messenger.changed reach the runtime
//! alone; a film is a turn's replay, handed over as a file that is gone after the send.

use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use desk_bridge::{
    BridgeError, BridgeEvent, BridgeRequest, BridgeResponse, ErrorCode, MessengerChoice,
    MessengerLineData, MessengerLineKind, MessengerService, MessengerState, MessengerStatus,
};
use desk_core::{Core, MessengerHost, MessengerMessage, MessengerRefusal, MessengerShown, Roots};
use serde_json::{Value, json};

/// A PNG's first bytes in base64.
const PNG: &str = "iVBORw0KGgo=";

/// A message's number, its new words and its buttons.
type Edit = (u64, Option<String>, Vec<MessengerChoice>);

/// A host that keeps what it was asked and refuses with `refusal` when it has one.
#[derive(Default)]
struct Host {
    refusal: Mutex<Option<MessengerRefusal>>,
    sent: Mutex<Vec<MessengerMessage>>,
    edits: Mutex<Vec<Edit>>,
    tokens: Mutex<Vec<String>>,
}

impl Host {
    fn answer(&self) -> Result<MessengerStatus, MessengerRefusal> {
        match *self.refusal.lock().unwrap() {
            Some(refusal) => Err(refusal),
            None => Ok(self.status()),
        }
    }
}

impl MessengerHost for Host {
    fn status(&self) -> MessengerStatus {
        MessengerStatus {
            service: MessengerService::Telegram,
            state: MessengerState::Off,
            bot: None,
            person: None,
            pairing: None,
            problem: None,
        }
    }

    fn connect(&self, token: &str) -> Result<MessengerStatus, MessengerRefusal> {
        self.tokens.lock().unwrap().push(token.to_owned());
        self.answer()
    }

    fn pair(&self) -> Result<MessengerStatus, MessengerRefusal> {
        self.answer()
    }

    fn disconnect(&self) -> MessengerStatus {
        self.status()
    }

    fn send(&self, message: &MessengerMessage) -> Result<u64, MessengerRefusal> {
        self.sent.lock().unwrap().push(message.clone());
        self.answer().map(|_| 41)
    }

    fn edit(
        &self,
        id: u64,
        text: Option<&str>,
        choices: &[MessengerChoice],
    ) -> Result<(), MessengerRefusal> {
        let edit = (id, text.map(str::to_owned), choices.to_vec());
        self.edits.lock().unwrap().push(edit);
        self.answer().map(|_| ())
    }

    fn typing(&self) -> Result<(), MessengerRefusal> {
        self.answer().map(|_| ())
    }
}

fn home() -> PathBuf {
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let home = std::env::temp_dir().join(format!("desk-messenger-host-{nanos}"));
    std::fs::create_dir_all(&home).unwrap();
    home
}

fn call(core: &Core, caller: &str, method: &str, params: Value) -> Result<Value, BridgeError> {
    let request = json!({ "id": 1, "method": method, "params": params });
    let request: BridgeRequest = serde_json::from_value(request).unwrap();
    match core.handle(caller, request) {
        BridgeResponse::BridgeSuccess(ok) => Ok(ok.result),
        BridgeResponse::BridgeFailure(failed) => Err(failed.error),
    }
}

/// Every method with parameters it takes.
fn methods() -> Vec<(&'static str, Value)> {
    vec![
        ("messenger.status", json!({})),
        (
            "messenger.connect",
            json!({ "token": "123456:AAabcdefghijklmnopqrstuvwxyz0123456" }),
        ),
        ("messenger.pair", json!({})),
        ("messenger.send", json!({ "text": "네, Mac에서 할게요." })),
        (
            "messenger.edit",
            json!({ "messageId": 41, "text": "보냈어요" }),
        ),
        ("messenger.typing", json!({})),
        ("messenger.disconnect", json!({})),
    ]
}

#[test]
fn the_chat_is_the_runtimes_alone() {
    let core = Core::new(Roots { home: home() });
    for (method, params) in methods() {
        let none = call(&core, "desk", method, params).unwrap_err();
        assert_eq!(none.code, ErrorCode::Unsupported, "{method} without a host");
    }
    let host = Arc::new(Host::default());
    core.set_messenger(host.clone());
    for caller in [
        "endue.notes",
        "agent:eris",
        "cli",
        "mcp:notes",
        "routine:daily",
    ] {
        for (method, params) in methods() {
            let refused = call(&core, caller, method, params).unwrap_err();
            assert_eq!(
                refused.code,
                ErrorCode::PermissionDenied,
                "{caller} {method}"
            );
        }
    }
    assert!(host.sent.lock().unwrap().is_empty());
    assert!(host.tokens.lock().unwrap().is_empty());
    for (method, params) in methods() {
        call(&core, "desk", method, params).unwrap_or_else(|e| panic!("{method}: {e:?}"));
    }
}

#[test]
fn a_message_goes_with_its_picture_and_buttons() {
    let core = Core::new(Roots { home: home() });
    let host = Arc::new(Host::default());
    core.set_messenger(host.clone());
    let params = json!({
        "text": "이렇게 보낼까요?",
        "picture": { "image": PNG, "width": 320, "height": 200 },
        "choices": [{ "id": "yes", "label": "보내기" }],
        "quiet": true,
    });
    let sent = call(&core, "desk", "messenger.send", params).unwrap();
    assert_eq!(sent, json!({ "messageId": 41 }));
    let message = host.sent.lock().unwrap()[0].clone();
    assert_eq!(
        message.shown,
        MessengerShown::Picture(b"\x89PNG\r\n\x1a\n".to_vec())
    );
    assert_eq!(
        (message.choices[0].id.as_str(), message.quiet),
        ("yes", true)
    );

    for image in ["not base64!", "SGVsbG8="] {
        let picture = json!({ "image": image, "width": 1, "height": 1 });
        let params = json!({ "text": "a", "picture": picture });
        let refused = call(&core, "desk", "messenger.send", params).unwrap_err();
        assert_eq!(refused.code, ErrorCode::InvalidParams, "{image}");
    }
    // Words alone are left out: the message keeps its own, and its buttons go.
    call(&core, "desk", "messenger.edit", json!({ "messageId": 41 })).unwrap();
    assert_eq!(host.edits.lock().unwrap()[0], (41, None, Vec::new()));
}

#[test]
fn a_film_of_no_replay_is_not_found_and_sends_nothing() {
    let core = Core::new(Roots { home: home() });
    let host = Arc::new(Host::default());
    core.set_messenger(host.clone());
    for turn in ["turn-1", "../../etc", "a/b"] {
        let params = json!({ "text": "한 일이에요", "film": { "turnId": turn } });
        let refused = call(&core, "desk", "messenger.send", params).unwrap_err();
        assert_eq!(refused.code, ErrorCode::NotFound, "{turn}");
    }
    assert!(host.sent.lock().unwrap().is_empty());
}

#[test]
fn a_refusal_says_what_the_person_can_do_and_never_the_token() {
    use MessengerRefusal as R;
    let core = Core::new(Roots { home: home() });
    let host = Arc::new(Host::default());
    core.set_messenger(host.clone());
    let cases = [
        (R::Token, ErrorCode::InvalidValue),
        (R::Taken, ErrorCode::AlreadyExists),
        (R::Offline, ErrorCode::Offline),
        (R::NoBot, ErrorCode::InvalidValue),
        (R::NoChat, ErrorCode::InvalidValue),
        (R::NoKeychain, ErrorCode::Unsupported),
    ];
    for (refusal, code) in cases {
        *host.refusal.lock().unwrap() = Some(refusal);
        let params = json!({ "token": "123456:AAabcdefghijklmnopqrstuvwxyz0123456" });
        let refused = call(&core, "desk", "messenger.connect", params).unwrap_err();
        assert_eq!(refused.code, code, "{refusal:?}");
        assert!(!refused.message.contains("AAabc"), "{}", refused.message);
    }
}

#[test]
fn what_the_person_sent_reaches_the_runtime_alone() {
    let core = Core::new(Roots { home: home() });
    let events = core.events().subscribe_addressed();
    core.messenger_line(MessengerLineData {
        kind: MessengerLineKind::Text,
        message_id: 11,
        text: Some("견적서 보내줘".to_owned()),
        choice: None,
        late: None,
    });
    core.messenger_changed(true);
    core.messenger_changed(false);
    let mut heard = Vec::new();
    while heard.len() < 3 {
        let event = events.recv_timeout(Duration::from_secs(5)).unwrap();
        match &event.event {
            BridgeEvent::MessengerLine(line) => {
                heard.push(line.data.text.clone().unwrap());
                assert_eq!(event.to.as_deref(), Some(["desk".to_owned()].as_slice()));
            }
            BridgeEvent::MessengerChanged(changed) => {
                heard.push(format!("{:?}", changed.data.paired));
                assert_eq!(event.to.as_deref(), Some(["desk".to_owned()].as_slice()));
            }
            _ => {}
        }
    }
    assert_eq!(heard, ["견적서 보내줘", "Some(true)", "None"]);
}
