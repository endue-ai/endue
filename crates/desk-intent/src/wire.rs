//! The relay's bodies (`specs/platform/v0/decisions.openapi.yaml`), snake_case. Readers ignore
//! fields they do not name and read null as absent.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

/// The person's line and up to eight questions, by name.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct DecisionRequest {
    pub text: String,
    /// What the desk did for the line, when a question checks that work (ADR 0798).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub context: Option<String>,
    pub questions: BTreeMap<String, ChoiceQuestion>,
}

/// One of the keys of `criteria` is the answer; each says in one sentence when to choose it.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ChoiceQuestion {
    pub instructions: String,
    pub criteria: BTreeMap<String, String>,
}

/// The model's answers, or why there are none.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum Decision {
    Decided(Decided),
    Undecided(Undecided),
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Decided {
    /// Always true.
    pub decided: bool,
    #[serde(default)]
    pub answers: BTreeMap<String, ChoiceAnswer>,
    /// The model version that answered.
    pub model: String,
    #[serde(default)]
    pub ms: u64,
}

/// The desk's own reason, never the relay's: this endue AI serves no decision relay (a 404).
pub const UNSERVED: &str = "unserved";

/// `reason`: timeout, error, unconfigured or notice; [`UNSERVED`] when the desk's client found no
/// relay.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Undecided {
    /// Always false.
    pub decided: bool,
    pub reason: String,
    #[serde(default)]
    pub ms: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ChoiceAnswer {
    pub choice: String,
    #[serde(default)]
    pub confidence: Option<f64>,
    #[serde(default)]
    pub probabilities: Option<BTreeMap<String, f64>>,
}

impl Decision {
    /// The model version that answered; `None` where there is no answer.
    pub fn model(&self) -> Option<&str> {
        match self {
            Self::Decided(decided) => Some(&decided.model),
            Self::Undecided(_) => None,
        }
    }

    /// A decided answer from `model` with each `(question, choice, confidence)`.
    pub fn picked(model: &str, answers: &[(&str, &str, f64)]) -> Self {
        let answers = answers
            .iter()
            .map(|(question, choice, confidence)| {
                let answer = ChoiceAnswer {
                    choice: (*choice).to_owned(),
                    confidence: Some(*confidence),
                    probabilities: None,
                };
                ((*question).to_owned(), answer)
            })
            .collect();
        Self::Decided(Decided {
            decided: true,
            answers,
            model: model.to_owned(),
            ms: 0,
        })
    }

    /// No answer, for `reason`.
    pub fn undecided(reason: &str) -> Self {
        Self::Undecided(Undecided {
            decided: false,
            reason: reason.to_owned(),
            ms: 0,
        })
    }
}
