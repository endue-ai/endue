//! What the host and the reading thread share: the file, the bot, the pairing that waits, how the
//! reading stands, and what an update does.

use std::collections::BTreeSet;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, SystemTime};

use desk_bridge::{MessengerLineData, MessengerLineKind, MessengerPairing, MessengerProblem};
use desk_phone::pairing::{qr, rfc3339};
use desk_phone::seal::random_text;
use serde_json::json;

use crate::api::Api;
use crate::desk::{Desk, Logged};
use crate::store::{Chat, Store};
use crate::updates::{Came, LATE, Update};

/// Chats that are not the person's, each logged once a run and at most this many: anyone may write to
/// a bot, and the permission log is not theirs to fill.
const STRANGERS: usize = 32;

/// The pairing that waits: one link, one chat, until it ends.
#[derive(Clone, Debug)]
pub struct Pending {
    code: String,
    url: String,
    expires: SystemTime,
}

impl Pending {
    pub fn new(username: &str, now: SystemTime, window: Duration) -> Self {
        let code = random_text(18);
        Self {
            url: format!("https://t.me/{username}?start={code}"),
            code,
            expires: now + window,
        }
    }

    pub fn answer(&self) -> MessengerPairing {
        MessengerPairing {
            url: self.url.clone(),
            qr: qr(&self.url),
            expires_at: rfc3339(self.expires),
        }
    }
}

/// How the reading stands.
#[derive(Default)]
pub struct Reading {
    /// The bot, while its messages are read.
    pub api: Option<Api>,
    /// Which reading this is: another connect or a disconnect ends the ones before.
    pub turn: u64,
    pub problem: Option<MessengerProblem>,
    pub pending: Option<Pending>,
    /// The messages of hers with a picture or a video, whose words are a caption.
    pub captioned: BTreeSet<u64>,
    strangers: BTreeSet<i64>,
}

pub struct Shared {
    pub desk: Arc<dyn Desk>,
    pub store: Mutex<Store>,
    pub reading: Mutex<Reading>,
}

pub fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

impl Shared {
    pub fn new(desk: Arc<dyn Desk>, store: Store) -> Self {
        Self {
            desk,
            store: Mutex::new(store),
            reading: Mutex::default(),
        }
    }

    pub fn chat(&self) -> Option<Chat> {
        lock(&self.store).kept.chat.clone()
    }

    /// The pairing that waits at `now`; one past its end is gone.
    pub fn pending(&self, now: SystemTime) -> Option<Pending> {
        let mut reading = lock(&self.reading);
        if reading.pending.as_ref().is_some_and(|p| now >= p.expires) {
            reading.pending = None;
        }
        reading.pending.clone()
    }

    /// Do what `update` asks, read at `now` by the messenger's clock; `late` when the desk was away
    /// from the messenger for longer than a line may wait. A press to answer comes back.
    pub fn take(&self, update: Update, now: SystemTime, late: bool) -> Option<String> {
        if let Came::Start(code) = &update.came {
            self.start(&update, code.as_deref());
            return None;
        }
        let theirs = self
            .chat()
            .is_some_and(|c| c.chat == update.from.chat && c.user == update.from.user);
        if !theirs {
            self.stranger(update.from.chat, "not the paired chat");
            return None;
        }
        let late = late
            || update
                .at
                .is_some_and(|at| now.duration_since(at).is_ok_and(|age| age > LATE));
        let (kind, text, choice, query) = match update.came {
            Came::Text(text) => (MessengerLineKind::Text, Some(text), None, None),
            Came::Choice { id, query } => (MessengerLineKind::Choice, None, Some(id), Some(query)),
            Came::Forwarded => (MessengerLineKind::Forwarded, None, None, None),
            Came::Other | Came::Start(_) => (MessengerLineKind::Other, None, None, None),
        };
        self.desk.log(match kind {
            MessengerLineKind::Text => allowed("line"),
            MessengerLineKind::Choice => allowed("choice"),
            MessengerLineKind::Forwarded => refused("line", "forwarded, not the person's words"),
            MessengerLineKind::Other => refused("line", "no text"),
        });
        self.desk.line(MessengerLineData {
            kind,
            message_id: update.message,
            text,
            choice,
            late: late.then_some(true),
        });
        query
    }

    /// The bot was opened: the chat that brings the waiting pairing's code is the person's.
    fn start(&self, update: &Update, code: Option<&str>) {
        // The messenger's own Start button in the chat that is paired already asks for nothing.
        let known = self.chat().is_some_and(|c| c.chat == update.from.chat);
        let waiting = self.pending(SystemTime::now());
        if code.is_none() || waiting.is_none_or(|p| Some(p.code.as_str()) != code) {
            if !known {
                self.stranger(update.from.chat, "no pairing waits for this link");
            }
            return;
        }
        lock(&self.reading).pending = None;
        {
            let mut store = lock(&self.store);
            store.kept.chat = Some(Chat {
                chat: update.from.chat,
                user: update.from.user,
                name: update.from.name.clone(),
                paired_at: rfc3339(SystemTime::now()),
            });
            store.save();
        }
        self.desk.log(allowed("pair"));
        self.desk.changed(true);
    }

    fn stranger(&self, chat: i64, why: &'static str) {
        let first = {
            let strangers = &mut lock(&self.reading).strangers;
            strangers.len() < STRANGERS && strangers.insert(chat)
        };
        if first {
            self.desk.log(refused("chat", why));
        }
    }

    /// Stop the button's wait in the messenger.
    pub fn answered(api: &Api, query: &str) {
        let _ = api.call("answerCallbackQuery", json!({ "callback_query_id": query }));
    }
}

fn allowed(target: &'static str) -> Logged {
    Logged {
        allowed: true,
        target,
        reason: None,
    }
}

fn refused(target: &'static str, why: &'static str) -> Logged {
    Logged {
        allowed: false,
        target,
        reason: Some(why),
    }
}
