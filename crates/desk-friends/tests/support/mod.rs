//! Desks on this computer that write to each other over the fake relay: each is the host over a desk
//! that keeps what it heard, with a keychain and a session of its own.
#![allow(dead_code)]

use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use desk_bridge::{Friend, FriendMessage, FriendsAnsweredData, FriendsStatus};
use desk_core::FriendsHost;
use desk_core::account::Keychain;
use desk_friends::{Desk, Friends, Logged, Options};
use desk_platform::fake::FakeRelay;
use desk_platform::{Platform, Tokens};
use desk_sys::keychain::fake::FakeKeychain;
use serde_json::{Value, json};

#[derive(Default)]
pub struct Heard {
    pub changed: Mutex<Vec<Option<String>>>,
    pub messages: Mutex<Vec<(String, Friend, FriendMessage)>>,
    pub answered: Mutex<Vec<FriendsAnsweredData>>,
    pub logged: Mutex<Vec<Logged>>,
}

impl Desk for Heard {
    fn changed(&self, known: Option<String>) {
        self.changed.lock().unwrap().push(known);
    }

    fn message(&self, task: String, from: Friend, message: FriendMessage) {
        self.messages.lock().unwrap().push((task, from, message));
    }

    fn answered(&self, answered: FriendsAnsweredData) {
        self.answered.lock().unwrap().push(answered);
    }

    fn log(&self, entry: Logged) {
        self.logged.lock().unwrap().push(entry);
    }
}

struct Person(Option<String>);

impl Tokens for Person {
    fn token(&self) -> Option<String> {
        self.0.clone()
    }

    fn refresh(&self, _: &str) -> Option<String> {
        None
    }
}

pub struct Computer {
    pub friends: Arc<Friends>,
    pub heard: Arc<Heard>,
    pub keychain: Arc<FakeKeychain>,
    account: Option<String>,
    options: Options,
    url: String,
}

/// Waits short enough for a test.
pub fn quick(file: Option<PathBuf>) -> Options {
    Options {
        file,
        wait: 4,
        look: Duration::from_millis(60),
        read: Duration::from_millis(40),
        again: Duration::from_millis(80),
    }
}

fn host(
    url: &str,
    account: &Option<String>,
    keychain: &Arc<FakeKeychain>,
    options: &Options,
) -> (Arc<Friends>, Arc<Heard>) {
    let heard = Arc::new(Heard::default());
    let desk = Arc::clone(&heard) as Arc<dyn Desk>;
    let platform = Platform::new(url, Arc::new(Person(account.clone()))).unwrap();
    let keys = Arc::clone(keychain) as Arc<dyn Keychain>;
    let options = options.clone();
    let friends = Friends::new(desk, Some(Arc::new(platform)), Some(keys), options);
    (friends, heard)
}

impl Computer {
    /// A desk of the account `person`, not turned on yet.
    pub fn of(relay: &FakeRelay, person: Option<&str>, options: Options) -> Self {
        let keychain = Arc::new(FakeKeychain::default());
        let account = person.map(str::to_owned);
        let url = relay.url().to_owned();
        let (friends, heard) = host(&url, &account, &keychain, &options);
        Self {
            friends,
            heard,
            keychain,
            account,
            options,
            url,
        }
    }

    /// A desk whose Eris `name` friends reach as `handle`.
    pub fn on(relay: &FakeRelay, name: &str, handle: &str) -> Self {
        Self::on_with(relay, name, handle, quick(None))
    }

    pub fn on_with(relay: &FakeRelay, name: &str, handle: &str, options: Options) -> Self {
        let computer = Self::of(relay, Some(&format!("person-{handle}")), options);
        computer.friends.turn_on(name, Some(handle)).unwrap();
        computer
    }

    /// The desk starts again, with the file and the keychain it had.
    pub fn restarted(self) -> Self {
        let (friends, heard) = host(&self.url, &self.account, &self.keychain, &self.options);
        Self {
            friends,
            heard,
            ..self
        }
    }

    pub fn status(&self) -> FriendsStatus {
        self.friends.status()
    }

    /// The names of the friends.
    pub fn known(&self) -> Vec<String> {
        let friends = self.status().friends;
        friends.into_iter().map(|f| f.name).collect()
    }

    pub fn answers(&self) -> Vec<FriendsAnsweredData> {
        self.heard.answered.lock().unwrap().clone()
    }

    pub fn messages(&self) -> Vec<(String, Friend, FriendMessage)> {
        self.heard.messages.lock().unwrap().clone()
    }
}

/// Two desks whose people know each other: 민아 and 준.
pub fn friends(relay: &FakeRelay) -> (Computer, Computer) {
    let mina = Computer::on(relay, "민아", "mina");
    let joon = Computer::on(relay, "준", "joon");
    joon.friends.add("mina").unwrap();
    until("준 waits", || !mina.status().waiting.is_empty());
    mina.friends.answer(&did("joon"), true).unwrap();
    until("both know each other", || {
        mina.known() == ["준"] && joon.known() == ["민아"]
    });
    (mina, joon)
}

pub fn did(handle: &str) -> String {
    format!("did:wba:endue.id:agents:{handle}")
}

/// Wait until `holds`, up to ten seconds.
pub fn until(what: &str, holds: impl Fn() -> bool) {
    let end = Instant::now() + Duration::from_secs(10);
    while !holds() {
        assert!(Instant::now() < end, "waited too long: {what}");
        std::thread::sleep(Duration::from_millis(10));
    }
}

/// `value` as a message.
pub fn message(value: Value) -> FriendMessage {
    serde_json::from_value(value).unwrap()
}

/// Two hours of the evening `days` from now, in UTC.
pub fn evening(days: i64) -> Value {
    let at = |hours: i64| {
        let span = jiff::Span::new().hours(days * 24 + hours);
        let at = jiff::Timestamp::now().checked_add(span).unwrap();
        at.to_string()
    };
    json!({ "start": at(0), "end": at(2) })
}
