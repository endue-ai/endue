//! A question to a model, and what comes of it.

use std::fmt;

use serde_json::Value;

/// One question, answered as JSON.
#[derive(Debug, Clone, PartialEq)]
pub struct Question {
    /// What the model is to do. The same for every question of a kind, so that it reads it once.
    pub system: String,
    pub user: String,
    /// The JSON Schema of the answer.
    pub schema: Value,
    /// The most tokens of an answer.
    pub most: u32,
}

/// A model that answers questions.
pub trait Asks {
    fn ask(&self, question: &Question) -> Result<Value, NoAnswer>;
}

/// Why there is no answer.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum NoAnswer {
    /// The person is back, or the desk ends: nothing more is asked.
    Stopped,
    /// The model cannot be reached.
    Gone(String),
    /// It answered something else than was asked.
    Unread(String),
}

impl fmt::Display for NoAnswer {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Stopped => f.write_str("stopped"),
            Self::Gone(why) => write!(f, "the model cannot be reached: {why}"),
            Self::Unread(why) => write!(f, "the answer cannot be read: {why}"),
        }
    }
}
