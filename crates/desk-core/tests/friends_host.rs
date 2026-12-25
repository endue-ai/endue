//! friends.* (ADR 0963): the Erises of the person's friends, used by the runtime alone through the host
//! the boot attaches (`Core::set_friends`); what a friend's Eris wrote reaches the runtime alone.

use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use desk_bridge::{
    BridgeError, BridgeEvent, BridgeRequest, BridgeResponse, ErrorCode, Friend, FriendMessage,
    FriendsAnsweredData, FriendsState, FriendsStatus, FriendsUnanswered,
};
use desk_core::{Core, FriendsHost, FriendsRefusal, FriendsReply, Roots};
use serde_json::{Value, json};

const JIMIN: &str = "did:wba:endue.id:agents:eris-b";

/// A host that keeps what it was asked and refuses with `refusal` when it has one.
#[derive(Default)]
struct Host {
    refusal: Mutex<Option<FriendsRefusal>>,
    asked: Mutex<Vec<String>>,
    replies: Mutex<Vec<(String, FriendsReply)>>,
}

impl Host {
    fn answer(&self, asked: String) -> Result<FriendsStatus, FriendsRefusal> {
        self.asked.lock().unwrap().push(asked);
        match *self.refusal.lock().unwrap() {
            Some(refusal) => Err(refusal),
            None => Ok(self.status()),
        }
    }
}

impl FriendsHost for Host {
    fn status(&self) -> FriendsStatus {
        FriendsStatus {
            state: FriendsState::Off,
            me: None,
            friends: Vec::new(),
            waiting: Vec::new(),
            asked: Vec::new(),
            problem: None,
        }
    }

    fn turn_on(&self, name: &str, handle: Option<&str>) -> Result<FriendsStatus, FriendsRefusal> {
        self.answer(format!("on {name} {handle:?}"))
    }

    fn turn_off(&self, forget: bool) -> FriendsStatus {
        self.asked.lock().unwrap().push(format!("off {forget}"));
        self.status()
    }

    fn add(&self, handle: &str) -> Result<FriendsStatus, FriendsRefusal> {
        self.answer(format!("add {handle}"))
    }

    fn answer(&self, id: &str, accept: bool) -> Result<FriendsStatus, FriendsRefusal> {
        self.answer(format!("answer {id} {accept}"))
    }

    fn free_times(&self, id: &str, told: bool) -> Result<FriendsStatus, FriendsRefusal> {
        self.answer(format!("free {id} {told}"))
    }

    fn remove(&self, id: &str) -> Result<FriendsStatus, FriendsRefusal> {
        self.answer(format!("remove {id}"))
    }

    fn send(
        &self,
        to: &str,
        message: &FriendMessage,
        until: Option<&str>,
    ) -> Result<String, FriendsRefusal> {
        let message = serde_json::to_value(message).unwrap();
        self.answer(format!("send {to} {} {until:?}", message["kind"]))
            .map(|_| "t-1".to_owned())
    }

    fn reply(&self, task: &str, reply: &FriendsReply) -> Result<(), FriendsRefusal> {
        let kept = (task.to_owned(), reply.clone());
        self.replies.lock().unwrap().push(kept);
        self.answer(format!("reply {task}")).map(|_| ())
    }
}

fn home() -> PathBuf {
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let home = std::env::temp_dir().join(format!("desk-friends-host-{nanos}"));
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

fn kept(yes: bool) -> Value {
    json!({ "kind": "meet.kept", "meet": "m-1", "kept": yes })
}

/// Every method with parameters it takes.
fn methods() -> Vec<(&'static str, Value)> {
    vec![
        ("friends.status", json!({})),
        (
            "friends.turnOn",
            json!({ "name": "하늘", "handle": "eris-a" }),
        ),
        ("friends.add", json!({ "handle": "eris-b" })),
        ("friends.answer", json!({ "id": JIMIN, "accept": true })),
        ("friends.update", json!({ "id": JIMIN, "freeTimes": false })),
        (
            "friends.send",
            json!({ "to": JIMIN, "message": kept(true) }),
        ),
        ("friends.reply", json!({ "task": "rt_1", "waiting": true })),
        ("friends.remove", json!({ "id": JIMIN })),
        ("friends.turnOff", json!({})),
    ]
}

#[test]
fn friends_are_the_runtimes_alone() {
    let core = Core::new(Roots { home: home() });
    for (method, params) in methods() {
        let none = call(&core, "desk", method, params).unwrap_err();
        assert_eq!(none.code, ErrorCode::Unsupported, "{method} without a host");
    }
    let host = Arc::new(Host::default());
    core.set_friends(host.clone());
    for caller in [
        "endue.calendar",
        "agent:eris",
        "cli",
        "mcp:notes",
        "routine:daily",
        "messenger:telegram",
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
    assert!(host.asked.lock().unwrap().is_empty());
    for (method, params) in methods() {
        call(&core, "desk", method, params).unwrap_or_else(|e| panic!("{method}: {e:?}"));
    }
    let asked = host.asked.lock().unwrap().clone();
    assert_eq!(asked[0], "on 하늘 Some(\"eris-a\")");
    assert_eq!(asked[3], format!("free {JIMIN} false"));
    assert_eq!(asked[4], format!("send {JIMIN} \"meet.kept\" None"));
    assert_eq!(asked.last().unwrap(), "off false", "the friends stay");
}

#[test]
fn a_reply_is_a_message_a_wait_or_a_no() {
    let core = Core::new(Roots { home: home() });
    let host = Arc::new(Host::default());
    core.set_friends(host.clone());
    let ok = json!({ "kind": "ok" });
    for params in [
        json!({ "task": "rt_1", "message": ok }),
        json!({ "task": "rt_2", "waiting": true }),
        json!({ "task": "rt_3" }),
        // The answer is there: nobody is asked any more.
        json!({ "task": "rt_4", "message": ok, "waiting": true }),
    ] {
        call(&core, "desk", "friends.reply", params).unwrap();
    }
    let said = FriendsReply::Message(serde_json::from_value(ok).unwrap());
    let replies = host.replies.lock().unwrap().clone();
    let replies: Vec<FriendsReply> = replies.into_iter().map(|(_, r)| r).collect();
    let wanted = [said.clone(), FriendsReply::Waiting, FriendsReply::No, said];
    assert_eq!(replies, wanted);
}

#[test]
fn a_refusal_says_what_the_person_can_do() {
    use FriendsRefusal as R;
    let core = Core::new(Roots { home: home() });
    let host = Arc::new(Host::default());
    core.set_friends(host.clone());
    let cases = [
        (R::SignedOut, ErrorCode::SignedOut),
        (R::Taken, ErrorCode::AlreadyExists),
        (R::Handle, ErrorCode::InvalidValue),
        (R::Nobody, ErrorCode::NotFound),
        (R::Unknown, ErrorCode::InvalidValue),
        (R::Refused, ErrorCode::PermissionDenied),
        (R::Offline, ErrorCode::Offline),
        (R::NoKeychain, ErrorCode::Unsupported),
    ];
    for (refusal, code) in cases {
        *host.refusal.lock().unwrap() = Some(refusal);
        let refused = call(
            &core,
            "desk",
            "friends.add",
            json!({ "handle": "nobody-here" }),
        );
        assert_eq!(refused.unwrap_err().code, code, "{refusal:?}");
    }
}

#[test]
fn what_a_friend_wrote_reaches_the_runtime_alone() {
    let core = Core::new(Roots { home: home() });
    let events = core.events().subscribe_addressed();
    let from: Friend = serde_json::from_value(json!({
        "id": JIMIN, "handle": "eris-b", "name": "지민",
        "since": "2026-12-24T03:02:00Z", "freeTimes": true,
    }))
    .unwrap();
    let message = serde_json::from_value(kept(true)).unwrap();
    core.friends_message("rt_1".to_owned(), from, message);
    core.friends_answered(FriendsAnsweredData {
        task: "t-1".to_owned(),
        message: None,
        waiting: None,
        problem: Some(FriendsUnanswered::Late),
    });
    core.friends_changed(Some(JIMIN.to_owned()));
    let mut heard = Vec::new();
    while heard.len() < 3 {
        let event = events.recv_timeout(Duration::from_secs(5)).unwrap();
        let said = match &event.event {
            BridgeEvent::FriendsMessage(e) => format!("{} {}", e.data.task, e.data.from.name),
            BridgeEvent::FriendsAnswered(e) => format!("{} {:?}", e.data.task, e.data.problem),
            BridgeEvent::FriendsChanged(e) => format!("{:?}", e.data.known),
            _ => continue,
        };
        heard.push(said);
        assert_eq!(event.to.as_deref(), Some(["desk".to_owned()].as_slice()));
    }
    let known = format!("Some({JIMIN:?})");
    assert_eq!(heard, ["rt_1 지민", "t-1 Some(Late)", known.as_str()]);
}
