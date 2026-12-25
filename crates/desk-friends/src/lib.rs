//! The Erises of the person's friends (ADR 0963). Each is a local agent of endue AI's, as this one is:
//! endue AI holds their addresses and passes the messages on, and this computer reads its own by
//! long polling, so nothing listens on it. The person gives their Eris a handle, asks a friend by
//! theirs, and says yes or no to who asks; only friends are read, and of what they write only the
//! shapes of `FriendMessage`, checked here. What is said to a friend and what a message means is
//! the runtime's (friends.*); this crate carries it.
//!
//! The boot makes a [`Friends`] over a [`CoreDesk`] and attaches it with `Core::set_friends`.

mod core_desk;
mod deliver;
mod desk;
mod friends;
mod handle;
mod keeper;
mod message;
mod poll;
mod shared;
mod store;
mod turning;

pub use core_desk::CoreDesk;
pub use desk::{Desk, Logged};
pub use friends::{Friends, Options};
pub use message::{MARK, plain, read_answer, read_data, wrap_answer, wrap_data};
