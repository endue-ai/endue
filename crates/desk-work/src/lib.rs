//! What work in one folder is made of, without the desk (ADR 0892): where a path lies in the folder,
//! a file read by its lines, a folder's list, search inside files and by name, edits and patches, the
//! files that hold secrets, what a command line would do and what a folder tells agents. Nothing here
//! asks or remembers: the caller (desk-core's `work`) holds the permission, the history and the cards.

mod changed;
pub mod command;
mod edit;
mod folder;
mod guides;
mod kept;
mod list;
mod names;
pub mod patch;
mod printed;
mod read;
mod search;
mod secret;
mod seek;
mod text;
mod walk;

pub use changed::{Fate, Sight};
pub use edit::{Edit, Missed, Why, edit};
pub use folder::{Folder, Outside, Place, real};
pub use guides::{Guide, MOST_GUIDES, guides, nearer, repository};
pub use kept::{Kept, Matching, Part};
pub use list::list;
pub use names::{Named, Names, find};
pub use printed::Printed;
pub use read::{Lines, MOST_LINES, Room, Stamp, lines, stamp};
pub use search::{Found, Search, pattern, search};
pub use secret::{holds_secrets, secret_patterns};
pub use text::{MOST_EDITED, Text, Unread};
