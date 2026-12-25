//! The friends' host (ADR 0963): what the core answers friends.* from.

use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, SystemTime};

use desk_bridge::{
    FriendAsked, FriendMe, FriendMessage, FriendsAnsweredData, FriendsState, FriendsStatus,
    FriendsUnanswered,
};
use desk_core::account::Keychain;
use desk_core::{FriendsHost, FriendsRefusal as Refusal, FriendsReply};
use desk_phone::pairing::rfc3339;
use desk_phone::seal::random_text;
use desk_platform::{Platform, RELAY_WAIT};

use crate::deliver;
use crate::desk::Desk;
use crate::handle::{NAME, address_of, handle_of, told_apart};
use crate::message::wrap_answer;
use crate::shared::{MOST, NOT_TAKEN, Reading, Shared, lock, now};
use crate::store::{Asked, Sending, Store};
use crate::turning::refusal;

/// Messages under way at once; the relay itself holds ten for one friend.
const SENDING: usize = 20;
/// A friend is asked again for this long while nobody answers.
const ASKING: Duration = Duration::from_secs(7 * 24 * 60 * 60);

/// How the host is set up; the defaults are the desk's.
#[derive(Clone, Debug)]
pub struct Options {
    /// `friends.json`; `None` keeps everything in memory.
    pub file: Option<PathBuf>,
    /// How long one read waits for a message, in seconds.
    pub wait: u64,
    /// How often endue AI is asked who waits for the person's yes.
    pub look: Duration,
    /// How soon a message that is not answered yet is looked at again.
    pub read: Duration,
    /// How soon one that did not get through is tried again, and twice as long each time after.
    pub again: Duration,
}

impl Default for Options {
    fn default() -> Self {
        Self {
            file: None,
            wait: RELAY_WAIT,
            look: Duration::from_secs(60),
            read: Duration::from_secs(2),
            again: Duration::from_secs(60),
        }
    }
}

pub struct Friends {
    shared: Arc<Shared>,
}

impl Friends {
    /// The host over `desk`. Its relay is set up with `account`, the platform with the person's
    /// session, and read from the first time somebody asks how it stands: before that the runtime
    /// would not hear what comes.
    pub fn new(
        desk: Arc<dyn Desk>,
        account: Option<Arc<Platform>>,
        keychain: Option<Arc<dyn Keychain>>,
        options: Options,
    ) -> Arc<Self> {
        let store = Store::open(options.file.clone());
        Arc::new(Self {
            shared: Arc::new(Shared {
                desk,
                account,
                keychain,
                options,
                store: Mutex::new(store),
                reading: Mutex::new(Reading::default()),
            }),
        })
    }

    /// Read on, the first time.
    fn begin(&self) {
        let first = !std::mem::replace(&mut lock(&self.shared.reading).begun, true);
        if first {
            let waking = Arc::clone(&self.shared);
            let _ = thread::Builder::new()
                .name("desk-friends-start".to_owned())
                .spawn(move || waking.wake());
        }
    }

    /// Say hello to `address` until its Eris answers.
    fn greet(&self, address: &str) {
        let until = rfc3339(SystemTime::now() + ASKING);
        let hello = self.shared.hello();
        let _ = self.start(address, hello, Some(until));
    }

    fn start(&self, to: &str, message: FriendMessage, until: Option<String>) -> String {
        let sending = Sending {
            task: random_text(12),
            to: to.to_owned(),
            message,
            until,
            relayed: None,
        };
        let task = sending.task.clone();
        let room = self.shared.keep(|store| {
            let kept = &mut store.kept.sending;
            let room = kept.len() < SENDING;
            if room {
                kept.push(sending.clone());
            }
            room
        });
        if room {
            let turn = lock(&self.shared.reading).turn;
            deliver::start(&self.shared, sending, turn);
        } else {
            self.shared.answered(FriendsAnsweredData {
                task: task.clone(),
                message: None,
                waiting: None,
                problem: Some(FriendsUnanswered::Limit),
            });
        }
        task
    }

    /// Whether the relay is read, or will be when it is reached.
    fn on(&self) -> Result<(), Refusal> {
        let on = lock(&self.shared.reading).relay.is_some();
        on.then_some(()).ok_or(Refusal::Unknown)
    }
}

impl FriendsHost for Friends {
    fn status(&self) -> FriendsStatus {
        self.begin();
        self.shared.wake_keeper();
        let problem = lock(&self.shared.reading).problem;
        let kept = lock(&self.shared.store).kept.clone();
        let state = match (kept.on, problem) {
            (false, _) => FriendsState::Off,
            (true, Some(_)) => FriendsState::Failed,
            (true, None) => FriendsState::On,
        };
        FriendsStatus {
            state,
            problem: kept.on.then_some(problem).flatten(),
            me: kept.me.map(|me| FriendMe {
                handle: me.handle,
                name: me.name,
            }),
            friends: (kept.friends.iter())
                .map(|friend| told_apart(friend, &kept.friends))
                .collect(),
            waiting: kept.waiting.into_iter().map(|w| w.who).collect(),
            asked: kept
                .asked
                .into_iter()
                .map(|a| FriendAsked {
                    handle: a.handle,
                    at: a.at,
                    refused: a.refused.then_some(true),
                })
                .collect(),
        }
    }

    fn turn_on(&self, name: &str, handle: Option<&str>) -> Result<FriendsStatus, Refusal> {
        let name = desk_text::line(name, NAME);
        if name.is_empty() {
            return Err(Refusal::Handle);
        }
        self.shared.turn_on(&name, handle)?;
        self.shared.desk.changed(None);
        Ok(self.status())
    }

    fn turn_off(&self, forget: bool) -> FriendsStatus {
        self.shared.turn_off(forget);
        self.status()
    }

    fn add(&self, handle: &str) -> Result<FriendsStatus, Refusal> {
        self.on()?;
        let me = self.shared.me().ok_or(Refusal::Unknown)?;
        let handle = handle_of(handle)
            .filter(|h| *h != me.handle)
            .ok_or(Refusal::Handle)?;
        let address = address_of(&me.address, &handle).ok_or(Refusal::Handle)?;
        if self.shared.friend(&address).is_some() {
            return Ok(self.status());
        }
        let waits = |id: &str| {
            let store = lock(&self.shared.store);
            store.kept.waiting.iter().any(|w| w.who.id == id)
        };
        // Each asked the other: that is a yes.
        if waits(&address) {
            return self.answer(&address, true);
        }
        let account = self.shared.session()?;
        account.relay_card(&handle).map_err(refusal)?;
        // What their Eris says back must get through without a yes of the person's own.
        account
            .answer_relay_caller(&me.agent, &address, true)
            .map_err(refusal)?;
        let new = self.shared.keep(|store| {
            let asked = &mut store.kept.asked;
            let before = asked.iter().any(|a| a.address == address && !a.refused);
            if before || asked.len() >= MOST {
                return false;
            }
            asked.retain(|a| a.address != address);
            asked.push(Asked {
                handle: handle.clone(),
                address: address.clone(),
                at: now(),
                refused: false,
            });
            true
        });
        if new {
            self.greet(&address);
            self.shared.desk.changed(None);
        }
        Ok(self.status())
    }

    fn answer(&self, id: &str, accept: bool) -> Result<FriendsStatus, Refusal> {
        let waiting = {
            let mut store = lock(&self.shared.store);
            // A list of who waits that was asked for before this moment is not read any more, nor is
            // one from before the yes or no is known there (below).
            store.said += 1;
            let waiting = &store.kept.waiting;
            waiting.iter().find(|w| w.who.id == id).cloned()
        };
        let waiting = waiting.ok_or(Refusal::Unknown)?;
        let me = self.shared.me().ok_or(Refusal::Unknown)?;
        self.shared
            .session()?
            .answer_relay_caller(&me.agent, id, accept)
            .map_err(refusal)?;
        let who = waiting.who;
        let turn = lock(&self.shared.reading).turn;
        let relay = self.shared.relay(turn);
        if accept {
            let name = who.name.unwrap_or_else(|| who.handle.clone());
            self.shared.known(id, &who.handle, &name, true);
            lock(&self.shared.store).said += 1;
            if let (Some(relay), Some(task)) = (&relay, &waiting.task) {
                let _ = relay.answer(task, &wrap_answer(&self.shared.hello()));
            }
            // Their own request may have lapsed: this tells them.
            self.greet(id);
        } else {
            if let (Some(relay), Some(task)) = (&relay, &waiting.task) {
                let _ = relay.fail(task, NOT_TAKEN);
            }
            self.shared.log(false, "request", &who.handle, Some("no"));
            self.shared.keep(|store| {
                store.said += 1;
                store.kept.waiting.retain(|w| w.who.id != id);
                true
            });
            self.shared.desk.changed(None);
        }
        Ok(self.status())
    }

    fn free_times(&self, id: &str, told: bool) -> Result<FriendsStatus, Refusal> {
        self.shared.friend(id).ok_or(Refusal::Unknown)?;
        self.shared.keep(|store| {
            let friends = store.kept.friends.iter_mut();
            for friend in friends.filter(|f| f.id == id) {
                friend.free_times = told;
            }
            true
        });
        Ok(self.status())
    }

    fn remove(&self, id: &str) -> Result<FriendsStatus, Refusal> {
        let friend = self.shared.friend(id).ok_or(Refusal::Unknown)?;
        self.shared.keep(|store| {
            store.kept.friends.retain(|f| f.id != id);
            // A hello of hers that waits for their Eris asks for a yes nobody wants now.
            let hello = |s: &Sending| matches!(s.message, FriendMessage::FriendHello(_));
            store.kept.sending.retain(|s| s.to != id || !hello(s));
            true
        });
        self.shared.log(true, "remove", &friend.handle, None);
        // Not read here from now on; endue AI turns them away as well once it is told.
        if let (Some(account), Some(me)) = (self.shared.account.clone(), self.shared.me()) {
            let id = id.to_owned();
            let _ = thread::Builder::new()
                .name("desk-friends-remove".to_owned())
                .spawn(move || account.answer_relay_caller(&me.agent, &id, false));
        }
        self.shared.desk.changed(None);
        Ok(self.status())
    }

    fn send(
        &self,
        to: &str,
        message: &FriendMessage,
        until: Option<&str>,
    ) -> Result<String, Refusal> {
        self.on()?;
        self.shared.friend(to).ok_or(Refusal::Unknown)?;
        Ok(self.start(to, message.clone(), until.map(str::to_owned)))
    }

    fn reply(&self, task: &str, reply: &FriendsReply) -> Result<(), Refusal> {
        let turn = lock(&self.shared.reading).turn;
        let relay = self.shared.relay(turn).ok_or(Refusal::Unknown)?;
        let told = match reply {
            FriendsReply::Message(message) => relay.answer(task, &wrap_answer(message)),
            FriendsReply::Waiting => relay.working(task, "I am asking my person."),
            FriendsReply::No => relay.fail(task, NOT_TAKEN),
        };
        // It lapsed, or was answered already.
        told.map_err(|e| match refusal(e) {
            Refusal::Offline => Refusal::Offline,
            _ => Refusal::Unknown,
        })
    }
}
