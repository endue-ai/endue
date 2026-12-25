//! What ED-30 adds to the system (ADR 0660): the sound output devices and the keyboard input
//! sources, each a list the person picks one from, as the microphones are (ADR 0931), and the media
//! keys that act on whatever app is playing now.

use crate::{Error, ErrorCode};

/// An output device, a microphone or an input source: the system's own id and the name it shows.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Choice {
    pub id: String,
    pub name: String,
}

/// A list to pick from, and the one picked now (`None` when the system names none).
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Choices {
    pub current: Option<String>,
    pub list: Vec<Choice>,
}

impl Choices {
    /// Whether `id` is one of the list.
    pub fn has(&self, id: &str) -> bool {
        self.list.iter().any(|choice| choice.id == id)
    }
}

/// A media key, on whatever app is playing now.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Media {
    PlayPause,
    Next,
    Previous,
}

/// `not_found`: `id` is none of `what`'s list, so nothing changed.
pub fn not_listed<T>(what: &str, id: &str) -> Result<T, Error> {
    Err(Error::new(
        ErrorCode::NotFound,
        format!("{id} is not one of the {what} system.state lists"),
    ))
}
