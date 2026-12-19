//! What was on screen (ADR 0834): once the person turns it on, the desk keeps the text of the
//! window in front with its app, window, page and time, on this computer only, for 7 days after
//! it was last on screen, and finds it again by any of its words. `Seen` is the store (`store`), a
//! SQLite file of its own outside the memory folder, so nothing in it is synced; `words` reads a
//! search's words and finds them in a text; `amount` reads the money near them, so an answer can
//! say what differs between two places. What reads the screen, and what is never read, is the
//! core's (`desk-core`'s `seen`).

mod amount;
mod search;
mod store;
mod words;

use std::time::Duration;

pub use amount::{Amount, amounts, cheapest, near};
pub use store::{Capture, Hit, Kept, Moment, Seen, SeenQuery, SeenStatus};
pub use words::{find, snippet, terms};

/// How many days a moment is kept after it was last on screen.
pub const DAYS: u64 = 7;
/// The same, as a duration.
pub const KEEP: Duration = Duration::from_secs(DAYS * 24 * 60 * 60);
/// The store's file in its folder.
pub const FILE: &str = "seen.sqlite";
