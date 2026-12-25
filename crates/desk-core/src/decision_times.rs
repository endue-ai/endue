//! How long the decision model takes, in the desk's log (channel `brain`). A line goes to the brain when
//! the answer is late (core_quick.rs), and that alone does not say whether the way to endue AI, a new
//! connection or the model took the time. So every call tells how long it ran, also one that nobody waited
//! for any more, what endue AI counts for the model, and for how long no call had run before it. Numbers
//! and the word for no decision; never what was asked or picked.

use std::sync::{Arc, Mutex, Weak};
use std::time::{Duration, Instant};

use desk_bridge::LogLevel;
use desk_intent::{Decide, Decision, DecisionRequest};
use serde_json::{Map, Value, json};

use crate::handler::Core;

/// When the last call to the decision model ended.
#[derive(Default)]
pub(crate) struct LastCall(Mutex<Option<Instant>>);

impl LastCall {
    /// For how long none had run at `now`, if one ran since the desk started.
    fn quiet(&self, now: Instant) -> Option<Duration> {
        let last = self.0.lock().unwrap_or_else(|e| e.into_inner());
        last.map(|at| now.saturating_duration_since(at))
    }

    fn ended(&self) {
        *self.0.lock().unwrap_or_else(|e| e.into_inner()) = Some(Instant::now());
    }
}

/// The decision model's client, with each call's time in the log.
struct Timed {
    client: Arc<dyn Decide>,
    core: Weak<Core>,
}

impl Timed {
    /// Run `call` and log `message` with how long it took and what `tells` adds.
    fn run<T>(
        &self,
        message: &str,
        call: impl FnOnce(&dyn Decide) -> T,
        tells: impl FnOnce(&T, &mut Map<String, Value>),
    ) -> T {
        let core = || self.core.upgrade();
        let began = Instant::now();
        let quiet = core().and_then(|core| core.quick.last_call.quiet(began));
        let came = call(self.client.as_ref());
        let took = began.elapsed();
        if let Some(core) = core() {
            core.quick.last_call.ended();
            let mut fields = Map::new();
            fields.insert("ms".to_owned(), json!(millis(took)));
            if let Some(quiet) = quiet {
                fields.insert("quietMs".to_owned(), json!(millis(quiet)));
            }
            tells(&came, &mut fields);
            core.append("brain", LogLevel::Debug, message.to_owned(), Some(fields));
        }
        came
    }
}

impl Decide for Timed {
    fn decide(&self, request: &DecisionRequest) -> Result<Decision, String> {
        let ask = |client: &dyn Decide| client.decide(request);
        self.run("the decision model was asked", ask, |answer, fields| {
            let (word, model) = match answer {
                Ok(Decision::Decided(decided)) => ("decided", Some(decided.ms)),
                Ok(Decision::Undecided(no)) => (no.reason.as_str(), Some(no.ms)),
                Err(_) => ("failed", None),
            };
            fields.insert("answer".to_owned(), json!(word));
            if let Some(model) = model {
                fields.insert("modelMs".to_owned(), json!(model));
            }
        })
    }

    fn ready(&self) {
        let open = |client: &dyn Decide| client.ready();
        self.run("the decision model was readied", open, |(), _| {});
    }
}

fn millis(took: Duration) -> u64 {
    u64::try_from(took.as_millis()).unwrap_or(u64::MAX)
}

impl Core {
    /// `client`, whose calls the log tells the time of.
    pub(crate) fn timed(&self, client: Arc<dyn Decide>) -> Arc<dyn Decide> {
        match self.me.get() {
            Some(core) => Arc::new(Timed {
                client,
                core: Weak::clone(core),
            }),
            None => client,
        }
    }
}
