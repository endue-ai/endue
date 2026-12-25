//! An agent that gets nowhere is stopped (ADR 0899): an act that changed nothing twice is refused
//! the third time, and after five acts in a row that changed nothing the next is refused until it
//! looked. The reason goes back to the agent, so it tries another way or tells the person. What was
//! in vain ten minutes ago is forgotten: the app may have changed by itself.

use std::time::{Duration, SystemTime};

use desk_bridge::{BridgeError, ComputerOutcome, ErrorCode};
use desk_computer::Action;

use super::acting::Acting;
use super::asker::{Asker, PerAsker};
use crate::handler::error;

/// How often one act may change nothing.
const SAME: usize = 2;
/// How many acts in a row may change nothing before the agent has to look.
const IDLE: usize = 5;
/// The agents' requests kept, the oldest dropped first.
const KEPT: usize = 32;
/// How long an act in vain counts.
const FORGET: Duration = Duration::from_secs(10 * 60);

/// What one agent's request did in vain.
#[derive(Debug, Clone, Default)]
struct Vain {
    /// The last act that changed nothing, and how often in a row.
    last: Option<(Vec<Action>, usize)>,
    /// The acts in a row that changed nothing, since it last looked.
    idle: usize,
    /// When the last of them ended.
    at: Option<SystemTime>,
}

impl Vain {
    /// Forget what was too long ago. A clock set back forgets nothing.
    fn fresh(&mut self, now: SystemTime) {
        let gone = self.at.and_then(|at| now.duration_since(at).ok());
        if gone.is_some_and(|gone| gone > FORGET) {
            *self = Self::default();
        }
    }
}

/// The acts that changed nothing, by whose they are.
#[derive(Default)]
pub(crate) struct Tries(PerAsker<Vain, KEPT>);

impl Tries {
    fn with<T>(&self, asker: &Asker, with: impl FnOnce(&mut Vain) -> T) -> T {
        self.0.with(asker, |_| Vain::default(), with)
    }

    /// Whether `acting` may try `actions` once more.
    pub(super) fn may(
        &self,
        acting: &Acting,
        actions: &[Action],
        now: SystemTime,
    ) -> Result<(), BridgeError> {
        let refused = self.with(&Asker::of(acting), |vain| {
            vain.fresh(now);
            if (vain.last.as_ref()).is_some_and(|(last, times)| last == actions && *times >= SAME) {
                return Some(
                    "this act changed nothing twice: it is not sent again. Look at the app and try \
                     another way, or tell the person what is in the way",
                );
            }
            (vain.idle >= IDLE).then_some(
                "the last five acts changed nothing: look at the app before the next one, and tell \
                 the person if it cannot be done here",
            )
        });
        match refused {
            Some(why) => Err(error(ErrorCode::Cancelled, why.to_owned())),
            None => Ok(()),
        }
    }

    /// Whether `actions` are what `acting` did last, and changed nothing.
    pub(super) fn in_vain(&self, acting: &Acting, actions: &[Action], now: SystemTime) -> bool {
        self.with(&Asker::of(acting), |vain| {
            vain.fresh(now);
            vain.last.as_ref().is_some_and(|(last, _)| last == actions)
        })
    }

    /// `acting`'s act came to `outcome`.
    pub(super) fn came_to(
        &self,
        acting: &Acting,
        actions: &[Action],
        outcome: ComputerOutcome,
        now: SystemTime,
    ) {
        self.with(&Asker::of(acting), |vain| match outcome {
            ComputerOutcome::Changed => *vain = Vain::default(),
            // It may still be on its way.
            ComputerOutcome::Unsure => vain.last = None,
            ComputerOutcome::Same => {
                vain.fresh(now);
                vain.at = Some(now);
                vain.idle += 1;
                let times = match vain.last.take() {
                    Some((last, times)) if last == actions => times + 1,
                    _ => 1,
                };
                vain.last = Some((actions.to_vec(), times));
            }
        });
    }

    /// `asker` looked at the screen: its next act has something to go by.
    pub(super) fn looked(&self, asker: &Asker) {
        self.with(asker, |vain| vain.idle = 0);
    }
}

#[cfg(test)]
mod tests {
    use desk_computer::keys::Chord;

    use super::*;

    const NOW: SystemTime = SystemTime::UNIX_EPOCH;

    fn acting(turn: &str) -> Acting {
        Acting {
            agent: "agent:eris".to_owned(),
            run: None,
            delegated: true,
            turn: Some(turn.to_owned()),
        }
    }

    fn keys(chord: &str) -> Vec<Action> {
        vec![Action::Key(Chord::parse(chord).unwrap())]
    }

    #[test]
    fn the_same_act_that_did_nothing_twice_is_not_sent_again() {
        let tries = Tries::default();
        let (eris, down) = (acting("turn-1"), keys("down"));
        for _ in 0..2 {
            assert!(tries.may(&eris, &down, NOW).is_ok());
            tries.came_to(&eris, &down, ComputerOutcome::Same, NOW);
        }
        let error = tries.may(&eris, &down, NOW).unwrap_err();
        assert_eq!(error.code, ErrorCode::Cancelled);
        tries.looked(&Asker::of(&eris));
        assert!(
            tries.may(&eris, &down, NOW).is_err(),
            "a look does not help it"
        );
        assert!(
            tries.may(&eris, &keys("up"), NOW).is_ok(),
            "another act may"
        );
        assert!(
            tries.may(&acting("turn-2"), &down, NOW).is_ok(),
            "another request"
        );
        tries.came_to(&eris, &keys("up"), ComputerOutcome::Changed, NOW);
        assert!(
            tries.may(&eris, &down, NOW).is_ok(),
            "something changed since"
        );
    }

    #[test]
    fn five_acts_in_vain_wait_for_a_look() {
        let tries = Tries::default();
        let eris = acting("turn-1");
        for chord in ["a", "b", "c", "d"] {
            tries.came_to(&eris, &keys(chord), ComputerOutcome::Same, NOW);
        }
        assert!(tries.may(&eris, &keys("e"), NOW).is_ok());
        tries.came_to(&eris, &keys("e"), ComputerOutcome::Unsure, NOW);
        assert!(
            tries.may(&eris, &keys("e"), NOW).is_ok(),
            "not known to be in vain"
        );
        tries.came_to(&eris, &keys("e"), ComputerOutcome::Same, NOW);
        assert!(tries.may(&eris, &keys("f"), NOW).is_err());
        tries.looked(&Asker::of(&acting("turn-2")));
        assert!(
            tries.may(&eris, &keys("f"), NOW).is_err(),
            "another request looked"
        );
        tries.looked(&Asker::of(&eris));
        assert!(tries.may(&eris, &keys("f"), NOW).is_ok());
    }

    #[test]
    fn what_was_in_vain_ten_minutes_ago_is_forgotten() {
        let tries = Tries::default();
        let (eris, down) = (acting("turn-1"), keys("down"));
        for _ in 0..2 {
            tries.came_to(&eris, &down, ComputerOutcome::Same, NOW + FORGET);
        }
        let may = |at: SystemTime| tries.may(&eris, &down, at).is_ok();
        assert!(!may(NOW), "the clock was set back");
        assert!(!may(NOW + FORGET * 2));
        assert!(may(NOW + FORGET * 2 + Duration::from_secs(1)));
    }

    #[test]
    fn only_the_newest_requests_are_kept() {
        let tries = Tries::default();
        let down = keys("down");
        let first = acting("turn-0");
        for _ in 0..2 {
            tries.came_to(&first, &down, ComputerOutcome::Same, NOW);
        }
        for turn in 1..=KEPT {
            tries.came_to(
                &acting(&format!("turn-{turn}")),
                &down,
                ComputerOutcome::Same,
                NOW,
            );
        }
        assert!(tries.may(&first, &down, NOW).is_ok());
    }
}
