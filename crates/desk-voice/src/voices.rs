//! Her voice is the person's pick (ADR 0618): the nine presets of the Qwen3-TTS 0.6B CustomVoice
//! model, each best in its own language and able to speak Korean and English. Aiden stays the
//! voice until the person picks another (ADR 0446). The pick is kept in `choice.json` beside the
//! yes to the model, not tied to a version, so a newer model keeps it.

use std::io;

use crate::{Kind, Voice, held, save};

/// The presets by the name the helper takes, Aiden first.
pub const VOICES: [&str; 9] = [
    "aiden", "ryan", "sohee", "vivian", "serena", "uncle_fu", "dylan", "eric", "ono_anna",
];
/// The voice when none is picked, or the one picked is no longer offered.
pub const DEFAULT: &str = "aiden";

/// The presets that are a woman's voice: where the local voice is not, the system's voice keeps to a
/// woman's for them too (ADR 0773).
const WOMEN: [&str; 4] = ["sohee", "vivian", "serena", "ono_anna"];

/// Whether the local model offers `name`.
pub fn offered(name: &str) -> bool {
    VOICES.contains(&name)
}

/// Whether `name` is one of the presets that are a woman's voice.
pub fn woman(name: &str) -> bool {
    WOMEN.contains(&name)
}

/// `name` when the model offers it, else the default.
pub(crate) fn or_default(name: Option<&str>) -> &'static str {
    let found = name.and_then(|name| VOICES.iter().find(|voice| **voice == name));
    found.copied().unwrap_or(DEFAULT)
}

impl Voice {
    /// The voice she speaks with: the person's pick, or Aiden.
    pub fn voice(&self) -> &'static str {
        or_default(held(&self.state).choice.voice.as_deref())
    }

    /// Keep `name` as her voice; only a voice the model offers, and only for the voice model.
    pub fn pick(&self, name: &str) -> io::Result<()> {
        if self.kind != Kind::Voice || !offered(name) {
            return Err(io::Error::other("the local voice has no such voice"));
        }
        let mut s = held(&self.state);
        let mut choice = s.choice.clone();
        choice.voice = Some(name.to_owned());
        save(&self.root.join("choice.json"), &choice)?;
        s.choice = choice;
        Ok(())
    }

    /// The voices Settings lists, and the one in use: none for the other models.
    pub(crate) fn offer_voices(&self, voice: Option<&str>) -> (String, Vec<String>) {
        match self.kind {
            Kind::Voice => (
                or_default(voice).to_owned(),
                VOICES.map(String::from).to_vec(),
            ),
            Kind::Hearing | Kind::Speaker | Kind::Turn | Kind::Meaning => {
                (String::new(), Vec::new())
            }
        }
    }
}
