//! Routines (ADR 0500): lines Eris runs by herself on this computer when their time comes, while
//! the desk runs. The `Book` is what they are and what came of them, on the times it is handed, so
//! tests run it on a fake clock: when each is due (`when`), what a time missed while the computer
//! slept does, that one never runs twice at once, the limits of a run and of a day, and the calls
//! held for the person, approved later or lapsing after a day. It keeps all of it in the desk's
//! folder (`files`). The core runs a due routine as Eris and holds what cannot be taken back
//! (`core_routines`, `core_routines_run`).

mod book;
mod files;
mod held;
pub(crate) mod when;

pub use book::{Book, Start};

/// A held call lapses this long after it was held.
pub const LAPSE_AFTER: std::time::Duration = std::time::Duration::from_secs(24 * 3_600);
