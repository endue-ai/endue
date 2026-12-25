//! Routines (ADR 0500, ADR 0501): lines Eris runs by herself on this computer when their time
//! comes or something happens, while the desk runs. The `Book` is what they are and what came of
//! them, on the times it is handed, so tests run it on a fake clock: when each is due (`when`),
//! what a time missed while the computer slept does, that one never runs twice at once, the limits
//! of a run, an hour and a day (`limits`), the calls held for the person, approved later or lapsing
//! after a day, and the events a routine watches joined into one run, never started by what its
//! own run changed (`events`). It keeps all of it in the desk's folder (`files`). The core runs a
//! due routine as Eris and holds what cannot be taken back (`core_routines`, `core_routines_run`),
//! and watches what each one reads under a grant of its own (`reads`, `core_routines_events`).

mod book;
mod brought;
mod events;
mod files;
mod held;
mod limits;
pub mod reads;
pub(crate) mod when;

pub use book::{Book, Start};
pub use brought::brought;
pub use events::Happening;
pub(crate) use files::FILES;

/// A held call lapses this long after it was held.
pub const LAPSE_AFTER: std::time::Duration = std::time::Duration::from_secs(24 * 3_600);
