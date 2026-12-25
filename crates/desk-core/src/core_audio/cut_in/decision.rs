//! Each cut-in decision in the desk's log (ADR 0886), channel `audio` at debug: whether the near
//! voice's gate was open, how many words were the person's and how many her line says, whether it
//! cut her, and why. Never a word nor a sample: counts and a reason only.

use std::sync::Weak;

use desk_bridge::LogLevel;
use serde_json::{Map, Value, json};

use crate::handler::Core;

/// Why a decision went as it did.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Why {
    /// A cut-in among the person's first words ("잠깐", "wait").
    CutIn,
    /// Two words of the person's own.
    OwnWords,
    /// The person's voice held, before any word (`held.rs`).
    VoiceHeld,
    /// Words, but no near voice within the last second.
    NoNearVoice,
    /// Near words that only listen, or are hers.
    NotTheirs,
    /// A voice the speaker model told is another's (ADR 0879).
    Another,
    /// A newer line of hers plays: the one heard over is gone.
    Newer,
}

impl Why {
    fn name(self) -> &'static str {
        match self {
            Why::CutIn => "cut-in word",
            Why::OwnWords => "own words",
            Why::VoiceHeld => "voice held",
            Why::NoNearVoice => "no near voice",
            Why::NotTheirs => "listening or her words",
            Why::Another => "another's voice",
            Why::Newer => "newer line",
        }
    }
}

/// One decision of a cut-in ear over a line of hers.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) struct Decision {
    pub(super) gate: bool,
    pub(super) person: usize,
    pub(super) hers: usize,
    pub(super) cut: bool,
    pub(super) why: Why,
}

impl Decision {
    /// What the log keeps of it: counts, flags and the reason.
    pub(super) fn fields(&self) -> Map<String, Value> {
        let mut fields = Map::new();
        fields.insert("gate".to_owned(), json!(self.gate));
        fields.insert("personWords".to_owned(), json!(self.person));
        fields.insert("herWords".to_owned(), json!(self.hers));
        fields.insert("cut".to_owned(), json!(self.cut));
        fields.insert("reason".to_owned(), json!(self.why.name()));
        fields
    }

    pub(super) fn message(&self) -> String {
        match self.cut {
            true => format!("cut-in: cut her ({})", self.why.name()),
            false => format!("cut-in: did not cut her ({})", self.why.name()),
        }
    }

    /// The decision in the desk's log, where there is one.
    pub(super) fn tell(self, core: Option<&Weak<Core>>) {
        let Some(core) = core.and_then(Weak::upgrade) else {
            return;
        };
        core.append(
            "audio",
            LogLevel::Debug,
            self.message(),
            Some(self.fields()),
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_decision_keeps_counts_flags_and_a_reason_only() {
        let decision = Decision {
            gate: true,
            person: 2,
            hers: 9,
            cut: true,
            why: Why::OwnWords,
        };
        let fields = decision.fields();
        assert_eq!(
            Value::Object(fields.clone()),
            json!({ "gate": true, "personWords": 2, "herWords": 9, "cut": true, "reason": "own words" })
        );
        assert_eq!(decision.message(), "cut-in: cut her (own words)");
        let held = Decision {
            cut: false,
            why: Why::Another,
            ..decision
        };
        assert_eq!(held.message(), "cut-in: did not cut her (another's voice)");
        // Nothing in it is text the person or she said.
        for value in fields.values() {
            assert!(!value.is_string() || value == "own words", "{value}");
        }
    }
}
