//! The person's chat with Eris in their messenger (ADR 0960): Telegram, over a bot the person made.
//! The desk reads the bot's messages itself by long polling, so no server of endue's is between and
//! nothing listens on this computer. The bot's token stays in the OS keychain; a one-time link pairs
//! one private chat, and from then on only what that person types or presses there is theirs: other
//! chats, groups, bots and forwarded messages are not, and get no answer. What the chat says and
//! what is sent to it is the runtime's (messenger.*); this crate carries it.
//!
//! The boot makes a [`Messenger`] over a [`CoreDesk`] and attaches it with `Core::set_messenger`.

mod api;
mod core_desk;
mod desk;
mod messenger;
mod poll;
mod shared;
mod store;
mod updates;
mod words;

pub use core_desk::CoreDesk;
pub use desk::{Desk, Logged};
pub use messenger::{Messenger, Options};
