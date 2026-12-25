//! Why a test did not pass (ADR 0430). The kind is for code, which never reads the sentence. The
//! sentence is what `desk app test` prints, and `Display` writes it.

use std::fmt;

use crate::logic::AppError;

/// What went wrong, with the sentence that says so, or with the app's own error.
#[derive(Debug, Clone, PartialEq)]
pub enum HarnessError {
    /// The `tests` folder or a test's file could not be read.
    Read(String),
    /// A file is not a test case, or one of its steps is for another kind of app.
    Case(String),
    /// app.json cannot be read, or is of an app the harness does not run.
    Manifest(String),
    /// An answer in the script does not fit its method.
    Answer(String),
    /// The app could not be installed, or the step (`steps[0] (start)`) failed.
    App {
        step: Option<String>,
        error: AppError,
    },
    /// A step left a connector's instance in error.
    Instance(String),
    /// An expected call or item did not come.
    Missing(String),
}

impl fmt::Display for HarnessError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Read(said)
            | Self::Case(said)
            | Self::Manifest(said)
            | Self::Answer(said)
            | Self::Instance(said)
            | Self::Missing(said) => f.write_str(said),
            Self::App { step: None, error } => write!(f, "{error}"),
            Self::App {
                step: Some(step),
                error,
            } => write!(f, "{step}: {error}"),
        }
    }
}

impl std::error::Error for HarnessError {}

impl From<AppError> for HarnessError {
    /// The app's error outside any step.
    fn from(error: AppError) -> Self {
        Self::App { step: None, error }
    }
}
