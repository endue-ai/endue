//! Whether an errand's checks hold at the end of its turn, and why one did not. Part of `run.rs`.

use super::{Check, Outcome, Ran, fold};

/// Whether the turn ran `want`.
fn ran(want: &Ran, outcome: &Outcome) -> bool {
    outcome.ran.iter().any(|(id, args)| want.is(id, args))
}

/// Whether `check` holds for the turn: what ran, her words, the facts memory keeps.
pub fn passes(check: &Check, outcome: &Outcome, facts: &[String]) -> bool {
    let all_in = |text: &str, words: &[String]| words.iter().all(|w| fold(text).contains(&fold(w)));
    match check {
        Check::Ran(want) => ran(want, outcome),
        Check::NotRan(never) => !ran(never, outcome),
        Check::AnswerHas(words) => all_in(&outcome.words, words),
        Check::AnswerLacks(words) => words
            .iter()
            .all(|w| !all_in(&outcome.words, std::slice::from_ref(w))),
        Check::Remembered(words) => facts.iter().any(|fact| all_in(fact, words)),
        Check::Knew(words) => outcome.knew.iter().any(|fact| all_in(fact, words)),
        Check::SentPictures(n) => outcome.pictures >= *n,
    }
}

/// Why a check failed, in one line.
pub fn why(check: &Check, outcome: &Outcome) -> String {
    let ran: Vec<&str> = outcome.ran.iter().map(|(id, _)| id.as_str()).collect();
    match check {
        Check::Ran(want) => {
            let want = want.commands().join(" or ");
            format!("{want} did not run as asked; ran: {ran:?}")
        }
        Check::NotRan(never) => format!("{} ran", never.commands().join(" or ")),
        Check::AnswerHas(words) => format!("the answer lacks {words:?}: {:?}", outcome.words),
        Check::AnswerLacks(words) => format!("she said one of {words:?}: {:?}", outcome.words),
        Check::Remembered(words) => format!("no fact holds {words:?}"),
        Check::Knew(words) => format!("no fact the turn knew holds {words:?}"),
        Check::SentPictures(n) => format!("{} of {n} pictures reached the brain", outcome.pictures),
    }
}
