//! A message on its way: a thread sends it, reads what came of it until the friend's Eris answered,
//! and tells the runtime. The relay has no way to send one twice as one, so every message bears being
//! read twice (an appointment has its number). One with an `until` is tried again while their Eris is
//! not running, each time after a longer wait; it is in `friends.json`, so a restart goes on with
//! it. A hello is this crate's own: its answer makes the friend.

use std::sync::{Arc, Weak};
use std::thread;
use std::time::{Duration, Instant};

use desk_bridge::{FriendMessage, FriendsAnsweredData, FriendsUnanswered};
use desk_platform::{ErrorKind, PlatformError, Relay, RelaySent, RelayState};
use jiff::Timestamp;

use crate::message::{plain, read_answer, wrap_data};
use crate::shared::{NOT_TAKEN, Shared, lock};
use crate::store::Sending;

/// The longest wait before one more try.
const LONGEST_WAIT: Duration = Duration::from_secs(6 * 60 * 60);

/// What one try, or one look at it, came to.
enum Came {
    Message(FriendMessage),
    /// Not answered yet; `true` when their person is being asked.
    Open(bool),
    Not(FriendsUnanswered),
}

/// Begin with `sending`, which the file keeps, as part of reading `turn`.
pub fn start(shared: &Arc<Shared>, sending: Sending, turn: u64) {
    let shared = Arc::downgrade(shared);
    let _ = thread::Builder::new()
        .name("desk-friends-send".to_owned())
        .spawn(move || run(&shared, sending, turn));
}

fn run(shared: &Weak<Shared>, mut sending: Sending, turn: u64) {
    let mut tries = 0u32;
    let mut told = false;
    let mut begun = Instant::now();
    loop {
        // What the file does not keep any more is not sent on.
        let current = |s: &Arc<Shared>| s.relay(turn).filter(|_| s.sends(&sending));
        let Some(relay) = shared.upgrade().as_ref().and_then(current) else {
            return;
        };
        let fresh = sending.relayed.is_none();
        let answer = one(&relay, &sending);
        let Some(host) = shared.upgrade().filter(|s| s.relay(turn).is_some()) else {
            return;
        };
        if let Ok(sent) = &answer
            && fresh
        {
            begun = Instant::now();
            sending.relayed = Some(sent.task_id.clone());
            host.sent(&sending);
        }
        let pause = match came(answer, fresh) {
            Came::Message(message) => return host.arrived(&sending, Ok(message)),
            Came::Open(asking) => {
                if asking && !told {
                    told = true;
                    host.asking(&sending);
                }
                reading_pause(&host, begun.elapsed())
            }
            Came::Not(why) => {
                let passed = why == FriendsUnanswered::Offline || why == FriendsUnanswered::Late;
                if !passed || !before(sending.until.as_deref()) {
                    return host.arrived(&sending, Err(why));
                }
                sending.relayed = None;
                host.sent(&sending);
                tries = tries.saturating_add(1);
                let first = host.options.again;
                first
                    .saturating_mul(1 << tries.saturating_sub(1).min(12))
                    .min(LONGEST_WAIT)
            }
        };
        drop(host);
        thread::sleep(pause);
    }
}

/// How long until the answer is looked for again: seconds while the two may be waiting on it.
fn reading_pause(host: &Shared, since: Duration) -> Duration {
    let first = host.options.read;
    match since.as_secs() {
        0..=120 => first,
        121..=3600 => first.saturating_mul(3),
        _ => first.saturating_mul(15),
    }
}

/// Whether `until` is still to come.
fn before(until: Option<&str>) -> bool {
    until
        .and_then(|u| u.parse::<Timestamp>().ok())
        .is_some_and(|u| Timestamp::now() < u)
}

/// Send it, or read how it stands once the relay took it.
fn one(relay: &Relay, sending: &Sending) -> Result<RelaySent, PlatformError> {
    match &sending.relayed {
        Some(task) => relay.read(&sending.to, task),
        None => {
            let message = &sending.message;
            relay.send(&sending.to, &plain(message), &wrap_data(message))
        }
    }
}

fn came(answer: Result<RelaySent, PlatformError>, fresh: bool) -> Came {
    use FriendsUnanswered as Why;
    match answer {
        Ok(sent) => match sent.state {
            RelayState::Submitted => Came::Open(false),
            RelayState::Working => Came::Open(true),
            RelayState::Completed => match read_answer(&sent.text, Timestamp::now()) {
                Some(message) => Came::Message(message),
                None => Came::Not(Why::Unknown),
            },
            RelayState::Rejected => Came::Not(Why::Refused),
            RelayState::Failed if sent.text.starts_with(NOT_TAKEN) => Came::Not(Why::Refused),
            RelayState::Failed | RelayState::Canceled => Came::Not(Why::Offline),
            RelayState::InputRequired => Came::Not(Why::Unknown),
        },
        Err(error) => match (error.code.as_deref(), error.kind) {
            (Some("WEEKLY_LIMIT"), _) => Came::Not(Why::Limit),
            // Their Eris is busy, or its own week is used up: as if it were not running.
            (_, ErrorKind::RateLimited { .. }) => Came::Not(Why::Offline),
            (Some("A2A_AWAITING_APPROVAL"), _) => Came::Not(Why::Late),
            (_, ErrorKind::NotFound) => Came::Not(Why::Refused),
            // The answer is still at the relay: only this look failed.
            (_, ErrorKind::Offline | ErrorKind::Failed) if !fresh => Came::Open(false),
            (_, ErrorKind::Invalid) => Came::Not(Why::Unknown),
            _ => Came::Not(Why::Offline),
        },
    }
}

impl Shared {
    /// Whether `sending` is still to go out, or its answer to come.
    fn sends(&self, sending: &Sending) -> bool {
        let store = lock(&self.store);
        store.kept.sending.iter().any(|s| s.task == sending.task)
    }

    /// Keep where `sending` stands.
    fn sent(&self, sending: &Sending) {
        self.keep(|store| {
            let kept = &mut store.kept.sending;
            let found = kept.iter_mut().find(|s| s.task == sending.task);
            found.map(|s| *s = sending.clone()).is_some()
        });
    }

    /// Their person is being asked.
    fn asking(&self, sending: &Sending) {
        if !matches!(sending.message, FriendMessage::FriendHello(_)) {
            self.answered(FriendsAnsweredData {
                task: sending.task.clone(),
                message: None,
                waiting: Some(true),
                problem: None,
            });
        }
    }

    /// It is over: with an answer, or with why there is none.
    fn arrived(&self, sending: &Sending, came: Result<FriendMessage, FriendsUnanswered>) {
        self.keep(|store| {
            let before = store.kept.sending.len();
            store.kept.sending.retain(|s| s.task != sending.task);
            store.kept.sending.len() != before
        });
        if let FriendMessage::FriendHello(_) = sending.message {
            return self.greeted(&sending.to, came);
        }
        let (message, problem) = match came {
            Ok(message) => (Some(message), None),
            Err(why) => (None, Some(why)),
        };
        self.answered(FriendsAnsweredData {
            task: sending.task.clone(),
            message,
            waiting: None,
            problem,
        });
    }

    /// What `address` said to a hello: its name, or that it does not want to know this Eris.
    fn greeted(&self, address: &str, came: Result<FriendMessage, FriendsUnanswered>) {
        let handle = crate::handle::handle_in(address);
        if let Ok(FriendMessage::FriendHello(hello)) = came {
            self.log(true, "accept", &handle, None);
            return self.known(address, &handle, &hello.name, false);
        }
        let refused = matches!(came, Ok(_) | Err(FriendsUnanswered::Refused));
        let changed = self.keep(|store| {
            let asked = &mut store.kept.asked;
            let Some(at) = asked.iter().position(|a| a.address == address) else {
                return false;
            };
            if refused {
                asked[at].refused = true;
            } else {
                // Nobody answered in all that time.
                asked.remove(at);
            }
            true
        });
        if changed {
            self.desk.changed(None);
        }
    }
}
