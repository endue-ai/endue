//! Scoring (ADR 0462): recorded answers to the examples make a language's threshold. A false act
//! is an answer that would run and is not what the example expects (another row, or the wrong on or
//! off). The threshold is the lowest confidence at which false acts stay at or under
//! [`MAX_FALSE_ACTS`] of the examples; any other model version meets one a step stricter.

use serde::{Deserialize, Serialize};

use crate::questions::{ACTION, CHAT, ON};
use crate::read::Scored;
use crate::wire::Decision;

/// The share of the examples that may act wrongly at the threshold.
pub const MAX_FALSE_ACTS: f64 = 0.01;
/// How much stricter the threshold is for a model the set was not scored on.
const STRICTER_BY: f64 = 0.05;

/// One example's answer as the relay gave it: the line, the key it expects (`chat` for a line that
/// must reach the brain) and its expected on or off.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Recorded {
    pub lang: String,
    pub line: String,
    pub expect: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub on: Option<String>,
    pub answer: Decision,
}

/// (confidence, wrong) for each answer that names a row; a `chat` or undecided answer never acts.
fn acts(recorded: &[Recorded]) -> Vec<(f64, bool)> {
    recorded
        .iter()
        .filter_map(|r| {
            let Decision::Decided(d) = &r.answer else {
                return None;
            };
            let action = d.answers.get(ACTION)?;
            if action.choice == CHAT {
                return None;
            }
            let on = d.answers.get(ON).map(|a| a.choice.as_str());
            let wrong = action.choice != r.expect || (r.on.is_some() && on != r.on.as_deref());
            Some((action.confidence?, wrong))
        })
        .collect()
}

/// The scored set of `lang` from its recorded answers; `None` without any.
pub fn score(lang: &str, recorded: &[Recorded]) -> Option<Scored> {
    let set: Vec<&Recorded> = recorded.iter().filter(|r| r.lang == lang).collect();
    if set.is_empty() {
        return None;
    }
    let owned: Vec<Recorded> = set.iter().map(|r| (*r).clone()).collect();
    let acts = acts(&owned);
    let total = float(set.len());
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
        .find(|t| at(*t).0 <= MAX_FALSE_ACTS)
        .unwrap_or(1.0);
    let (false_acts, acted) = at(threshold);
    let model = set.iter().find_map(|r| match &r.answer {
        Decision::Decided(d) => Some(d.model.clone()),
        Decision::Undecided(_) => None,
    })?;
    Some(Scored {
        model,
        threshold,
        stricter: (threshold + STRICTER_BY).min(1.0),
        false_acts,
        acts: acted,
        examples: set.len(),
    })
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
