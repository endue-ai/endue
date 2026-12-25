//! Scoring (ADR 0462): recorded answers to the examples make a language's threshold. Each is read as
//! the desk reads it (read.rs), and a false act is one that would run and is not what its example
//! expects: another row, app or state. The threshold is the lowest confidence at which false acts stay
//! at or under [`MAX_FALSE_ACTS`] of the examples; any other model version meets one a step stricter.

use desk_spoken::App;
use serde::{Deserialize, Serialize};

use crate::catalogue::{Catalogue, Example, Values};
use crate::read::{Pick, Scored, pick};
use crate::there::There;
use crate::wire::Decision;

/// The share of the examples that may act wrongly at the threshold.
pub const MAX_FALSE_ACTS: f64 = 0.01;
/// How much stricter the threshold is for a model the set was not scored on.
const STRICTER_BY: f64 = 0.05;

impl Example {
    /// What its line may mean where it is scored: the app it names runs, beside two others.
    pub fn there(&self) -> There {
        let named = self.app.as_deref();
        let others = ["Notes", "Calendar"].into_iter();
        let others = others.filter(|other| Some(*other) != named);
        let called = |name: &str| App {
            bundle: name.to_owned(),
            names: vec![name.to_owned()],
        };
        let running: Vec<App> = named.into_iter().chain(others).map(called).collect();
        There::of((&self.line, &self.lang), &running, &[])
    }
}

/// One example's answer as the relay gave it, and the key it expects: `chat` for a line that must
/// reach the brain.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Recorded {
    pub expect: String,
    #[serde(flatten)]
    pub example: Example,
    pub answer: Decision,
}

/// What the desk would do about an example.
#[derive(Debug, Clone, PartialEq)]
pub struct Act {
    pub pick: Pick,
    /// The threshold up to which it does so: the least sure of the answers it takes.
    pub sure: f64,
    /// Whether this is not what the example expects.
    pub wrong: bool,
}

impl Recorded {
    /// What the desk would do about it; `None` where that is nothing, however low the threshold.
    pub fn act(&self, catalogue: &Catalogue) -> Option<Act> {
        let Decision::Decided(decided) = &self.answer else {
            return None;
        };
        let (example, there) = (&self.example, self.example.there());
        let line = (example.line.as_str(), example.lang.as_str());
        let at = |threshold: f64| pick(decided, catalogue, threshold, line, &there).ok();
        let sure = decided.answers.values().filter_map(|its| its.confidence);
        let acts = sure.filter_map(|sure| Some((sure, at(sure)?)));
        let (sure, pick) = acts.max_by(|(one, _), (other, _)| one.total_cmp(other))?;
        let expected = catalogue.row(&self.expect).map(|row| {
            row.fill(Values {
                app: example.app.as_deref(),
                on: example.on.as_deref().map(|on| on == "on"),
                number: example.number,
                site: there.page(),
                line: &example.line,
            })
        });
        let wrong = pick.key != self.expect || expected.as_ref() != Some(&pick.args);
        Some(Act { pick, sure, wrong })
    }
}

/// The scored set of `lang` from its recorded answers; `None` without any.
pub fn score(lang: &str, catalogue: &Catalogue, recorded: &[Recorded]) -> Option<Scored> {
    let of = || recorded.iter().filter(|its| its.example.lang == lang);
    let acts = of().filter_map(|its| its.act(catalogue));
    let acts: Vec<(f64, bool)> = acts.map(|act| (act.sure, act.wrong)).collect();
    let model = of().find_map(|its| its.answer.model())?.to_owned();
    Some(threshold_of(&acts, of().count(), model, MAX_FALSE_ACTS))
}

/// The scored set of `examples` answers of `model`, of which `acts` would do something, each with how
/// sure it was and whether it was wrong; `most` is the share of the examples that may act wrongly.
pub(crate) fn threshold_of(
    acts: &[(f64, bool)],
    examples: usize,
    model: String,
    most: f64,
) -> Scored {
    let total = float(examples);
    let at = |t: f64| {
        let over: Vec<&(f64, bool)> = acts.iter().filter(|(c, _)| *c >= t).collect();
        let wrong = float(over.iter().filter(|(_, w)| *w).count());
        (wrong / total, float(over.len()) / total)
    };
    let mut candidates: Vec<f64> = acts.iter().map(|(c, _)| *c).collect();
    candidates.push(1.0);
    candidates.sort_by(f64::total_cmp);
    let threshold = candidates
        .into_iter()
        .find(|t| at(*t).0 <= most)
        .unwrap_or(1.0);
    let (false_acts, acts) = at(threshold);
    Scored {
        model,
        threshold,
        stricter: (threshold + STRICTER_BY).min(1.0),
        false_acts,
        acts,
        examples,
    }
}

/// `n` as the float nearest to it, as a cast rounds it: each half of its 64 bits is exact as a
/// float, and the one addition rounds their sum once, to the nearest.
fn float(n: usize) -> f64 {
    let n = u64::try_from(n).unwrap_or(u64::MAX);
    let half = |bits: u64| f64::from(u32::try_from(bits & 0xFFFF_FFFF).unwrap_or(u32::MAX));
    half(n >> 32) * 4_294_967_296.0 + half(n)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_count_is_the_float_a_cast_gives() {
        // Past 2^53 a float skips whole numbers, and a tie rounds to the even one.
        let past = [32, 53, 54, 63].map(|bits| (1usize << bits) + 1);
        for n in [0, 1, 7, usize::MAX].into_iter().chain(past) {
            assert_eq!(float(n), n as f64, "{n}");
        }
    }
}
