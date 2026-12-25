//! One reader of the system log for many confinements (ADR 0892). A reader takes a moment to start,
//! so a program that ends at once is refused unheard; commands that follow one another share one,
//! which listens before the first of them runs.

use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};

use crate::OnRefusal;

/// Whom the refusals under each tag are told to.
type Told = Arc<Mutex<HashMap<String, OnRefusal>>>;

/// Hears the refusals of every confinement started with it (`Confine::ears`) and tells each to that
/// confinement's own `on_refusal`. The reader ends with the last to hold it. Elsewhere than on macOS
/// there is no log to read, and only the proxies' refusals are told.
pub struct Ears {
    /// What the tags of its confinements start with.
    tag: String,
    next: AtomicU64,
    told: Told,
    #[cfg(target_os = "macos")]
    _monitor: Option<crate::monitor::Monitor>,
}

impl std::fmt::Debug for Ears {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Ears")
            .field("tag", &self.tag)
            .finish_non_exhaustive()
    }
}

impl Ears {
    /// Start listening: when this answers, the reader has started, or could not in a second.
    pub fn open() -> Arc<Self> {
        let tag = crate::launch::fresh_tag();
        let told = Told::default();
        #[cfg(target_os = "macos")]
        let _monitor = {
            let (tag, told) = (tag.clone(), Arc::clone(&told));
            let start = tag.clone();
            crate::monitor::Monitor::start(&start, move |entry| tell(&told, &tag, entry))
                .ok()
                .inspect(crate::monitor::Monitor::ready)
        };
        Arc::new(Self {
            tag,
            next: AtomicU64::new(0),
            told,
            #[cfg(target_os = "macos")]
            _monitor,
        })
    }

    /// The tag of a new confinement whose refusals go to `on_refusal`.
    pub(crate) fn hear(&self, on_refusal: OnRefusal) -> String {
        let n = self.next.fetch_add(1, Ordering::Relaxed);
        let tag = format!("{}.{n}", self.tag);
        locked(&self.told).insert(tag.clone(), on_refusal);
        tag
    }

    pub(crate) fn forget(&self, tag: &str) {
        locked(&self.told).remove(tag);
    }

    /// Tell what an entry of the log says, as its reader does: for tests.
    #[doc(hidden)]
    pub fn entry(&self, entry: &str) {
        tell(&self.told, &self.tag, entry);
    }
}

/// Tell the refusal in `entry` to the confinement whose tag it carries, one that starts with
/// `start`.
fn tell(told: &Told, start: &str, entry: &str) {
    let Some(at) = entry.find(start) else { return };
    let tag = entry[at..].split_whitespace().next().unwrap_or_default();
    let Some(on_refusal) = locked(told).get(tag).cloned() else {
        return;
    };
    if let Some(refusal) = crate::refusals::parse(entry, tag) {
        on_refusal(refusal);
    }
}

fn locked(told: &Told) -> MutexGuard<'_, HashMap<String, OnRefusal>> {
    told.lock().unwrap_or_else(|p| p.into_inner())
}
