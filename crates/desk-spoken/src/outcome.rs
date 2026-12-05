//! What the person sees after a line: one short line and a mark. Steps, paths and reasons stay
//! out of it; the result is what matters to someone who cannot reach for the screen.

use crate::Lang;

/// How a heard line ended.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Outcome {
    /// It ran.
    Done,
    /// It went to Eris, who is on it.
    WithEris,
    /// What it named is not there.
    NotFound(String),
    /// It could not be done.
    Failed,
    /// It waits for a spoken yes.
    AskedYes,
    /// It waits for this number, said aloud.
    AskedCode(u32),
}

/// The mark beside the line.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Mark {
    /// Done.
    Done,
    /// Eris is at work.
    Working,
    /// It needs the person.
    Asking,
    /// It did not happen.
    Problem,
}

/// One line and its mark.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Shown {
    /// The line, a sentence at most.
    pub line: String,
    /// Its mark.
    pub mark: Mark,
}

/// What to show for `heard` once it ended as `outcome`.
pub fn shown(heard: &str, outcome: &Outcome, lang: Lang) -> Shown {
    let heard = heard.trim();
    let (line, mark) = match (outcome, lang) {
        (Outcome::Done, _) => (format!("“{heard}”"), Mark::Done),
        (Outcome::WithEris, _) => (format!("“{heard}”"), Mark::Working),
        (Outcome::NotFound(what), Lang::Ko) => (format!("찾지 못했어요: {what}"), Mark::Problem),
        (Outcome::NotFound(what), Lang::En) => (format!("Couldn't find {what}."), Mark::Problem),
        (Outcome::Failed, Lang::Ko) => {
            ("하지 못했어요. 다시 말해 주세요.".to_owned(), Mark::Problem)
        }
        (Outcome::Failed, Lang::En) => {
            ("That didn't work. Say it again.".to_owned(), Mark::Problem)
        }
        (Outcome::AskedYes, Lang::Ko) => {
            (format!("“{heard}” 할까요? “응” 또는 “취소”"), Mark::Asking)
        }
        (Outcome::AskedYes, Lang::En) => {
            (format!("“{heard}”? Say “yes” or “cancel”."), Mark::Asking)
        }
        (Outcome::AskedCode(code), Lang::Ko) => {
            (format!("“{heard} {code}”라고 말해 주세요."), Mark::Asking)
        }
        (Outcome::AskedCode(code), Lang::En) => (format!("Say “{heard} {code}”."), Mark::Asking),
    };
    Shown { line, mark }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_done_line_is_only_what_was_heard() {
        let shown = shown(" 슬랙 열어 ", &Outcome::Done, Lang::Ko);
        assert_eq!(
            shown,
            Shown {
                line: "“슬랙 열어”".into(),
                mark: Mark::Done
            }
        );
    }

    #[test]
    fn every_outcome_is_one_line() {
        let outcomes = [
            Outcome::Done,
            Outcome::WithEris,
            Outcome::NotFound("Stack".into()),
            Outcome::Failed,
            Outcome::AskedYes,
            Outcome::AskedCode(47),
        ];
        for lang in [Lang::Ko, Lang::En] {
            for outcome in &outcomes {
                let line = shown("send", outcome, lang).line;
                assert!(!line.contains('\n') && line.chars().count() <= 60, "{line}");
            }
        }
        assert_eq!(
            shown("보내", &Outcome::AskedCode(47), Lang::Ko).line,
            "“보내 47”라고 말해 주세요."
        );
    }
}
