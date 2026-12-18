//! The person's line while they still say it (ADR 0800). brain.foresee hands the words so far to a
//! thread of its own, which asks the decision model the quick path's questions and whether the line
//! is finished, keeps the answer and tells the runtime with brain.foreseen. At the line's end the
//! quick path takes that answer for the same line, or waits for one still asked within its
//! deadline, instead of asking again (core_quick.rs). Lines are the same when their letters and
//! digits match (`line_key`). Only where the quick path would ask the model at the line's end is it
//! asked before, and never twice for one line. The words stay in memory for at most `KEEP`, and
//! are never logged.

use std::collections::VecDeque;
use std::sync::{Arc, Condvar, Mutex, MutexGuard, Weak};
use std::time::{Duration, Instant};

use desk_bridge::{
    BrainForeseeParams, BrainForeseeResult, BrainForeseenData, BrainForeseenEvent, BridgeEvent,
    ErrorCode,
};
use desk_intent::{Decide, Decision, finished, foresight, language_of, line_key};

use crate::core_attention::RUNTIME;
use crate::handler::{Answer, Core, error, json};

/// How long a line's words and what the model said of them stay.
const KEEP: Duration = Duration::from_secs(30);
/// At most this many lines' words stay.
const MOST: usize = 8;

/// A line's words asked about: the model's answer once it came.
struct Seen {
    key: String,
    at: Instant,
    /// The running apps the question named, in its order.
    apps: Vec<String>,
    decision: Option<Decision>,
}

/// What the decision model said of lines before they ended.
#[derive(Default)]
pub(crate) struct Foresight {
    seen: Mutex<VecDeque<Seen>>,
    came: Condvar,
}

/// What a line's end finds of its words.
pub(crate) enum Taken {
    /// The model's answer, with the running apps its question named.
    Came(Decision, Vec<String>),
    /// The model was asked about them and did not answer in time.
    Late,
    /// Nobody asked about them.
    Not,
}

impl Foresight {
    fn lock(&self) -> MutexGuard<'_, VecDeque<Seen>> {
        self.seen.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Ask about `key` with `apps` running: false when it is asked already.
    fn begin(&self, key: &str, apps: &[String]) -> bool {
        let mut seen = self.lock();
        let now = Instant::now();
        seen.retain(|s| now.duration_since(s.at) < KEEP);
        if seen.iter().any(|s| s.key == key) {
            return false;
        }
        if seen.len() >= MOST {
            seen.pop_front();
        }
        seen.push_back(Seen {
            key: key.to_owned(),
            at: now,
            apps: apps.to_vec(),
            decision: None,
        });
        true
    }

    /// The model answered about `key`; without a decision its words go, and the line's end asks.
    fn answered(&self, key: &str, decision: Option<Decision>) {
        let mut seen = self.lock();
        match decision {
            Some(decision) => {
                let asked = seen.iter_mut().find(|s| s.key == key);
                if let Some(asked) = asked {
                    asked.decision = Some(decision);
                }
            }
            None => seen.retain(|s| s.key != key),
        }
        drop(seen);
        self.came.notify_all();
    }

    /// The answer about `line`'s words, taken; one still asked is waited for until `by`.
    pub(crate) fn take(&self, line: &str, by: Instant) -> Taken {
        let key = line_key(line);
        let mut seen = self.lock();
        loop {
            let now = Instant::now();
            let found = seen
                .iter()
                .position(|s| s.key == key && now.duration_since(s.at) < KEEP);
            let Some(at) = found else {
                return Taken::Not;
            };
            if seen[at].decision.is_some() {
                let taken = seen.remove(at).and_then(|s| Some((s.decision?, s.apps)));
                return taken.map_or(Taken::Not, |(decision, apps)| Taken::Came(decision, apps));
            }
            let Some(left) = by.checked_duration_since(now).filter(|l| !l.is_zero()) else {
                return Taken::Late;
            };
            seen = self
                .came
                .wait_timeout(seen, left)
                .map_or_else(|e| e.into_inner().0, |(seen, _)| seen);
        }
    }
}

impl Core {
    pub(crate) fn brain_foresee(&self, caller: &str, params: BrainForeseeParams) -> Answer {
        if caller != RUNTIME {
            let only = "only the desk reads the person's line while they say it".to_owned();
            return Err(error(ErrorCode::PermissionDenied, only));
        }
        let text = params.text.trim().to_owned();
        let key = line_key(&text);
        let lang = language_of(&text);
        let asker = self.quick_asker(&text, lang).ok();
        let core = self.me.get().and_then(Weak::upgrade);
        let (Some(decide), Some(core), false) = (asker, core, key.is_empty()) else {
            return json(BrainForeseeResult { asked: false });
        };
        let apps = self.running_apps();
        if self.quick.foresight.begin(&key, &apps) {
            std::thread::spawn(move || core.foresee(&key, &text, &apps, &decide));
        }
        json(BrainForeseeResult { asked: true })
    }

    /// Ask the decision model about `text`, keep its answer under `key` and tell the runtime.
    fn foresee(&self, key: &str, text: &str, apps: &[String], decide: &Arc<dyn Decide>) {
        let request = foresight(self.quick.catalogue(), text, apps);
        let decision = decide.decide(&request).ok();
        if let Some(decision) = &decision {
            self.heard(decision);
        }
        let decided = decision.filter(|d| matches!(d, Decision::Decided(_)));
        let likely = decided.as_ref().and_then(finished);
        let told = decided.is_some();
        self.quick.foresight.answered(key, decided);
        if !told {
            return;
        }
        let data = BrainForeseenData {
            text: text.to_owned(),
            finished: likely,
        };
        let event = BrainForeseenEvent {
            event: Default::default(),
            data,
        };
        self.events()
            .publish_to(vec![RUNTIME.to_owned()], BridgeEvent::BrainForeseen(event));
    }
}
