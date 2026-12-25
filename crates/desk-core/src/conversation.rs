//! The leased brain.say session, streamed turns and their desk tools (ADR 0088).
//! Turns wait while the brain is offline and report completion after memory (ADR 0096).

mod attempt;
mod begun;
mod follow;
mod handed;
mod held;
mod images;
mod lanes;
mod limits;
mod settle;
mod sibling;
mod window;

use std::mem;
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, OnceLock, Weak};
use std::thread;

use desk_brain::{Brain, BrainFailure, LeaseHolder};
use desk_bridge::{BrainTurnKind, BrainTurnReason};

pub use crate::brain_options::{BrainMode, BrainOptions};
pub(crate) use crate::conversation_tools::Tools;
pub(crate) use crate::desk_context::{Line, Said};
pub use crate::eris_lines::*;
use crate::lease::{LeaseClient, LeaseError};
use crate::sessions::{SessionStore, Speaker};
use crate::{conversation_sink::Sink, events::EventBus};
use attempt::Stop;
use handed::Handed;
pub(crate) use handed::{Fallback, Next, Outage, Stood};
use held::Held;
pub(crate) use limits::Limits;

pub(crate) struct Conversation {
    brain: Arc<dyn Brain>,
    events: EventBus,
    options: BrainOptions,
    /// This desk as other desks see it in lease conflicts; brain.ask's leases name it too.
    holder: LeaseHolder,
    state: Mutex<State>,
    /// Whether a turn holds that session now (`lanes::Taken`).
    taken: AtomicBool,
    /// Turn and ask numbers, shared by every brain a desk chooses from, so ids never repeat.
    pub(crate) turns: Arc<AtomicU64>,
    pub(crate) asks: Arc<AtomicU64>,
    tools: OnceLock<Weak<dyn Tools>>,
    /// A lane's conversation: the one whose session was taken when its turn came (ADR 0727).
    lane_of: OnceLock<Weak<Conversation>>,
    /// How many of this conversation's turns run on lanes now.
    lanes: AtomicUsize,
    /// This conversation's session as its last turn opened it, read without the session's lock.
    session_seen: Mutex<Option<String>>,
    /// Where each of its going turns runs, for a line that follows one (ADR 0779).
    places: follow::Places,
}

struct State {
    store: SessionStore,
    lease: LeaseClient,
    /// Whether this run has opened its session yet: the first opening takes the lease over.
    opened: bool,
    /// What the brain said when it last refused or failed, for the log (never the person's line).
    why: Option<BrainFailure>,
}

impl Conversation {
    pub(crate) fn new(brain: Arc<dyn Brain>, events: EventBus, options: BrainOptions) -> Arc<Self> {
        Self::counted(brain, events, options, Arc::default(), Arc::default())
    }

    pub(crate) fn counted(
        brain: Arc<dyn Brain>,
        events: EventBus,
        options: BrainOptions,
        turns: Arc<AtomicU64>,
        asks: Arc<AtomicU64>,
    ) -> Arc<Self> {
        let store = SessionStore::open(options.state_file.clone());
        let holder = LeaseHolder {
            desk_id: store.desk_id().to_owned(),
            name: options.desk_name.clone(),
        };
        let lease = LeaseClient::new(brain.clone(), holder.clone(), options.ttl_seconds);
        Arc::new(Self {
            brain,
            events,
            options,
            holder,
            state: Mutex::new(State {
                store,
                lease,
                opened: false,
                why: None,
            }),
            taken: AtomicBool::new(false),
            turns,
            asks,
            tools: OnceLock::new(),
            lane_of: OnceLock::new(),
            lanes: AtomicUsize::new(0),
            session_seen: Mutex::new(None),
            places: follow::Places::default(),
        })
    }

    /// Run the brain's tools through `tools` from now on. The first one set stays.
    pub(crate) fn route(&self, tools: Weak<dyn Tools>) {
        let _ = self.tools.set(tools);
    }

    /// The id of the next brain.say turn: `t1`, `t2` and on. Whoever says it first writes down what
    /// goes with it: a turn may be over before `say` returns, and takes with it only what it finds.
    pub(crate) fn next_turn(&self) -> String {
        format!("t{}", self.turns.fetch_add(1, Ordering::Relaxed) + 1)
    }

    /// Start `turn` (`next_turn`); its events follow as brain.turn with that id. `desk` is what the
    /// person sees (ADR 0109), `attached` what they handed her (ED-12), `after` the turn it follows
    /// (ADR 0779). While the brain cannot be reached, a reachable `fallback` answers.
    pub(crate) fn say(
        self: &Arc<Self>,
        turn: &str,
        text: &str,
        said: Said,
        fallback: Option<Fallback>,
    ) {
        let (this, id, text) = (Arc::clone(self), turn.to_owned(), text.to_owned());
        let language = said.language;
        let before = said
            .after
            .as_deref()
            .and_then(|after| self.places.get(after));
        let place = self.places.open(turn);
        let spawned = thread::Builder::new()
            .name("desk-brain-turn".to_owned())
            .spawn(move || {
                crate::official_tools::person_turn(said.person, said.own.as_deref());
                if let (Some(tools), Some(of)) = (this.tools(), &said.conversation) {
                    tools.begun(&id, of);
                }
                let line = Line {
                    text: &text,
                    primer: said.primer.as_deref(),
                    going: said.going.as_deref(),
                    desk: said.desk.as_ref(),
                    language,
                    attached: &said.attached,
                    spoken: said.spoken,
                };
                // A short line may run without the brain (ADR 0472). While another turn holds the
                // session, this one runs beside it (ADR 0727); one that follows a turn waits for it
                // and runs where it ran (ADR 0779). A brain in words only hands it on (ADR 0794).
                let quick = || this.tools().is_some_and(|tools| tools.quick(&id, &text));
                this.start_placed(&id, line, fallback, (before, &place), quick);
                this.places.close(&id);
                this.tools().inspect(|tools| tools.ended(&id));
            });
        if spawned.is_err() {
            Sink::new(&self.events, turn)
                .publish(BrainTurnKind::Error, Some(localized(FAILED_LINE, language)));
            self.places.close(turn);
            self.tools().inspect(|tools| tools.ended(turn));
        }
    }

    /// Open `session_id` on this desk, taking its lease over from any other desk.
    pub(crate) fn open(&self, session_id: &str) -> Result<(), LeaseError> {
        let mut state = self.lock();
        if state.store.session_id() != Some(session_id) {
            state.store.set_session(Some(session_id.to_owned()));
            if let Some(tools) = self.tools.get().and_then(Weak::upgrade) {
                tools.session_closed();
            }
        }
        state.lease.acquire(session_id, true)?;
        state.opened = true;
        Ok(())
    }

    pub(crate) fn session_id(&self) -> Option<String> {
        self.lock().store.session_id().map(str::to_owned)
    }

    pub(crate) fn brain(&self) -> &Arc<dyn Brain> {
        &self.brain
    }

    /// Whether the brain answers at all now: anything but `Unreachable` from its spaces.
    pub(crate) fn reachable(&self) -> bool {
        !matches!(self.brain.list_spaces(), Err(BrainFailure::Unreachable(_)))
    }

    pub(crate) fn mode(&self) -> &BrainMode {
        &self.options.mode
    }

    /// What brain.ask (core_ask) shares with the conversation: the bus, the options and the holder,
    /// none of them behind the session's lock.
    pub(crate) fn events(&self) -> &EventBus {
        &self.events
    }

    pub(crate) fn options(&self) -> &BrainOptions {
        &self.options
    }

    pub(crate) fn holder(&self) -> &LeaseHolder {
        &self.holder
    }

    /// The id of the next brain.ask turn: `a1`, `a2` and on, apart from brain.say's `t` turns.
    pub(crate) fn next_ask(&self) -> String {
        format!("a{}", self.asks.fetch_add(1, Ordering::Relaxed) + 1)
    }

    /// Run turn `turn` on this brain. A turn `handed` to it, which stands in for another, is over
    /// or goes back with why it could not answer (`Handed::back`).
    fn run(
        &self,
        turn: &str,
        line: Line<'_>,
        fallback: Option<&Fallback>,
        handed: Option<&mut Handed>,
    ) {
        let mut sink = Sink::new(&self.events, turn);
        sink.stop = self.tools().and_then(|tools| tools.stop(turn));
        sink.done = self.tools().and_then(|tools| tools.done(turn));
        let Some(handed) = handed else {
            self.go(&mut sink, line, fallback, false);
            return;
        };
        (sink.prefix, sink.offline) = (handed.unsaid, handed.offline);
        handed.back = self.go(&mut sink, line, fallback, true);
        (handed.unsaid, handed.offline) = (sink.prefix, sink.offline);
    }

    /// Ask the brain until the turn is over; standing in, answer why it could not, when it could not.
    fn go(
        &self,
        sink: &mut Sink<'_>,
        line: Line<'_>,
        fallback: Option<&Fallback>,
        stands_in: bool,
    ) -> Option<BrainFailure> {
        let mut state = self.take();
        let remembered = crate::attachments::remembered(line.text, line.attached);
        state.store.record(Speaker::Person, &remembered);
        let mut held = Held::default();
        let (mut chain, mut outage, mut again) = (fallback.cloned(), None, 0);
        loop {
            let attempt = match self.attempt(&mut state, sink, &mut held, line) {
                Err(_) if sink.stopped() => Err(Stop::Stopped),
                attempt => attempt,
            };
            let Err(stop) = attempt else {
                let answer = mem::take(&mut sink.answer);
                state.store.record(Speaker::Eris, &answer);
                if let Some(tools) = self.tools() {
                    tools.finished(&remembered, &answer, mem::take(&mut sink.steps));
                }
                // Only now, with the episode kept, does the turn say completed (#575), and with the
                // session free: a line said on that completed goes on in it, not beside it.
                let session = state.store.session_id().map(str::to_owned);
                drop(state);
                held.release(sink);
                self.settle(sink.turn, session);
                if let Some(fallback) = fallback.filter(|f| !f.standing_in) {
                    fallback.said.store(false, Ordering::SeqCst);
                }
                return None;
            };
            if matches!(stop, Stop::Stopped) {
                // brain.stop ended the turn and said so; nothing of it is kept.
                return None;
            }
            // A turn the brain completed and the desk still fails says both, as it always has.
            held.release(sink);
            if matches!(stop, Stop::Again) && again < 3 {
                again += 1;
                continue;
            }
            let why = state.why.take();
            if stands_in && stop.goes_back(sink, why.as_ref()) {
                let ended = || BrainFailure::Protocol("the turn ended without an answer".into());
                return Some(why.unwrap_or_else(ended));
            }
            let (said, reason) = match (stop, &why) {
                (Stop::Unreachable, Some(out)) => {
                    // Nothing below holds the session, so other calls are not held up by an absent
                    // brain. The brains after it are asked each time (ADR 0094, ADR 0405).
                    drop(state);
                    let outage = outage.get_or_insert_with(|| Outage::new(&self.options));
                    let Stood::Down { soon } = self.stand_ins(sink, line, chain.as_mut(), out)
                    else {
                        return None;
                    };
                    match outage.next(&self.options, out, soon) {
                        Next::End(said, reason) => (said, reason),
                        Next::Wait(wait) => {
                            if !mem::replace(&mut sink.offline, true) {
                                let said = localized(OFFLINE_LINE, line.language);
                                let reason = Some(BrainTurnReason::NoBrain);
                                sink.publish_why(BrainTurnKind::Offline, Some(said), reason);
                            }
                            thread::sleep(wait);
                            if sink.stopped() {
                                return None;
                            }
                            state = self.take();
                            continue;
                        }
                    }
                }
                (stop, _) => {
                    // The session is free before the turn says it failed, too.
                    drop(state);
                    stop.said()
                }
            };
            // A limit's own words say when it is over.
            let limit = (why.as_ref().filter(|_| reason == BrainTurnReason::Failed))
                .and_then(limit_message)
                .map(str::to_owned);
            let said = limit.as_deref().unwrap_or(localized(said, line.language));
            self.failed(sink, reason, why, said);
            return None;
        }
    }

    /// End the turn with `line` and why, logged first in the desk's log (never the person's line).
    fn failed(
        &self,
        sink: &Sink<'_>,
        reason: BrainTurnReason,
        why: Option<BrainFailure>,
        line: &str,
    ) {
        if let Some(tools) = self.tools() {
            tools.failed(sink.turn, &self.options.mode, reason, why);
        }
        sink.publish_why(BrainTurnKind::Error, Some(line), Some(reason));
    }

    pub(crate) fn log_ask_failure(
        &self,
        turn: &str,
        reason: BrainTurnReason,
        failure: BrainFailure,
    ) {
        if let Some(tools) = self.tools() {
            tools.failed(turn, &self.options.mode, reason, Some(failure));
        }
    }

    fn tools(&self) -> Option<Arc<dyn Tools>> {
        self.tools.get().and_then(Weak::upgrade)
    }

    fn lock(&self) -> MutexGuard<'_, State> {
        self.state
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }
}
