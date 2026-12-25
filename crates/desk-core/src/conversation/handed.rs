//! What a turn does once its brain cannot answer (ADR 0094, ADR 0405, ADR 0902), for brain.say
//! (conversation.rs) and brain.ask (core_ask.rs) alike. The brains after it are asked in the desk's
//! order, and the first that answers ends the turn. One standing in never waits, and says nothing
//! of why it could not answer: with none of them the turn is the chosen brain's again, which says
//! what would fix it at once, or waits while time may bring one of them back.

use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use desk_brain::{BrainFailure, Unavailable};
use desk_bridge::{BrainName, BrainTurnReason};

use super::{BrainOptions, Conversation, Line};
use crate::conversation_sink::Sink;
use crate::eris_lines::{FALLBACK_LINE, OFFLINE_LINE, localized, unavailable_line};

/// Where a turn goes when its brain cannot be reached (ADR 0094, amended for FT-01): the brains
/// after it in the desk's order, and whether Eris has said so since the chosen brain last answered.
#[derive(Clone)]
pub(crate) struct Fallback {
    pub chain: Vec<(BrainName, Arc<Conversation>)>,
    pub said: Arc<AtomicBool>,
    /// The chain of a brain that stands in: its answers do not mean the chosen one is back.
    pub standing_in: bool,
}

/// What came of asking the brains after the one a turn was for.
pub(crate) enum Stood {
    /// One of them took the turn, which is over.
    In,
    /// None could. `soon`: one is out of reach in a way that may pass.
    Down { soon: bool },
}

impl Fallback {
    /// The first brain of the chain that can answer now, and the chain after it.
    pub(crate) fn next(&self) -> Option<(BrainName, Arc<Conversation>, Fallback)> {
        let at = self.chain.iter().position(|(_, to)| to.reachable())?;
        let (name, to) = self.chain[at].clone();
        let rest = Fallback {
            chain: self.chain[at + 1..].to_vec(),
            said: Arc::clone(&self.said),
            standing_in: true,
        };
        Some((name, to, rest))
    }

    /// Ask the brains of the chain that are here, in order, until `ask` says one took the turn:
    /// it answers why a brain could not. One that only the person can bring back leaves the chain;
    /// one out of reach stays, for the turn's next look.
    pub(crate) fn ask(
        &mut self,
        mut ask: impl FnMut(BrainName, &Arc<Conversation>) -> Option<BrainFailure>,
    ) -> Stood {
        let (mut at, mut soon) = (0, false);
        while let Some((name, to)) = self.chain.get(at).cloned() {
            if to.reachable() {
                let Some(why) = ask(name, &to) else {
                    return Stood::In;
                };
                if !passes(&why) {
                    self.chain.remove(at);
                    continue;
                }
                soon = true;
            }
            at += 1;
        }
        Stood::Down { soon }
    }
}

/// Whether a brain that failed for `why` may answer in a moment, with nobody doing anything.
fn passes(why: &BrainFailure) -> bool {
    matches!(why, BrainFailure::Unreachable(why) if Unavailable::of(why).is_none())
}

/// A turn handed to a brain that stands in for the one that could not answer it.
pub(super) struct Handed {
    /// What Eris says before the answer the first time: another brain gives it. None once said.
    pub(super) unsaid: Option<&'static str>,
    /// The turn said it is offline, and not yet that it is back.
    pub(super) offline: bool,
    /// Why the last brain asked could not answer. None once the turn is over.
    pub(super) back: Option<BrainFailure>,
}

/// A turn no brain answers yet: since when, and how long it waits next.
pub(crate) struct Outage {
    since: Instant,
    wait: Duration,
}

/// What such a turn does now.
pub(crate) enum Next {
    /// It ends with this line, which says why and what would fix it, and this reason.
    End(&'static str, BrainTurnReason),
    /// It waits this long and asks again.
    Wait(Duration),
}

impl Outage {
    pub(crate) fn new(options: &BrainOptions) -> Self {
        Self {
            since: Instant::now(),
            wait: options.retry,
        }
    }

    /// The chosen brain failed for `why` and no other took the turn; `soon`: one of them may in a
    /// moment. What only the person can fix is said at once; else the turn waits, `give_up` long at
    /// most (FT-01).
    pub(crate) fn next(&mut self, options: &BrainOptions, why: &BrainFailure, soon: bool) -> Next {
        let fix = unavailable_line(why);
        if self.since.elapsed() >= options.give_up || (fix.is_some() && !soon) {
            let (line, reason) = fix.unwrap_or((OFFLINE_LINE, BrainTurnReason::NoBrain));
            return Next::End(line, reason);
        }
        let wait = self.wait;
        self.wait = (wait * 2).min(options.max_retry);
        Next::Wait(wait)
    }
}

impl Conversation {
    /// Whether this brain would only refuse turn `turn`: it answers in words, and the turn offers
    /// the desk's tools (ADR 0794).
    pub(super) fn wordy(&self, turn: &str) -> bool {
        self.options.words_only && self.tools().is_some_and(|tools| tools.offers(turn))
    }

    /// Ask the brains of `chain` for the turn of `sink`, which this one could not answer for `why`.
    pub(super) fn stand_ins(
        &self,
        sink: &mut Sink<'_>,
        line: Line<'_>,
        chain: Option<&mut Fallback>,
        why: &BrainFailure,
    ) -> Stood {
        let Some(chain) = chain else {
            return Stood::Down { soon: false };
        };
        // One in words only is asked last for a turn it would refuse.
        chain.chain.sort_by_key(|(_, to)| to.wordy(sink.turn));
        let said = Arc::clone(&chain.said);
        let first = !said.swap(true, Ordering::SeqCst);
        let mut handed = Handed {
            unsaid: first.then(|| localized(FALLBACK_LINE, line.language)),
            offline: sink.offline,
            back: Some(why.clone()),
        };
        let tools = self.tools();
        let (mut mode, mut last) = (self.options.mode.clone(), None);
        let stood = chain.ask(|name, to| {
            // The first turn of an outage keeps why in the desk's log (#1110).
            if let Some(tools) = tools.as_ref().filter(|_| handed.unsaid.is_some()) {
                tools.stood_in(sink.turn, &mode, name, handed.back.take());
            }
            to.run_handed(sink.turn, line, &mut handed);
            (mode, last) = (to.options.mode.clone(), Some(name));
            handed.back.clone()
        });
        sink.offline = handed.offline;
        if handed.unsaid.is_some() {
            // Nobody answered in its place: the first that does still says so.
            said.store(false, Ordering::SeqCst);
        }
        if let (Stood::Down { .. }, Some(name), Some(tools)) = (&stood, last, tools) {
            tools.stood_down(sink.turn, &mode, name, handed.back);
        }
        stood
    }
}
