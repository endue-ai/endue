//! Whose looks and acts belong together (ADR 0897, ADR 0899): an agent's, within one request of its
//! person's. An agent goes on with several requests at once, so what one was shown and what it did
//! in vain says nothing about another.

use std::collections::VecDeque;
use std::sync::Mutex;

use desk_bridge::BridgeError;

use super::acting::Acting;
use crate::agents::agent_of;
use crate::approvals::current_task;
use crate::handler::Core;

/// An agent and the request it goes on with; no request for one that acts on its own.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct Asker {
    pub(super) agent: String,
    pub(super) turn: Option<String>,
}

impl Asker {
    pub(super) fn of(acting: &Acting) -> Self {
        Self {
            agent: acting.agent.clone(),
            turn: acting.turn.clone().or_else(current_task),
        }
    }
}

impl Core {
    /// The agent a read of `caller` is for: the one whose invocation it serves, or `caller` itself.
    /// `None` for what an app or the desk reads on its own account.
    pub(super) fn looker(
        &self,
        caller: &str,
        invocation: Option<&str>,
    ) -> Result<Option<Asker>, BridgeError> {
        if let Some(id) = invocation {
            let agent = self.cmd_agent(caller, id, None)?;
            return Ok(agent.map(|agent| Asker {
                agent: agent.caller,
                turn: agent.turn,
            }));
        }
        Ok(agent_of(caller).is_some().then(|| Asker {
            agent: caller.to_owned(),
            turn: current_task(),
        }))
    }
}

/// Something kept for each asker, at most `MOST` of them: the one used longest ago goes first.
pub(super) struct PerAsker<T, const MOST: usize>(Mutex<VecDeque<(Asker, T)>>);

impl<T, const MOST: usize> Default for PerAsker<T, MOST> {
    fn default() -> Self {
        Self(Mutex::new(VecDeque::new()))
    }
}

impl<T: Clone + Default, const MOST: usize> PerAsker<T, MOST> {
    /// Change what is kept for `asker`; one not kept yet starts with `new`.
    pub(super) fn with<R>(
        &self,
        asker: &Asker,
        new: impl FnOnce(&VecDeque<(Asker, T)>) -> T,
        change: impl FnOnce(&mut T) -> R,
    ) -> R {
        let mut all = self.0.lock().unwrap_or_else(|e| e.into_inner());
        let at = all.iter().position(|(one, _)| one == asker);
        let kept = at.and_then(|at| all.remove(at)).map(|(_, kept)| kept);
        let mut kept = kept.unwrap_or_else(|| new(&all));
        let answer = change(&mut kept);
        all.push_back((asker.clone(), kept));
        while all.len() > MOST {
            all.pop_front();
        }
        answer
    }

    /// What is kept for `asker`, and whether it is that request's own: without one, what `agent`'s
    /// last request had.
    pub(super) fn of(&self, asker: &Asker) -> Option<(T, bool)> {
        let all = self.0.lock().unwrap_or_else(|e| e.into_inner());
        if let Some((_, own)) = all.iter().find(|(one, _)| one == asker) {
            return Some((own.clone(), true));
        }
        latest(&all, &asker.agent).map(|before| (before, false))
    }
}

/// What the last request of `agent` had.
pub(super) fn latest<T: Clone>(all: &VecDeque<(Asker, T)>, agent: &str) -> Option<T> {
    let last = all.iter().rev().find(|(one, _)| one.agent == agent);
    last.map(|(_, kept)| kept.clone())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn asker(agent: &str, turn: &str) -> Asker {
        Asker {
            agent: agent.to_owned(),
            turn: Some(turn.to_owned()),
        }
    }

    #[test]
    fn each_request_keeps_its_own_and_starts_with_its_agents_last() {
        let kept: PerAsker<Vec<u32>, 3> = PerAsker::default();
        let one = asker("agent:eris", "1");
        assert!(kept.of(&one).is_none());
        kept.with(&one, |_| vec![1], |list| list.push(2));
        assert_eq!(kept.of(&one), Some((vec![1, 2], true)));
        let two = asker("agent:eris", "2");
        assert_eq!(kept.of(&two), Some((vec![1, 2], false)), "what it had last");
        assert!(kept.of(&asker("agent:other", "2")).is_none());
        let begin = |all: &VecDeque<(Asker, Vec<u32>)>| latest(all, "agent:eris").unwrap();
        kept.with(&two, begin, |list| list.push(3));
        assert_eq!(kept.of(&two), Some((vec![1, 2, 3], true)));
        assert_eq!(kept.of(&one), Some((vec![1, 2], true)));
    }

    #[test]
    fn the_one_used_longest_ago_is_dropped() {
        let kept: PerAsker<u32, 2> = PerAsker::default();
        for (turn, n) in [("1", 1), ("2", 2), ("1", 3), ("3", 4)] {
            kept.with(&asker("agent:eris", turn), |_| 0, |one| *one = n);
        }
        assert_eq!(kept.of(&asker("agent:eris", "1")), Some((3, true)));
        assert_eq!(kept.of(&asker("agent:eris", "2")), Some((4, false)));
    }
}
