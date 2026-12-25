//! A patch over several files, in the format Codex's `apply_patch` reads: files added, deleted, moved
//! and changed, each change with the lines around it instead of line numbers.
//!
//! ```text
//! *** Begin Patch
//! *** Add File: docs/new.md
//! +a line
//! *** Update File: src/old.rs
//! *** Move to: src/new.rs
//! @@ fn main() {
//!  a line that stays
//! -a line that goes
//! +a line that comes
//! *** Delete File: src/gone.rs
//! *** End Patch
//! ```

mod apply;
mod parse;

pub use apply::{Lost, apply};
pub use parse::{Misread, parse};

/// What a patch does to one file.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Change {
    Add {
        path: String,
        text: String,
    },
    Delete {
        path: String,
    },
    Update {
        path: String,
        /// Where the file goes, when it moves.
        to: Option<String>,
        hunks: Vec<Hunk>,
    },
}

/// Lines that change together, with those around them.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Hunk {
    /// The lines above it that say where it is (`@@ fn main() {`), the outermost first.
    pub under: Vec<String>,
    pub lines: Vec<Line>,
    /// Whether its last line is the file's last.
    pub last: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Line {
    Keep(String),
    Take(String),
    Put(String),
}
