//! What the host and the server's threads share: the desk, the device file, the pairing that waits,
//! the hub of streams and turns, the page, Eris's questions, when each phone was last seen, and how
//! much the log was told of strangers.

use std::collections::HashMap;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, SystemTime};

use crate::desk::Desk;
use crate::hub::Hub;
use crate::page::Page;
use crate::pairing::{Pending, rfc3339};
use crate::questions::Questions;
use crate::seal::Key;
use crate::store::Store;
use crate::told::Strangers;

pub struct Shared {
    pub desk: Arc<dyn Desk>,
    pub store: Mutex<Store>,
    pub pending: Mutex<Option<Pending>>,
    pub hub: Hub,
    pub page: Option<Page>,
    /// Eris's questions for the open pages, and the phone lines that wait for the runtime's verdict.
    pub questions: Questions,
    /// How long a phone's line waits for that verdict before it goes to Eris.
    pub verdict_wait: Duration,
    /// What the log was told this hour of requests that no paired phone sealed.
    pub strangers: Strangers,
    seen: Mutex<HashMap<String, String>>,
}

pub fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// Whose key opens a request: a paired phone's, or the pairing's that waits.
pub enum Holder {
    Paired(Key),
    Pairing(Key),
}

impl Shared {
    pub fn new(desk: Arc<dyn Desk>, store: Store, verdict_wait: Duration) -> Self {
        Self {
            desk,
            store: Mutex::new(store),
            pending: Mutex::new(None),
            hub: Hub::default(),
            page: Page::build().ok(),
            questions: Questions::default(),
            verdict_wait,
            strangers: Strangers::default(),
            seen: Mutex::new(HashMap::new()),
        }
    }

    /// The key that opens `device`'s requests, if it is paired or waits to pair.
    pub fn holder(&self, device: &str, now: SystemTime) -> Option<Holder> {
        let store = lock(&self.store);
        if let Some(paired) = store.device(device) {
            return Key::from_text(&paired.key).map(Holder::Paired);
        }
        drop(store);
        let mut pending = lock(&self.pending);
        if pending.as_ref().is_some_and(|p| p.expired(now)) {
            *pending = None;
        }
        pending
            .as_ref()
            .filter(|p| p.device_id == device)
            .map(|p| Holder::Pairing(p.key.clone()))
    }

    /// End the pairing that waits for `device`: true for the one caller that ended it.
    pub fn take_pending(&self, device: &str) -> bool {
        let mut pending = lock(&self.pending);
        let waits = pending.as_ref().is_some_and(|p| p.device_id == device);
        if waits {
            *pending = None;
        }
        waits
    }

    /// `device` made a request now.
    pub fn saw(&self, device: &str, now: SystemTime) {
        lock(&self.seen).insert(device.to_owned(), rfc3339(now));
    }

    /// When `device` last made a request in this run.
    pub fn seen(&self, device: &str) -> Option<String> {
        lock(&self.seen).get(device).cloned()
    }
}
