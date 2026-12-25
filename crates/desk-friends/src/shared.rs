//! What the host and its threads share: the file, the relay while it is read, how that stands, who is
//! known, and what a message that came does.

use std::collections::VecDeque;
use std::sync::{Arc, Mutex, MutexGuard};
use std::thread::Thread;
use std::time::SystemTime;

use desk_bridge::{
    Friend, FriendHello, FriendMessage, FriendWaiting, FriendsAnsweredData, FriendsProblem,
};
use desk_core::account::Keychain;
use desk_phone::pairing::rfc3339;
use desk_platform::{Platform, Relay, RelayTask};
use jiff::Timestamp;

use crate::desk::{Desk, Logged};
use crate::friends::Options;
use crate::handle::{NAME, handle_in, told_apart};
use crate::message::{read_data, wrap_answer};
use crate::store::{Me, Store, Waiting};

/// What a message that is not taken is answered with.
pub const NOT_TAKEN: &str = "This is an Eris: she takes only what another Eris says.";
/// Messages remembered, so that one handed out again is not read twice.
const SEEN: usize = 256;
/// Friends, those who wait and those asked, each at most.
pub const MOST: usize = 50;

/// How the reading stands.
#[derive(Default)]
pub struct Reading {
    /// The relay, while its messages are read.
    pub relay: Option<Relay>,
    /// Which reading this is: another start or a stop ends the ones before.
    pub turn: u64,
    pub problem: Option<FriendsProblem>,
    /// The thread that looks who waits, to wake it.
    pub keeper: Option<Thread>,
    /// The runtime asked how it stands: what comes is heard from here on.
    pub begun: bool,
    seen: VecDeque<String>,
}

pub struct Shared {
    pub desk: Arc<dyn Desk>,
    /// The platform with the person's session, which sets the relay up.
    pub account: Option<Arc<Platform>>,
    pub keychain: Option<Arc<dyn Keychain>>,
    pub options: Options,
    pub store: Mutex<Store>,
    pub reading: Mutex<Reading>,
}

pub fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

pub fn now() -> String {
    rfc3339(SystemTime::now())
}

impl Shared {
    /// The relay of reading `turn`, while that is the current one.
    pub fn relay(&self, turn: u64) -> Option<Relay> {
        let reading = lock(&self.reading);
        (reading.turn == turn)
            .then(|| reading.relay.clone())
            .flatten()
    }

    pub fn me(&self) -> Option<Me> {
        lock(&self.store).kept.me.clone()
    }

    /// The friend `id`, named as the person sees them.
    pub fn friend(&self, id: &str) -> Option<Friend> {
        let friends = &lock(&self.store).kept.friends;
        let friend = friends.iter().find(|f| f.id == id)?;
        Some(told_apart(friend, friends))
    }

    /// Change the file and write it, when `change` says that it did.
    pub fn keep(&self, change: impl FnOnce(&mut Store) -> bool) -> bool {
        let mut store = lock(&self.store);
        let changed = change(&mut store);
        if changed {
            store.save();
        }
        changed
    }

    /// Who this Eris is, to a friend. A name kept by an earlier version may hide something, which
    /// the friend's desk would turn away.
    pub fn hello(&self) -> FriendMessage {
        let name = self.me().map(|me| me.name).unwrap_or_default();
        FriendMessage::FriendHello(FriendHello {
            kind: Default::default(),
            name: desk_text::line(&name, NAME),
        })
    }

    /// Keep how the reading stands, and tell the desk when that changed.
    pub fn stands(&self, problem: Option<FriendsProblem>) {
        let changed = {
            let mut reading = lock(&self.reading);
            std::mem::replace(&mut reading.problem, problem) != problem
        };
        if changed {
            self.desk.changed(None);
        }
    }

    /// `address` said yes: a friend from here on, or one with another name. With `yes` the person
    /// says it now; without, only one who is a friend still or was asked, so that a word on its way
    /// when the person removed them does not bring them back.
    pub fn known(&self, address: &str, handle: &str, name: &str, yes: bool) {
        let name = desk_text::line(name, NAME);
        let mut new = false;
        let changed = self.keep(|store| {
            let kept = &mut store.kept;
            let wanted = kept.friends.iter().any(|f| f.id == address)
                || kept.asked.iter().any(|a| a.address == address);
            if !yes && !wanted {
                return false;
            }
            kept.asked.retain(|a| a.address != address);
            kept.waiting.retain(|w| w.who.id != address);
            let room = kept.friends.len() < MOST;
            match kept.friends.iter_mut().find(|f| f.id == address) {
                Some(friend) if friend.name == name => return false,
                Some(friend) => friend.name.clone_from(&name),
                None if !room => {}
                None => {
                    new = true;
                    kept.friends.push(Friend {
                        id: address.to_owned(),
                        handle: handle.to_owned(),
                        name: name.clone(),
                        since: now(),
                        free_times: true,
                    });
                }
            }
            true
        });
        if changed {
            self.desk.changed(new.then(|| address.to_owned()));
        }
    }

    /// Somebody asks to know this Eris: the person is told once. With `said` it is read off a list
    /// that was asked for when the person had answered that often (`Store::said`): one they answered
    /// since then waits no more.
    pub fn waits(&self, who: FriendWaiting, task: Option<String>, said: Option<u64>) {
        let handle = who.handle.clone();
        let new = self.keep(|store| {
            if said.is_some_and(|said| said != store.said) {
                return false;
            }
            let waiting = &mut store.kept.waiting;
            if let Some(known) = waiting.iter_mut().find(|w| w.who.id == who.id) {
                known.task = task.or(known.task.take());
                return true;
            }
            let room = waiting.len() < MOST;
            if room {
                waiting.push(Waiting { who, task });
            }
            room
        });
        if new {
            self.log(true, "request", &handle, None);
            self.desk.changed(None);
        }
    }

    pub fn log(&self, allowed: bool, target: &'static str, who: &str, why: Option<&'static str>) {
        self.desk.log(Logged {
            allowed,
            target,
            who: who.to_owned(),
            reason: why,
        });
    }

    /// Tell the runtime what came of a message sent.
    pub fn answered(&self, answered: FriendsAnsweredData) {
        self.desk.answered(answered);
    }

    /// Read a message that came over `relay`.
    pub fn take(&self, relay: &Relay, task: &RelayTask) {
        {
            let seen = &mut lock(&self.reading).seen;
            if seen.contains(&task.id) {
                return;
            }
            seen.push_back(task.id.clone());
            if seen.len() > SEEN {
                seen.pop_front();
            }
        }
        let address = &task.from.did;
        let named = task.from.handle.clone();
        let handle = named.unwrap_or_else(|| handle_in(address));
        let message = task.data().and_then(|d| read_data(d, Timestamp::now()));
        let friend = self.friend(address);
        let asked = || {
            let store = lock(&self.store);
            store.kept.asked.iter().any(|a| a.address == *address)
        };
        match (friend, message) {
            (known, Some(FriendMessage::FriendHello(hello))) if known.is_some() || asked() => {
                self.known(address, &handle, &hello.name, false);
                let _ = relay.answer(&task.id, &wrap_answer(&self.hello()));
            }
            (Some(friend), Some(message)) => {
                // An app used together says each change: that the friend writes is known by then.
                if !matches!(message, FriendMessage::FriendAppChange(_)) {
                    self.log(true, "message", &handle, None);
                }
                self.desk.message(task.id.clone(), friend, message);
            }
            (None, Some(FriendMessage::FriendHello(hello))) if !address.is_empty() => {
                let who = FriendWaiting {
                    id: address.clone(),
                    handle,
                    name: Some(desk_text::line(&hello.name, NAME)),
                    at: now(),
                };
                self.waits(who, Some(task.id.clone()), None);
                let _ = relay.working(&task.id, "I am asking my person.");
            }
            (friend, _) => {
                let why = match friend {
                    Some(_) => "nothing an Eris says",
                    None => "not a friend",
                };
                self.log(false, "message", &handle, Some(why));
                let _ = relay.fail(&task.id, NOT_TAKEN);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use desk_bridge::Friend;

    use super::*;

    struct Quiet;
    impl Desk for Quiet {
        fn changed(&self, _: Option<String>) {}
        fn message(&self, _: String, _: Friend, _: FriendMessage) {}
        fn answered(&self, _: FriendsAnsweredData) {}
        fn log(&self, _: Logged) {}
    }

    fn shared() -> Shared {
        Shared {
            desk: Arc::new(Quiet),
            account: None,
            keychain: None,
            options: Options::default(),
            store: Mutex::new(Store::default()),
            reading: Mutex::default(),
        }
    }

    #[test]
    fn one_answered_while_the_list_was_read_does_not_wait_again() {
        let shared = shared();
        let who = FriendWaiting {
            id: "did:wba:endue.id:agents:joon".to_owned(),
            handle: "joon".to_owned(),
            name: None,
            at: now(),
        };
        let waiting = || lock(&shared.store).kept.waiting.len();
        let said = lock(&shared.store).said;
        shared.waits(who.clone(), None, Some(said));
        assert_eq!(waiting(), 1);
        shared.keep(|store| {
            store.said += 1;
            store.kept.waiting.clear();
            true
        });
        shared.waits(who.clone(), None, Some(said));
        assert_eq!(waiting(), 0, "the list is from before the answer");
        // What they send themselves is new, and so is a list asked for now.
        shared.waits(who.clone(), Some("t1".to_owned()), None);
        shared.waits(who, None, Some(said + 1));
        assert_eq!(waiting(), 1);
    }

    #[test]
    fn a_word_from_one_who_is_no_friend_and_was_not_asked_makes_none() {
        let shared = shared();
        let joon = "did:wba:endue.id:agents:joon";
        let friends = || lock(&shared.store).kept.friends.len();
        shared.known(joon, "joon", "준", false);
        assert_eq!(friends(), 0, "removed while their hello was on its way");
        shared.known(joon, "joon", "준", true);
        assert_eq!(friends(), 1, "the person's own yes");
        shared.known(joon, "joon", "준이", false);
        assert_eq!(lock(&shared.store).kept.friends[0].name, "준이");
    }
}
