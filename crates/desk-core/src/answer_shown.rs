//! What a provider's answer showed (ADR 0760): where in its own window the answer lies and one line
//! of what it found or did, as `cmd.answer` gave them. Kept for the desk's turn whose call it
//! answered, until that call's `tool-result` step takes it.

use std::collections::HashMap;
use std::sync::{Mutex, PoisonError};

use desk_bridge::{CmdAnswerParams, CmdFocus, CmdGist};

/// What one answer showed: where it lies, and one line of it.
#[derive(Debug, Clone, Default, PartialEq)]
pub(crate) struct Shown {
    pub(crate) focus: Option<CmdFocus>,
    pub(crate) gist: Option<CmdGist>,
}

impl Shown {
    /// Takes what an answer showed out of it: its focus, and its gist when it has a result.
    pub(crate) fn of(params: &mut CmdAnswerParams) -> Self {
        let gist = params.gist.take().filter(|_| params.result.is_some());
        Self {
            focus: params.focus.take(),
            gist,
        }
    }
}

/// Turns whose answered calls are kept, at most; a turn that never took its own is dropped.
const KEPT: usize = 64;
/// Answered calls kept for one turn, at most: the oldest go first.
const PER_TURN: usize = 32;

/// What the answered calls of each turn that is running calls showed, by invocation: one call takes
/// its own (`claim`) when calls of a turn run together (ADR 0776), a call run alone the latest.
#[derive(Default)]
pub(crate) struct AnswersShown(Mutex<HashMap<String, Vec<(String, Shown)>>>);

impl AnswersShown {
    /// Invocation `invocation` of the desk's turn `turn` was answered: what it showed is the turn's
    /// latest, even when it showed nothing.
    pub(crate) fn answered(&self, turn: &str, invocation: &str, shown: Shown) {
        let mut kept = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        if kept.len() >= KEPT && !kept.contains_key(turn) {
            kept.clear();
        }
        let calls = kept.entry(turn.to_owned()).or_default();
        calls.retain(|(id, _)| id != invocation);
        if calls.len() >= PER_TURN {
            calls.remove(0);
        }
        calls.push((invocation.to_owned(), shown));
    }

    /// An answer to a call of turn `turn`, if the call had one, gives up what it showed.
    pub(crate) fn keep(&self, turn: Option<&str>, params: &mut CmdAnswerParams) {
        if let Some(turn) = turn {
            let invocation = params.invocation_id.clone();
            self.answered(turn, &invocation, Shown::of(params));
        }
    }

    /// What the last answered call of turn `turn` showed, once: the turn's other answers go too.
    pub(crate) fn take(&self, turn: &str) -> Shown {
        let mut kept = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        let calls = kept.remove(turn).unwrap_or_default();
        calls
            .into_iter()
            .last()
            .map(|(_, shown)| shown)
            .unwrap_or_default()
    }

    /// What invocation `invocation` of turn `turn` showed, once.
    pub(crate) fn claim(&self, turn: &str, invocation: &str) -> Shown {
        let mut kept = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        let Some(calls) = kept.get_mut(turn) else {
            return Shown::default();
        };
        let at = calls.iter().position(|(id, _)| id == invocation);
        let shown = at.map(|at| calls.remove(at).1).unwrap_or_default();
        if calls.is_empty() {
            kept.remove(turn);
        }
        shown
    }
}

#[cfg(test)]
mod tests {
    use desk_bridge::{CmdFocusKind, CmdFocusRegion};
    use serde_json::json;

    use super::*;

    fn focus() -> CmdFocus {
        CmdFocus {
            surface: None,
            window: None,
            regions: vec![CmdFocusRegion {
                x: 12.5,
                y: 146.5,
                width: 324.5,
                height: 27.5,
                kind: CmdFocusKind::Read,
            }],
        }
    }

    fn answer(result: bool, gist: &str) -> CmdAnswerParams {
        CmdAnswerParams {
            invocation_id: "i-1".to_owned(),
            result: result.then(|| json!({ "total": "420M" })),
            error: None,
            focus: Some(focus()),
            gist: Some(gist.to_owned()),
        }
    }

    #[test]
    fn an_answer_gives_up_its_focus_and_gist() {
        let mut params = answer(true, "420M · +18%");
        let shown = Shown::of(&mut params);
        assert_eq!(shown.focus, Some(focus()));
        assert_eq!(shown.gist.as_deref(), Some("420M · +18%"));
        assert_eq!((params.focus, params.gist), (None, None));
    }

    #[test]
    fn a_gist_goes_only_with_a_result() {
        let shown = Shown::of(&mut answer(false, "nothing came back"));
        assert_eq!(shown.focus, Some(focus()));
        assert_eq!(shown.gist, None);
    }

    #[test]
    fn a_turn_takes_its_last_answer_once() {
        let kept = AnswersShown::default();
        kept.answered("t1", "i-1", Shown::of(&mut answer(true, "first")));
        kept.answered("t1", "i-2", Shown::of(&mut answer(true, "second")));
        assert_eq!(kept.take("t1").gist.as_deref(), Some("second"));
        assert_eq!(kept.take("t1"), Shown::default());
    }

    #[test]
    fn an_answer_that_shows_nothing_clears_the_last_one() {
        let kept = AnswersShown::default();
        kept.answered("t1", "i-1", Shown::of(&mut answer(true, "first")));
        kept.answered("t1", "i-2", Shown::default());
        assert_eq!(kept.take("t1"), Shown::default());
    }

    #[test]
    fn turns_that_never_take_theirs_are_dropped() {
        let kept = AnswersShown::default();
        for n in 0..KEPT {
            kept.answered(
                &format!("t{n}"),
                "i-1",
                Shown::of(&mut answer(true, "left")),
            );
        }
        kept.answered("late", "i-1", Shown::of(&mut answer(true, "late")));
        assert_eq!(kept.take("t0"), Shown::default());
        assert_eq!(kept.take("late").gist.as_deref(), Some("late"));
    }

    #[test]
    fn calls_that_run_together_each_claim_their_own() {
        let kept = AnswersShown::default();
        kept.answered("t1", "i-1", Shown::of(&mut answer(true, "first")));
        kept.answered("t1", "i-2", Shown::of(&mut answer(true, "second")));
        assert_eq!(kept.claim("t1", "i-1").gist.as_deref(), Some("first"));
        assert_eq!(kept.claim("t1", "i-1"), Shown::default());
        assert_eq!(kept.claim("t1", "i-2").gist.as_deref(), Some("second"));
        assert_eq!(kept.take("t1"), Shown::default());
    }
}
