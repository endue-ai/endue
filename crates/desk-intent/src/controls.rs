//! Which control on the screen a step means (ADR 0971). A step says in words what to press or to write
//! in ("Send", "the search box", "보내기 눌러 줘"); the window lists what it has under names of its own,
//! often in another language or other words. Where no control is called just that, the decision model
//! is asked: the step, where it is to be done, and the window's controls by role and name. It picks one
//! or none, and only a sure pick is pressed; anything else is the brain's to look at. A window of more
//! controls than one question takes is asked about in parts, and once more among the likeliest where the
//! parts leave it unsure (ADR 1007).

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use crate::among::{Among, Picked};
use crate::read::{Scored, Thresholds};
use crate::score::{MAX_FALSE_ACTS, threshold_of};
use crate::wire::{Decision, DecisionRequest};

const CONTROLS: Among = Among {
    name: "control",
    key: 'c',
    each: 60,
    instructions: "Which of these controls on the screen `message` says to press, open, choose or \
                   write in",
    none: "`message` means none of these, names another app, asks for more than one thing or for a \
           later time, or could as well mean two of these",
};
/// The most controls asked about at once.
pub const MOST_CONTROLS: usize = CONTROLS.most();

/// Which of `controls` (each in a line, its role and name) the step `step` means. `around` says where
/// it is to be done: the app, its window, what the person asked for. More controls than one question
/// takes go in several, asked together; those past [`MOST_CONTROLS`] are not asked about.
pub fn which_control(step: &str, around: &str, controls: &[String]) -> DecisionRequest {
    CONTROLS.request(step, around, controls.iter().cloned())
}

/// Once more which of `controls` the step means, where `first`, the answer about all of them, was not
/// sure enough of one: the likeliest of every part and what stands nearest to them, in one question.
/// `None` where one question held them all, or none of them is likely.
pub fn which_control_again(
    step: &str,
    around: &str,
    controls: &[String],
    first: &Decision,
) -> Option<DecisionRequest> {
    CONTROLS.again(step, around, controls, first)
}

/// The control `decision` picked of the `count` in the window, whichever of the two questions it
/// answers; `None` when it picked none, or said not how sure it is.
pub fn picked_control(decision: &Decision, count: usize) -> Option<Picked> {
    CONTROLS.picked(decision, count)
}

/// How sure a pick of a control has to be, by the question it answers (`control-thresholds.json`).
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct ControlThresholds {
    /// All the controls of a window that one question holds.
    pub whole: Thresholds,
    /// All those of a larger one, in parts asked about together.
    pub parts: Thresholds,
    /// The likeliest of those parts, once more. Its scoring counts what the parts' answer pressed too.
    pub again: Thresholds,
}

impl ControlThresholds {
    /// The desk's own, as the last scoring committed them.
    pub fn builtin() -> Self {
        serde_json::from_str(include_str!("../control-thresholds.json")).unwrap_or_default()
    }

    /// What the answer about all of `count` controls is held to for a step in `lang`; `None` where
    /// such a window is not asked about.
    pub fn first(&self, lang: &str, count: usize) -> Option<&Scored> {
        if count > CONTROLS.each {
            self.parts.of(lang)
        } else {
            self.whole.of(lang)
        }
    }

    /// Whether a step in some language may be asked about.
    pub fn any(&self) -> bool {
        self.whole.any() || self.parts.any()
    }
}

impl From<Thresholds> for ControlThresholds {
    /// The same ones whatever the question.
    fn from(all: Thresholds) -> Self {
        Self {
            whole: all.clone(),
            parts: all.clone(),
            again: all,
        }
    }
}

/// The windows and steps the picking of controls is scored on (`controls.json`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ControlSet {
    pub windows: BTreeMap<String, ControlWindow>,
    pub examples: Vec<ControlExample>,
}

/// One window: where it is said to be, and its controls in the order of the screen.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ControlWindow {
    pub around: String,
    pub controls: Vec<String>,
}

/// A step in one of the windows and the control it means; none where it has to be left to the brain.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ControlExample {
    pub lang: String,
    pub window: String,
    pub step: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub expect: Option<String>,
}

impl ControlSet {
    /// The desk's own set.
    pub fn builtin() -> Self {
        // A test reads the file; a broken one fails it before any desk starts.
        serde_json::from_str(include_str!("../controls.json")).unwrap_or(Self {
            windows: BTreeMap::new(),
            examples: Vec::new(),
        })
    }

    /// The window `example` is in.
    pub fn window(&self, example: &ControlExample) -> Option<&ControlWindow> {
        self.windows.get(&example.window)
    }
}

/// One example's answers as the relay gave them.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct RecordedControl {
    #[serde(flatten)]
    pub example: ControlExample,
    /// The one about all the controls of its window.
    pub answer: Decision,
    /// The one about the likeliest of them, where they are asked about once more.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub again: Option<Decision>,
}

impl RecordedControl {
    /// How sure `answer` is of a control, and whether that is not the one meant; `None` where it picks
    /// none.
    fn act(&self, set: &ControlSet, answer: &Decision) -> Option<(f64, bool)> {
        let controls = &set.window(&self.example)?.controls;
        let picked = picked_control(answer, controls.len())?;
        let wrong = controls.get(picked.at) != self.example.expect.as_ref();
        Some((picked.sure, wrong))
    }
}

/// The thresholds of `langs` from their recorded answers, each made as `score` makes the catalogue's: a
/// false act is a control pressed that is not the one meant. In a window that is asked about twice the
/// first answer may press half of the wrong ones there may be, and the second has room for the rest.
pub fn score_controls(
    langs: &[&str],
    set: &ControlSet,
    recorded: &[RecordedControl],
) -> ControlThresholds {
    let mut scored = ControlThresholds::default();
    for lang in langs {
        let of = |large: bool| -> Vec<&RecordedControl> {
            let of = recorded.iter().filter(|its| its.example.lang == *lang);
            let of = of.filter(|its| {
                let window = set.window(&its.example);
                window.is_some_and(|its| (its.controls.len() > CONTROLS.each) == large)
            });
            of.collect()
        };
        let first = |of: &[&RecordedControl], most: f64| {
            let acts = of.iter().filter_map(|its| its.act(set, &its.answer));
            made(of, acts.collect(), most)
        };
        let large = of(true);
        let parts = first(&large, MAX_FALSE_ACTS / 2.0);
        let again = parts.as_ref().and_then(|parts| {
            let acts = large.iter().filter_map(|its| {
                let first = its.act(set, &its.answer);
                // What the first answer presses is pressed whatever the second is held to.
                match first.filter(|(sure, _)| *sure >= parts.threshold) {
                    Some((_, wrong)) => Some((1.0, wrong)),
                    None => its.act(set, its.again.as_ref()?),
                }
            });
            made(&large, acts.collect(), MAX_FALSE_ACTS)
        });
        let whole = first(&of(false), MAX_FALSE_ACTS);
        let each = [
            (&mut scored.whole, whole),
            (&mut scored.parts, parts),
            (&mut scored.again, again),
        ];
        for (thresholds, its) in each {
            thresholds.0.insert((*lang).to_owned(), its);
        }
    }
    scored
}

/// The scored set of `acts` among the answers `of`; `None` without an answer.
fn made(of: &[&RecordedControl], acts: Vec<(f64, bool)>, most: f64) -> Option<Scored> {
    let model = of.iter().find_map(|its| its.answer.model())?;
    Some(threshold_of(&acts, of.len(), model.to_owned(), most))
}
