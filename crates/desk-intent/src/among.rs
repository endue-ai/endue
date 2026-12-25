//! A question that asks which of a list the line means (ADR 0971): each of the list is a criterion under
//! a key that keeps its place, beside [`NONE`]. A list longer than one question takes goes in several,
//! asked together. The controls of a window are asked about so, and the tools of an app.

use std::collections::BTreeMap;

use crate::met::MOST_CONTEXT;
use crate::questions::MOST_CRITERION;
use crate::rules::MOST_CHARS;
use crate::wire::{ChoiceAnswer, ChoiceQuestion, Decision, DecisionRequest};

/// The answer that names none of them.
pub const NONE: &str = "none";
/// The most questions the relay takes at once.
const QUESTIONS: usize = 8;
/// How likely one of a list is at the least that is asked about once more.
const LIKELY: f64 = 0.01;

/// How a list of one kind is asked about.
pub(crate) struct Among {
    /// The questions are `{name}_1`, `{name}_2`, ...
    pub name: &'static str,
    /// The letter that the keys begin with.
    pub key: char,
    /// The most of the list in one question, beside [`NONE`] (the relay takes 64 criteria).
    pub each: usize,
    pub instructions: &'static str,
    /// When the answer is [`NONE`].
    pub none: &'static str,
}

/// One of a list, as a decision picked it.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Picked {
    /// Its place in the list asked about.
    pub at: usize,
    /// How sure the model is that it is meant and no other, 0 to 1.
    pub sure: f64,
}

impl Among {
    /// The most asked about at once.
    pub const fn most(&self) -> usize {
        QUESTIONS * self.each
    }

    /// What to ask about `line`, said where `around` tells: which of `list`, each in a line, it means.
    /// Those past [`Among::most`] are not asked about.
    pub fn request(
        &self,
        line: &str,
        around: &str,
        list: impl Iterator<Item = String>,
    ) -> DecisionRequest {
        self.request_of(line, around, list.enumerate())
    }

    /// The same of some of a list, each with its place in the whole of it: it has one key in both.
    pub fn request_of(
        &self,
        line: &str,
        around: &str,
        some: impl Iterator<Item = (usize, String)>,
    ) -> DecisionRequest {
        let cut = |text: &str, most: usize| -> String { text.trim().chars().take(most).collect() };
        let around = cut(around, MOST_CONTEXT);
        DecisionRequest {
            text: cut(line, MOST_CHARS),
            context: (!around.is_empty()).then_some(around),
            questions: self.questions(some.map(|(at, one)| (at, cut(&one, MOST_CRITERION)))),
        }
    }

    fn questions(
        &self,
        some: impl Iterator<Item = (usize, String)>,
    ) -> BTreeMap<String, ChoiceQuestion> {
        let some: Vec<(usize, String)> = some.take(self.most()).collect();
        let parts = some.chunks(self.each).enumerate();
        let questions = parts.map(|(part, some)| {
            let mut criteria: BTreeMap<String, String> = some
                .iter()
                .map(|(at, one)| (self.key_of(*at), one.clone()))
                .collect();
            criteria.insert(NONE.to_owned(), self.none.to_owned());
            let question = ChoiceQuestion {
                instructions: self.instructions.to_owned(),
                criteria,
            };
            (format!("{}_{}", self.name, part + 1), question)
        });
        questions.collect()
    }

    /// Once more which of `list` `line` means, where `first`, the answer to [`Among::request`] about all
    /// of it, was not sure enough of one (ADR 1007). Each part of a long list is answered on its own, so
    /// what is meant and what is only like it both stand out, each in its part. Here the likely ones of
    /// all parts and those nearest to them are weighed in one question, as many as it takes. `None` where
    /// one question held the whole list, or where none of it is likely.
    pub fn again(
        &self,
        line: &str,
        around: &str,
        list: &[String],
        first: &Decision,
    ) -> Option<DecisionRequest> {
        let count = list.len().min(self.most());
        let likely = self.likely(first, count);
        let likely = likely.iter().filter(|one| one.sure >= LIKELY);
        let likely: Vec<usize> = likely.map(|one| one.at).collect();
        if count <= self.each || likely.is_empty() {
            return None;
        }
        let near = nearest(&likely, count, self.each).into_iter();
        let some = near.filter_map(|at| Some((at, list.get(at)?.clone())));
        Some(self.request_of(line, around, some))
    }

    /// The key of the one at `at`: in the order of the list however the relay sorts them.
    fn key_of(&self, at: usize) -> String {
        format!("{}{:03}", self.key, at + 1)
    }

    /// The place `key` stands for among `count`.
    pub fn at(&self, key: &str, count: usize) -> Option<usize> {
        let number: usize = key.strip_prefix(self.key)?.parse().ok()?;
        number.checked_sub(1).filter(|at| *at < count)
    }

    /// The answers of `decision` to these questions; other questions may have been asked with them.
    pub fn answers<'a>(
        &self,
        decision: &'a Decision,
    ) -> impl Iterator<Item = &'a ChoiceAnswer> + use<'a> {
        let decided = match decision {
            Decision::Decided(decided) => Some(decided),
            Decision::Undecided(_) => None,
        };
        let name = self.name;
        let all = decided.into_iter().flat_map(|decided| &decided.answers);
        all.filter(move |(asked, _)| {
            let part = asked.strip_prefix(name).and_then(|p| p.strip_prefix('_'));
            part.is_some()
        })
        .map(|(_, answer)| answer)
    }

    /// Those of the `count` asked about that `decision` holds likely, each with how likely in its own
    /// question, the likeliest first: the relay tells three of each question, or else the one it chose.
    pub fn likely(&self, decision: &Decision, count: usize) -> Vec<Picked> {
        let mut likely: Vec<Picked> = Vec::new();
        for answer in self.answers(decision) {
            let given = answer.probabilities.iter().flatten();
            let mut given: Vec<(&str, f64)> = given.map(|(key, p)| (key.as_str(), *p)).collect();
            if given.is_empty() {
                given.push((&answer.choice, answer.confidence.unwrap_or_default()));
            }
            let of = given.into_iter().filter_map(|(key, sure)| {
                let at = self.at(key, count)?;
                Some(Picked { at, sure })
            });
            likely.extend(of);
        }
        likely.sort_by(|a, b| b.sure.total_cmp(&a.sure));
        likely
    }

    /// The one `decision` picked of the `count` asked about; `None` when it picked none, or said not how
    /// sure it is. A pick in one question counts for less by as much as another question is sure of one
    /// of its own.
    pub fn picked(&self, decision: &Decision, count: usize) -> Option<Picked> {
        let mut picks: Vec<Picked> = self
            .answers(decision)
            .filter_map(|answer| {
                let at = self.at(&answer.choice, count)?;
                let sure = answer.confidence?;
                Some(Picked { at, sure })
            })
            .collect();
        picks.sort_by(|a, b| b.sure.total_cmp(&a.sure));
        let best = *picks.first()?;
        let next = picks.get(1).map_or(0.0, |next| next.sure);
        let sure = best.sure * (1.0 - next.clamp(0.0, 1.0));
        Some(Picked { sure, ..best })
    }
}

/// The `most` places of `count` that stand nearest to one of `likely`, those among them, in their
/// order; of two as near the earlier one.
fn nearest(likely: &[usize], count: usize, most: usize) -> Vec<usize> {
    let mut places: Vec<usize> = (0..count).collect();
    places.sort_by_key(|at| likely.iter().map(|one| one.abs_diff(*at)).min());
    places.truncate(most);
    places.sort_unstable();
    places
}
