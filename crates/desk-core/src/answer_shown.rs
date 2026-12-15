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

/// Turns whose last answered call is kept, at most; a turn that never took its own is dropped.
const KEPT: usize = 64;

/// The last answered call's `Shown` of each turn that is running a call.
#[derive(Default)]
pub(crate) struct AnswersShown(Mutex<HashMap<String, Shown>>);

impl AnswersShown {
    /// A call of the desk's turn `turn` was answered: what it showed replaces what an earlier call
    /// of the turn left.
    pub(crate) fn answered(&self, turn: &str, shown: Shown) {
        let mut kept = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        if shown == Shown::default() {
            kept.remove(turn);
            return;
        }
        if kept.len() >= KEPT && !kept.contains_key(turn) {
            kept.clear();
        }
        kept.insert(turn.to_owned(), shown);
    }

    /// An answer to a call of turn `turn`, if the call had one, gives up what it showed.
    pub(crate) fn keep(&self, turn: Option<&str>, params: &mut CmdAnswerParams) {
        if let Some(turn) = turn {
            self.answered(turn, Shown::of(params));
        }
    }

    /// What the last answered call of turn `turn` showed, once.
    pub(crate) fn take(&self, turn: &str) -> Shown {
        let mut kept = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        kept.remove(turn).unwrap_or_default()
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
        kept.answered("t1", Shown::of(&mut answer(true, "first")));
        kept.answered("t1", Shown::of(&mut answer(true, "second")));
        assert_eq!(kept.take("t1").gist.as_deref(), Some("second"));
        assert_eq!(kept.take("t1"), Shown::default());
    }

    #[test]
    fn an_answer_that_shows_nothing_clears_the_last_one() {
        let kept = AnswersShown::default();
        kept.answered("t1", Shown::of(&mut answer(true, "first")));
        kept.answered("t1", Shown::default());
        assert_eq!(kept.take("t1"), Shown::default());
    }

    #[test]
    fn turns_that_never_take_theirs_are_dropped() {
        let kept = AnswersShown::default();
        for n in 0..KEPT {
            kept.answered(&format!("t{n}"), Shown::of(&mut answer(true, "left")));
        }
        kept.answered("late", Shown::of(&mut answer(true, "late")));
        assert_eq!(kept.take("t0"), Shown::default());
        assert_eq!(kept.take("late").gist.as_deref(), Some("late"));
    }
}
